import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../../../database/prismaService';
import { esRucValido } from '../../../../common/validators/ruc';
import { MovingWeightedAverageEngine } from '../../../inventory/domain/rules/MovingWeightedAverageEngine';
import { FifoCostEngine } from '../../../inventory/domain/rules/FifoCostEngine';
import { CreatePurchaseDto } from '../dto/createPurchaseDto';
import { ConfirmImportPurchaseDto, PayPurchaseDto } from '../dto/payPurchaseDto';
import { mapPurchaseRecord } from '../mappers/purchaseResponseMapper';
import { GenerateAccountingEntryUseCase } from '../../../accounting/application/use-cases/generateAccountingEntryUseCase';
import { TreasuryAccountsService } from '../../../accounting/application/services/treasuryAccountsService';
import { AccountingMappingService } from '../../../accounting/application/services/accountingMappingService';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Servicio del Módulo Autónomo de Compras (Fase 1).
 *
 * Registra facturas y boletas de compra de proveedores nacionales:
 * 1. Genera los movimientos de entrada al Kardex con código de operación 02 (Tabla 12 SUNAT).
 * 2. Actualiza el stock y el costo promedio ponderado en `inventory_balances`.
 * 3. Registra el IGV crédito fiscal y la cuenta por pagar al proveedor en `national_purchases`.
 * 4. Genera automáticamente los asientos contables de naturaleza (60/40/42) y destino (20/61).
 * 5. Gestiona pagos totales y parciales con reflejo en tesorería y asiento contable 42/10.
 */
@Injectable()
export class PurchasesService {
  private readonly logger = new Logger(PurchasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    private readonly accounting?: GenerateAccountingEntryUseCase,
    @Optional()
    private readonly tesoreria?: TreasuryAccountsService,
    @Optional()
    private readonly accountingMappings?: AccountingMappingService,
  ) {}

  private runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    // Bajo saturación de la base, una recepción puede tardar > 30 s esperando
    // locks. Un timeout de 5 s (default) o 30 s corta transacciones legítimas;
    // 60 s evita el P2028 observado en el soak sin dejar la operación abierta
    // indefinidamente.
    return this.prisma.$transaction(fn, { maxWait: 10_000, timeout: 60_000 });
  }

  async listPurchases(companyId: string) {
    const nationalPurchases = await this.prisma.nationalPurchase.findMany({
      where: { company_id: companyId },
      include: {
        items: true,
      },
      orderBy: { issue_date: 'desc' },
      take: 200,
    });

    const importOrderDelegate = (this.prisma as any).importOrder;
    const importOrders = importOrderDelegate?.findMany
      ? await importOrderDelegate.findMany({
          where: { company_id: companyId },
          include: {
            items: true,
            documents: true,
            quotation: {
              select: { quotation_number: true, award_reason: true },
            },
          },
          orderBy: { issue_date: 'desc' },
          take: 100,
        })
      : [];

    const supplierBankMap = await this.resolveImportSuppliersBankMap(companyId, importOrders);
    const mappedImportOrders = importOrders.map((ord: any) =>
      this.mapImportOrderToPurchase(ord, supplierBankMap.get(ord.id)),
    );

    const combined = [...nationalPurchases, ...mappedImportOrders];
    combined.sort((a: any, b: any) => new Date(b.issue_date).getTime() - new Date(a.issue_date).getTime());
    return combined;
  }

  private async resolveImportSuppliersBankMap(
    companyId: string,
    orders: any[],
  ): Promise<
    Map<
      string,
      {
        bankName?: string;
        swift?: string;
        iban?: string;
        accountNumber?: string;
        currency?: string;
      }
    >
  > {
    const map = new Map<string, any>();
    if (!orders || orders.length === 0) return map;

    const partnerDelegate = (this.prisma as any).businessPartner;
    const partners: any[] = partnerDelegate?.findMany
      ? await partnerDelegate.findMany({
          where: { company_id: companyId, is_active: true },
          include: {
            bank_accounts: { orderBy: { is_default: 'desc' } },
          },
        })
      : [];

    const fsDelegate = (this.prisma as any).foreignSupplier;
    const foreignSuppliers: any[] = fsDelegate?.findMany
      ? await fsDelegate.findMany({ where: { company_id: companyId } })
      : [];

    for (const ord of orders) {
      const taxId = (ord.supplier_tax_id || '').trim().toUpperCase();
      const sName = (ord.supplier_name || '').trim().toUpperCase();

      const partner = partners.find(
        (p) =>
          (ord.supplier_id && p.id === ord.supplier_id) ||
          (taxId && (p.doc_number || '').trim().toUpperCase() === taxId) ||
          (sName && (p.legal_name || '').trim().toUpperCase() === sName),
      );
      const bankAcc = partner?.bank_accounts?.[0];
      if (bankAcc) {
        map.set(ord.id, {
          bankName: bankAcc.bank_name || undefined,
          swift: bankAcc.swift || undefined,
          iban: bankAcc.iban || undefined,
          accountNumber: bankAcc.account_number || undefined,
          currency: bankAcc.currency_code || undefined,
        });
        continue;
      }

      const fs = foreignSuppliers.find(
        (f) =>
          (ord.supplier_id && f.id === ord.supplier_id) ||
          (taxId && (f.tax_id || '').trim().toUpperCase() === taxId) ||
          (sName && (f.business_name || '').trim().toUpperCase() === sName),
      );
      if (fs?.bank_name || fs?.swift_code || fs?.bank_account) {
        map.set(ord.id, {
          bankName: fs.bank_name || undefined,
          swift: fs.swift_code || undefined,
          iban: fs.iban || undefined,
          accountNumber: fs.bank_account || undefined,
          currency: fs.default_currency || undefined,
        });
      }
    }

    return map;
  }

  private mapImportOrderToPurchase(
    ord: any,
    supplierBank?: { bankName?: string; swift?: string; iban?: string; accountNumber?: string; currency?: string },
  ) {
    const totalAmount = Number(ord.total_cif) > 0 ? r2(Number(ord.total_cif)) : r2(Number(ord.total_fob));
    const paidAmount = r2(Number(ord.paid_amount ?? 0));
    let purchaseStatus: string = 'PENDIENTE';
    if (ord.status === 'CANCELADA') {
      purchaseStatus = 'ANULADA';
    } else if (ord.status === 'PENDIENTE_COMPRA') {
      purchaseStatus = 'PENDIENTE_COMPRA';
    } else if (paidAmount > 0 && paidAmount >= totalAmount - 0.01) {
      purchaseStatus = 'PAGADA';
    } else if (paidAmount > 0) {
      purchaseStatus = 'PAGO_PARCIAL';
    }

    return {
      id: ord.id,
      company_id: ord.company_id,
      purchase_number: ord.order_number,
      supplier_id: ord.supplier_id,
      supplier_doc_type: '0',
      supplier_doc_number: ord.supplier_tax_id || ord.supplier_country || 'EXTERIOR',
      supplier_name: ord.supplier_name,
      document_type_code: '00',
      document_serial: 'IMP',
      document_number: ord.purchase_doc_number || ord.proforma_number || ord.order_number.replace(/^.*-/, ''),
      issue_date: ord.issue_date,
      accounting_date: ord.issue_date,
      currency_code: ord.currency_code || 'USD',
      exchange_rate: Number(ord.exchange_rate ?? 1),
      warehouse_code: ord.port_of_destination || 'CALLAO',
      net_amount: Number(ord.total_fob),
      igv_amount: 0,
      credit_amount: 0,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      status: purchaseStatus,
      reception_status: ord.current_stage_index >= 12 ? 'RECIBIDA' : 'PENDIENTE',
      notes: `[PEDIDO EXTERIOR - ${ord.incoterm}] ${ord.notes || ''}`.trim(),
      responsible: ord.responsible || 'Comercio Exterior',
      created_at: ord.created_at,
      is_import_order: true,
      import_order_status: ord.status,
      incoterm: ord.incoterm,
      port_of_origin: ord.port_of_origin ?? null,
      port_of_destination: ord.port_of_destination ?? null,
      transport_mode: ord.transport_mode ?? 'MARITIMO',
      proforma_number: ord.proforma_number ?? null,
      purchase_doc_number: ord.purchase_doc_number ?? null,
      purchase_doc_url: ord.purchase_doc_url ?? null,
      purchase_confirmed_at: ord.purchase_confirmed_at ?? null,
      purchase_confirmed_by: ord.purchase_confirmed_by ?? null,
      quotation_number: ord.quotation?.quotation_number ?? null,
      award_reason: ord.quotation?.award_reason ?? null,
      supplier_email: ord.supplier_email ?? null,
      supplier_phone: ord.supplier_phone ?? null,
      supplier_address: ord.supplier_address ?? null,
      supplier_bank_name: supplierBank?.bankName ?? null,
      supplier_bank_swift: supplierBank?.swift ?? null,
      supplier_bank_iban: supplierBank?.iban ?? null,
      supplier_bank_account: supplierBank?.accountNumber ?? null,
      supplier_bank_currency: supplierBank?.currency ?? null,
      total_fob: Number(ord.total_fob),
      estimated_freight: Number(ord.estimated_freight ?? 0),
      estimated_insurance: Number(ord.estimated_insurance ?? 0),
      documents: ord.documents || [],
      items: (ord.items || []).map((it: any) => ({
        id: it.id,
        purchase_id: ord.id,
        product_id: it.product_code || it.id,
        sku: it.product_code || 'IMP-ITEM',
        description: it.description,
        unit_code: it.unit_code || 'NIU',
        quantity: it.quantity,
        received_quantity: ord.current_stage_index >= 12 ? it.quantity : 0,
        unit_cost: it.unit_price_fob,
        subtotal: it.total_fob,
        igv_amount: 0,
        total_amount: it.total_fob,
      })),
    };
  }

  async getPurchaseById(companyId: string, id: string) {
    const purchase = await this.prisma.nationalPurchase.findFirst({
      where: { id, company_id: companyId },
      include: {
        items: true,
        supplier: true,
      },
    });

    if (purchase) {
      return purchase;
    }

    const importOrderDelegate = (this.prisma as any).importOrder;
    const importOrder = importOrderDelegate?.findFirst
      ? await importOrderDelegate.findFirst({
          where: { id, company_id: companyId },
          include: {
            items: true,
            documents: true,
            quotation: {
              select: { quotation_number: true, award_reason: true },
            },
          },
        })
      : null;

    if (importOrder) {
      const bankMap = await this.resolveImportSuppliersBankMap(companyId, [importOrder]);
      return this.mapImportOrderToPurchase(importOrder, bankMap.get(importOrder.id));
    }

    throw new NotFoundException(`Compra con id ${id} no encontrada.`);
  }

  async createPurchase(companyId: string, dto: CreatePurchaseDto) {
    const supplierDoc = dto.supplierDocNumber.trim();
    // El DTO ya lo valida en la capa HTTP, pero también se llega aquí desde la
    // conversión de órdenes de compra: sin esta guarda, un RUC con letras podía
    // terminar almacenado y propagarse al PLE y a los asientos.
    if (!esRucValido(supplierDoc)) {
      throw new BadRequestException(
        'El RUC del proveedor debe tener 11 dígitos numéricos con prefijo válido (10, 15, 16, 17 o 20) y superar el módulo 11 de SUNAT.',
      );
    }
    const supplierName = dto.supplierName.trim();
    const docTypeCode = (dto.documentTypeCode ?? '01').trim();
    const docSerial = dto.documentSerial.trim().toUpperCase();
    const docNumber = dto.documentNumber.trim();
    const warehouseCode = (dto.warehouseCode ?? 'ALM-01').trim().toUpperCase();
    const issueDate = dto.issueDate ? new Date(dto.issueDate) : new Date();
    const currencyCode = (dto.currencyCode ?? 'PEN').trim().toUpperCase();

    const skus = dto.items.map((i) => i.sku.trim().toUpperCase());
    if (new Set(skus).size !== skus.length) {
      throw new BadRequestException('No se puede repetir el mismo producto/SKU en la factura de compra.');
    }

    if (this.accounting && !this.accountingMappings) {
      const reglasCompra = await this.prisma.accountingRule.findMany({
        where: { company_id: companyId, process_code: 'COMPRA', is_active: true },
        orderBy: { line_order: 'asc' },
      });
      const lineas = new Set(reglasCompra.map((r) => r.line_order));
      if (reglasCompra.length === 0 || ![1, 2, 3].every((n) => lineas.has(n))) {
        throw new BadRequestException('Las reglas COMPRA están incompletas: se requieren las líneas 1 a 3.');
      }
    }

    const result = await this.runTransaction(async (tx: any) => {
      // Serializa la validación del comprobante y su inserción para que dos
      // solicitudes simultáneas no conviertan el conflicto de unicidad en 500.
      await tx.$queryRaw`SELECT 1::int AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`purchase-doc:${companyId}:${supplierDoc}:${docTypeCode}:${docSerial}:${docNumber}`})::bigint)) AS lock`;
      const warehouse = await tx.inventoryWarehouse.findFirst({
        where: { company_id: companyId, warehouse_code: warehouseCode },
      });
      if (!warehouse) {
        throw new NotFoundException(`Almacén ${warehouseCode} no encontrado en la empresa.`);
      }

      const existing = await tx.nationalPurchase.findFirst({
        where: {
          company_id: companyId,
          supplier_doc_number: supplierDoc,
          document_type_code: docTypeCode,
          document_serial: docSerial,
          document_number: docNumber,
        },
      });
      if (existing) {
        throw new ConflictException(
          `La factura/comprobante ${docSerial}-${docNumber} del proveedor ${supplierDoc} ya fue registrada.`,
        );
      }

      let supplierId = dto.supplierId;
      if (!supplierId) {
        const partner = await tx.businessPartner.findFirst({
          where: { company_id: companyId, doc_number: supplierDoc },
        });
        if (partner) supplierId = partner.id;
      }

      const purchaseNumber = `COM-${Date.now().toString().slice(-8)}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      let totalNet = 0;
      let totalIgv = 0;
      let totalAmount = 0;
      const preparedItems: any[] = [];

      for (const item of dto.items) {
        const sku = item.sku.trim().toUpperCase();
        const product = await tx.inventoryProduct.findFirst({
          where: { company_id: companyId, sku },
        });
        if (!product) throw new NotFoundException(`Producto con SKU ${sku} no encontrado.`);
        
        // Tratamiento contable y operativo de servicios vs mercaderías (NIC 2)
        const isService = Boolean(product.is_service);
        if (!product.is_inventory && !isService) {
          throw new BadRequestException(`El ítem ${sku} no es inventariable ni está habilitado como servicio facturable.`);
        }
        const quantity = Number(item.quantity);
        const unitCostOriginal = Number(item.unitCost);
        if (!(quantity > 0) || !Number.isFinite(unitCostOriginal) || unitCostOriginal < 0) {
          throw new BadRequestException(`Cantidad o costo inválido para ${sku}.`);
        }
        const precioConIgv = dto.pricesIncludeIgv === true;
        const totalConIgv = r2(quantity * unitCostOriginal);
        const subtotal = precioConIgv ? r2(totalConIgv / 1.18) : totalConIgv;
        const itemIgv = precioConIgv ? r2(totalConIgv - subtotal) : r2(subtotal * 0.18);
        const itemTotal = precioConIgv ? totalConIgv : r2(subtotal + itemIgv);
        const unitCostNet = precioConIgv ? subtotal / quantity : unitCostOriginal;
        totalNet += subtotal;
        totalIgv += itemIgv;
        totalAmount += itemTotal;
        preparedItems.push({
          product_id: product.id,
          sku,
          description: product.description,
          unit_code: product.sunat_unit_code ?? (isService ? 'ZZ' : 'NIU'),
          quantity,
          unit_cost: r4(unitCostNet),
          subtotal,
          igv_amount: itemIgv,
          total_amount: itemTotal,
          // Un servicio no mueve inventario físico en almacén; se marca recibido al momento
          received_quantity: isService ? quantity : 0,
        });
      }

      const allItemsAreServices = preparedItems.every((it) => it.received_quantity === it.quantity);
      const receptionStatus = allItemsAreServices ? 'RECIBIDA' : 'PENDIENTE';

      const purchase = await tx.nationalPurchase.create({
        data: {
          company_id: companyId,
          purchase_number: purchaseNumber,
          supplier_id: supplierId,
          supplier_doc_type: '6',
          supplier_doc_number: supplierDoc,
          supplier_name: supplierName,
          document_type_code: docTypeCode,
          document_serial: docSerial,
          document_number: docNumber,
          issue_date: issueDate,
          accounting_date: issueDate,
          currency_code: currencyCode,
          warehouse_code: warehouseCode,
          net_amount: r2(totalNet),
          igv_amount: r2(totalIgv),
          total_amount: r2(totalAmount),
          prices_include_igv: dto.pricesIncludeIgv === true,
          status: 'REGISTRADA',
          reception_status: receptionStatus,
          notes: dto.notes,
          responsible: dto.responsible,
          items: { create: preparedItems },
        },
        include: { items: true },
      });

      // Sincronización automática con Aduanas: Si se asocia a un expediente de importación
      if (dto.shipmentId?.trim()) {
        const cleanShipmentId = dto.shipmentId.trim();
        const shipment = await tx.customsShipment.findFirst({
          where: {
            company_id: companyId,
            OR: [
              { id: cleanShipmentId },
              { shipment_number: cleanShipmentId },
            ],
          },
        });
        if (shipment) {
          const firstSku = preparedItems[0]?.sku || '';
          const expenseConcept = firstSku.includes('AGENCIA')
            ? 'AGENCIA'
            : firstSku.includes('ALM')
            ? 'ALMACENAJE'
            : firstSku.includes('FLETE')
            ? 'TRANSPORTE_LOCAL'
            : 'GASTO_OPERATIVO';

          await tx.localExpenseInvoice.create({
            data: {
              shipment_id: shipment.id,
              purchase_id: purchase.id,
              supplier_ruc: supplierDoc,
              supplier_name: supplierName,
              expense_concept: expenseConcept,
              invoice_serial_number: `${docSerial}-${docNumber}`,
              issue_date: issueDate,
              net_amount_pen: r2(totalNet),
              igv_amount_pen: r2(totalIgv),
              total_amount_pen: r2(totalAmount),
              spot_detraction_rate: 0.0,
              is_capitalizable: true,
              proration_method: 'VALOR_FOB',
            },
          });
        }
      }

      return purchase;
    });

    const mapped = mapPurchaseRecord(result, { includeExtended: true, includeItemsCount: true });
    const contabilidad = await this.registrarAsientoCompra(companyId, mapped, issueDate);
    return { ...mapped, contabilidad };
  }

  async receivePurchase(
    companyId: string,
    id: string,
    dto: { items?: { itemId: string; quantity: number; rejectedQuantity?: number; reason?: string; notes?: string }[]; receivedAt?: string },
  ) {
    const existente = await this.prisma.nationalPurchase.findFirst({
      where: { id, company_id: companyId },
      include: { items: true },
    });
    if (!existente) {
      const impDelegate = (this.prisma as any).importOrder;
      const impOrder = impDelegate?.findFirst
        ? await impDelegate.findFirst({ where: { id, company_id: companyId }, select: { id: true } })
        : null;
      if (impOrder) {
        throw new BadRequestException(
          'Los pedidos al exterior se recepcionan dentro del módulo de Importaciones (Etapa Recepción / DAM), no como compra nacional.',
        );
      }
      throw new NotFoundException('Compra no encontrada.');
    }
    if (existente.status === 'ANULADA') throw new BadRequestException('La compra está anulada.');
    if (existente.reception_status === 'RECIBIDA') throw new BadRequestException('La compra ya fue recibida completamente.');

    const pendientes = existente.items
      .map((i) => ({
        item: i,
        pendiente: Number(i.quantity) - Number(i.received_quantity ?? 0),
      }))
      .filter((x) => x.pendiente > 0);
    if (pendientes.length === 0) throw new BadRequestException('La compra no tiene cantidades pendientes de recepción.');

    const solicitados: Array<{ itemId: string; quantity: number; rejectedQuantity?: number; reason?: string; notes?: string }> = dto.items?.length
      ? dto.items
      : pendientes.map((x) => ({ itemId: x.item.id, quantity: x.pendiente }));
    const warehouse = await this.prisma.inventoryWarehouse.findFirst({
      where: { company_id: companyId, warehouse_code: existente.warehouse_code },
    });
    if (!warehouse) throw new NotFoundException(`Almacén ${existente.warehouse_code} no encontrado.`);
    const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : new Date();
    const recibidos: { item: any; quantity: number; unitCost: number }[] = [];

    const result = await this.runTransaction(async (tx: any) => {
      // Bloquea la recepción por compra y vuelve a leer el saldo pendiente
      // dentro de la transacción. Sin esto, dos recepciones simultáneas
      // pueden superar la cantidad comprada y duplicar movimientos.
      await tx.$queryRaw`SELECT 1::int AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`purchase-receive:${companyId}:${id}`})::bigint)) AS lock`;
      const existente = await tx.nationalPurchase.findFirst({
        where: { id, company_id: companyId },
        include: { items: true },
      });
      if (!existente) throw new NotFoundException('Compra no encontrada.');
      if (existente.status === 'ANULADA') throw new BadRequestException('La compra estÃ¡ anulada.');
      if (existente.reception_status === 'RECIBIDA') throw new BadRequestException('La compra ya fue recibida completamente.');
      const pendientes = existente.items
        .map((i: any) => ({ item: i, pendiente: Number(i.quantity) - Number(i.received_quantity ?? 0) }))
        .filter((x: any) => x.pendiente > 0);
      if (pendientes.length === 0) throw new BadRequestException('La compra no tiene cantidades pendientes de recepciÃ³n.');
      const solicitados: Array<{ itemId: string; quantity: number; rejectedQuantity?: number; reason?: string; notes?: string }> = dto.items?.length
        ? dto.items
        : pendientes.map((x: any) => ({ itemId: x.item.id, quantity: x.pendiente }));

      for (const [index, solicitud] of solicitados.entries()) {
        const fila = pendientes.find((x: any) => x.item.id === solicitud.itemId);
        if (!fila) throw new BadRequestException('Ítem de compra inválido o ya recibido.');
        const cantidad = Number(solicitud.quantity);
        const rechazada = Number(solicitud.rejectedQuantity ?? 0);
        const totalMovimiento = cantidad + rechazada;
        if (!(cantidad >= 0) || !(rechazada >= 0) || totalMovimiento <= 0 || totalMovimiento > fila.pendiente + 0.00001) {
          throw new BadRequestException(`Cantidad inválida para ${fila.item.sku}. Pendiente: ${fila.pendiente}.`);
        }
        if (rechazada > 0 && !solicitud.reason) throw new BadRequestException(`Indique el motivo de la diferencia para ${fila.item.sku}.`);
        const product = await tx.inventoryProduct.findUnique({ where: { id: fila.item.product_id } });
        if (!product) throw new NotFoundException(`Producto ${fila.item.sku} no encontrado.`);
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            company_id_warehouse_id_product_id: {
              company_id: companyId,
              warehouse_id: warehouse.id,
              product_id: product.id,
            },
          },
        });
        const prevStock = Number(balance?.current_stock ?? 0);
        const prevAvgCost = Number(balance?.average_unit_cost ?? 0);
        const prevTotalVal = Number(balance?.total_inventory_value ?? 0);
        const companyCfg = await (tx as any).company?.findUnique?.({
          where: { id: companyId },
          select: { inventory_cost_method: true },
        });
        let calc;
        if (companyCfg?.inventory_cost_method === 'FIFO' && (tx as any).inventoryCostLayer?.findMany) {
          const existingLayers = await (tx as any).inventoryCostLayer.findMany({
            where: { company_id: companyId, warehouse_id: warehouse.id, product_id: product.id, quantity_remaining: { gt: 0 } },
            orderBy: [{ entry_order: 'asc' }],
          });
          const fifoCalc = FifoCostEngine.calculate({
            layers: existingLayers.map((l: any) => ({
              quantity: Number(l.quantity_remaining),
              unitCost: Number(l.unit_cost),
            })),
            movementDirection: 'ENTRADA',
            quantity: cantidad,
            unitCost: Number(fila.item.unit_cost),
          });
          calc = {
            movementQuantity: cantidad,
            movementUnitCost: fifoCalc.movementUnitCost,
            movementTotalCost: fifoCalc.movementTotalCost,
            resultingStock: fifoCalc.resultingStock,
            resultingAverageCost: fifoCalc.resultingAverageCost,
            resultingTotalValue: fifoCalc.resultingTotalValue,
          };
        } else {
          calc = MovingWeightedAverageEngine.calculate({
            previousStock: prevStock,
            previousAverageCost: prevAvgCost,
            previousTotalValue: prevTotalVal,
            movementDirection: 'ENTRADA',
            quantity: cantidad,
            unitCost: Number(fila.item.unit_cost),
          });
        }
        if (cantidad > 0) await tx.inventoryBalance.upsert({
          where: {
            company_id_warehouse_id_product_id: {
              company_id: companyId,
              warehouse_id: warehouse.id,
              product_id: product.id,
            },
          },
          create: {
            company_id: companyId, warehouse_id: warehouse.id, product_id: product.id,
            current_stock: calc.resultingStock, average_unit_cost: r4(calc.resultingAverageCost),
            total_inventory_value: r2(calc.resultingTotalValue), last_movement_at: receivedAt,
          },
          update: {
            current_stock: calc.resultingStock, average_unit_cost: r4(calc.resultingAverageCost),
            total_inventory_value: r2(calc.resultingTotalValue), last_movement_at: receivedAt,
          },
        });
        if (cantidad > 0) await tx.inventoryCostLayer.create({
          data: {
            company_id: companyId, warehouse_id: warehouse.id, product_id: product.id,
            quantity_remaining: cantidad, unit_cost: r4(Number(fila.item.unit_cost)),
          },
        });
        if (cantidad > 0) await tx.inventoryMovement.create({
          data: {
            company_id: companyId, warehouse_id: warehouse.id, product_id: product.id,
            movement_number: `REC-${existente.purchase_number}-${fila.item.sku}-${Date.now()}-${index}`,
            movement_date: receivedAt, accounting_date: receivedAt, operation_type_code: '02',
            document_type_code: existente.document_type_code, document_serial: existente.document_serial,
            document_number: existente.document_number, direction: 'ENTRADA', quantity: calc.movementQuantity,
            unit_cost: r4(calc.movementUnitCost), total_cost: r2(calc.movementTotalCost),
            previous_stock: r4(prevStock), previous_unit_cost: r4(prevAvgCost), previous_total_value: r2(prevTotalVal),
            resulting_stock: calc.resultingStock, resulting_unit_cost: r4(calc.resultingAverageCost),
            resulting_total_value: r2(calc.resultingTotalValue),
            source_reference_id: `${existente.purchase_number}:RECEPCION:${receivedAt.getTime()}`, source_module: 'PURCHASES_RECEPTION',
            notes: `Recepción parcial/total de compra ${existente.purchase_number}`,
          },
        });
        await tx.nationalPurchaseItem.update({
          where: { id: fila.item.id },
          data: { received_quantity: { increment: totalMovimiento } },
        });
        if (rechazada > 0) {
          await tx.purchaseReceptionDifference.create({ data: { purchase_id: id, item_id: fila.item.id, sku: fila.item.sku, received_quantity: cantidad, rejected_quantity: rechazada, reason: solicitud.reason!, notes: solicitud.notes?.trim() || null } });
        }
        if (cantidad > 0) recibidos.push({ item: fila.item, quantity: cantidad, unitCost: Number(fila.item.unit_cost) });
      }

      const actualizada = await tx.nationalPurchase.findUnique({ where: { id }, include: { items: true, reception_differences: true } });
      const completo = actualizada.items.every((i: any) => Number(i.received_quantity) + 0.00001 >= Number(i.quantity));
      const algo = actualizada.items.some((i: any) => Number(i.received_quantity) > 0);
      return tx.nationalPurchase.update({
        where: { id },
        data: { reception_status: completo ? 'RECIBIDA' : algo ? 'PARCIAL' : 'PENDIENTE', has_differences: actualizada.has_differences || (actualizada.reception_differences?.length ?? 0) > 0 },
        include: { items: true },
      });
    }).catch((error: unknown) => { this.logger.error(`Recepción falló: ${error instanceof Error ? error.stack : String(error)}`); throw error; });

    const totalRecepcion = recibidos.reduce((sum, r) => sum + r.quantity * r.unitCost, 0);
    const mapped = mapPurchaseRecord(result, { includeExtended: true, includeItemsCount: true });
    const contabilidad = await this.registrarAsientoRecepcion(companyId, mapped, totalRecepcion, receivedAt);
    return { ...mapped, contabilidad };
  }

  async listPayments(companyId: string, id: string) {
    const purchase = await this.prisma.nationalPurchase.findFirst({
      where: { id, company_id: companyId },
      select: { purchase_number: true },
    });
    let referenceNumber = purchase?.purchase_number;
    if (!referenceNumber) {
      const impDelegate = (this.prisma as any).importOrder;
      const impOrder = impDelegate?.findFirst
        ? await impDelegate.findFirst({
            where: { id, company_id: companyId },
            select: { order_number: true },
          })
        : null;
      referenceNumber = impOrder?.order_number;
    }
    if (!referenceNumber) throw new NotFoundException('Compra no encontrada.');
    const pagos = await this.prisma.treasuryMovement.findMany({
      where: {
        company_id: companyId,
        source_module: 'PURCHASES',
        source_reference_id: referenceNumber,
        direction: 'EGRESO',
      },
      orderBy: { movement_date: 'desc' },
    });
    return pagos.map((p) => ({
      id: p.id,
      date: p.movement_date,
      amount: Number(p.amount),
      paymentMethod: p.payment_method,
      bankName: p.bank_name,
      concept: p.concept,
    }));
  }

  async createManualPayable(companyId: string, dto: { supplierName: string; supplierDocNumber: string; description: string; amount: number; issueDate?: string; currencyCode?: string; exchangeRate?: number }) {
    const montoOriginal = Math.round(Number(dto.amount) * 100) / 100;
    if (!(montoOriginal > 0)) throw new BadRequestException('El monto debe ser mayor a cero.');
    const moneda = (dto.currencyCode ?? 'PEN').trim().toUpperCase();
    if (!['PEN', 'USD'].includes(moneda)) throw new BadRequestException('La moneda debe ser PEN o USD.');
    const tipoCambio = moneda === 'USD' ? Number(dto.exchangeRate) : 1;
    if (moneda === 'USD' && !(tipoCambio > 0)) throw new BadRequestException('Indique un tipo de cambio mayor a cero.');
    const monto = Math.round(montoOriginal * tipoCambio * 100) / 100;
    if (!dto.supplierName?.trim() || !dto.supplierDocNumber?.trim()) throw new BadRequestException('Proveedor y documento son obligatorios.');
    const reglas = await this.prisma.accountingRule.findMany({ where: { company_id: companyId, process_code: 'GASTO', is_active: true }, orderBy: { line_order: 'asc' } });
    const lineas = new Set(reglas.map((r) => r.line_order));
    if (reglas.length === 0 || ![1, 3].every((n) => lineas.has(n))) {
      throw new BadRequestException('Las reglas GASTO están incompletas: se requieren las líneas 1 y 3.');
    }
    const fecha = dto.issueDate ? new Date(dto.issueDate) : new Date();
    const numero = `CXP-${Date.now().toString().slice(-8)}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const compra = await this.prisma.nationalPurchase.create({
      data: {
        company_id: companyId, purchase_number: numero, supplier_doc_type: '6', supplier_doc_number: dto.supplierDocNumber.trim(),
        supplier_name: dto.supplierName.trim(), document_type_code: '00', document_serial: 'MANUAL', document_number: numero,
        issue_date: fecha, accounting_date: fecha, currency_code: moneda, exchange_rate: moneda === 'USD' ? tipoCambio : null, net_amount: monto, igv_amount: 0, total_amount: monto,
        status: 'REGISTRADA', reception_status: 'RECIBIDA', paid_amount: 0, notes: `CxP manual: ${dto.description.trim()}${moneda === 'USD' ? ` (USD ${montoOriginal.toFixed(2)} @ ${tipoCambio})` : ''}`,
      },
    });
    if (this.accounting) {
      const porOrden = new Map(reglas.map((r) => [r.line_order, r.account_code]));
      const periodo = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
      await this.accounting.execute({
        companyId, period: periodo, entryDate: fecha.toISOString(), glosa: `CxP manual ${dto.supplierName.trim()} · ${dto.description.trim()}`,
        sourceModule: 'MANUAL_PAYABLE', journalCode: 'GAS', sourceReferenceId: compra.id, idempotencyKey: `manual-payable:${compra.id}`,
        lines: [
          { lineOrder: 1, accountCode: porOrden.get(1)!, accountName: 'Gasto', debitAmount: monto, creditAmount: 0 },
          { lineOrder: 2, accountCode: porOrden.get(3)!, accountName: 'Cuentas por pagar', debitAmount: 0, creditAmount: monto },
        ],
      });
    }
    return compra;
  }

  private async marcarCuotasPagadas(companyId: string, purchaseId: string, pagado: number) {
    if (!this.prisma.purchasePaymentSchedule) return;
    const cuotas = await this.prisma.purchasePaymentSchedule.findMany({ where: { company_id: companyId, purchase_id: purchaseId, status: 'PROGRAMADO' }, orderBy: { scheduled_date: 'asc' } });
    let acumulado = 0;
    for (const cuota of cuotas) {
      acumulado += Number(cuota.amount);
      if (acumulado > pagado + 0.005) break;
      await this.prisma.purchasePaymentSchedule.update({ where: { id: cuota.id }, data: { status: 'PAGADO', paid_at: new Date() } });
    }
  }

  async supplierStatement(companyId: string, supplierDoc: string, options: { limit?: number; offset?: number } = {}) {
    const rawLimit = Number(options.limit);
    const rawOffset = Number(options.offset);
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 100;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
    const where: any = { company_id: companyId, supplier_doc_number: supplierDoc.trim(), status: { not: 'ANULADA' } };
    const [compras, resumen] = await Promise.all([
      this.prisma.nationalPurchase.findMany({
        where,
        orderBy: { issue_date: 'desc' },
        skip: offset,
        take: limit,
        select: { id: true, purchase_number: true, document_serial: true, document_number: true, issue_date: true, total_amount: true, paid_amount: true, credit_amount: true, status: true },
      }),
      this.prisma.nationalPurchase.aggregate({
        where,
        _sum: { total_amount: true, paid_amount: true, credit_amount: true },
        _count: { _all: true },
      }),
    ]);
    const numeros = compras.map((c) => c.purchase_number);
    const numerosSet = new Set(numeros);
    const pagos = numeros.length === 0 ? [] : (await this.prisma.treasuryMovement.findMany({
      where: { company_id: companyId, source_module: 'PURCHASES', direction: 'EGRESO', source_reference_id: { in: numeros } },
      orderBy: { movement_date: 'desc' },
    })).filter((p) => numerosSet.has(p.source_reference_id ?? ''));
    const total = Number(resumen._sum?.total_amount ?? 0);
    const pagado = Number(resumen._sum?.paid_amount ?? 0);
    const acreditado = Number(resumen._sum?.credit_amount ?? 0);
    const totalRegistros = Number(resumen._count?._all ?? 0);
    return {
      supplierDoc: supplierDoc.trim(),
      purchases: compras.map((c) => ({ id: c.id, number: c.purchase_number, document: `${c.document_serial}-${c.document_number}`, date: c.issue_date, total: Number(c.total_amount), paid: Number(c.paid_amount ?? 0), balance: Math.round((Number(c.total_amount) - Number(c.credit_amount ?? 0) - Number(c.paid_amount ?? 0)) * 100) / 100, status: c.status })),
      payments: pagos.map((p) => ({ id: p.id, date: p.movement_date, amount: Number(p.amount), method: p.payment_method, reference: p.source_reference_id, concept: p.concept })),
      totals: { total: Math.round(total * 100) / 100, paid: Math.round(pagado * 100) / 100, credited: Math.round(acreditado * 100) / 100, balance: Math.round((total - acreditado - pagado) * 100) / 100 },
      pagination: { limit, offset, total: totalRegistros, hasMore: offset + compras.length < totalRegistros },
    };
  }

  async listPayables(companyId: string) {
    const compras = await this.prisma.nationalPurchase.findMany({
      where: { company_id: companyId, status: { not: 'ANULADA' } },
      select: { supplier_doc_number: true, supplier_name: true, total_amount: true, paid_amount: true, credit_amount: true, issue_date: true, created_at: true },
    });
    const mapa = new Map<
      string,
      { supplierDocNumber: string; supplierName: string; total: number; paid: number; balance: number; count: number; aging: { d0_30: number; d31_60: number; d61_90: number; d90_plus: number }; overdue: number; oldestDays: number; lastActivityAt: Date | null }
    >();
    for (const c of compras) {
      const actual = mapa.get(c.supplier_doc_number) ?? {
        supplierDocNumber: c.supplier_doc_number,
        supplierName: c.supplier_name,
        total: 0,
        paid: 0,
        balance: 0,
        count: 0,
        aging: { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 },
        overdue: 0,
        oldestDays: 0,
        lastActivityAt: null,
      };
      const total = Number(c.total_amount);
      const paid = Number(c.paid_amount ?? 0);
      const credited = Number(c.credit_amount ?? 0);
      actual.total += total;
      actual.paid += paid;
      actual.balance += total - credited - paid;
      actual.count += 1;
      if (c.created_at && (!actual.lastActivityAt || c.created_at > actual.lastActivityAt)) actual.lastActivityAt = c.created_at;
      const saldo = total - credited - paid;
      const dias = c.issue_date ? Math.max(0, Math.floor((Date.now() - new Date(c.issue_date).getTime()) / 86400000)) : 0;
      if (saldo > 0.005) {
        if (dias <= 30) actual.aging.d0_30 += saldo;
        else if (dias <= 60) actual.aging.d31_60 += saldo;
        else if (dias <= 90) actual.aging.d61_90 += saldo;
        else actual.aging.d90_plus += saldo;
        if (dias > 30) actual.overdue += saldo;
        actual.oldestDays = Math.max(actual.oldestDays, dias);
      }
      mapa.set(c.supplier_doc_number, actual);
    }
    return [...mapa.values()].map((c) => ({
      ...c,
      total: Math.round(c.total * 100) / 100,
      paid: Math.round(c.paid * 100) / 100,
      balance: Math.round(c.balance * 100) / 100,
      overdue: Math.round(c.overdue * 100) / 100,
      aging: {
        d0_30: Math.round(c.aging.d0_30 * 100) / 100,
        d31_60: Math.round(c.aging.d31_60 * 100) / 100,
        d61_90: Math.round(c.aging.d61_90 * 100) / 100,
        d90_plus: Math.round(c.aging.d90_plus * 100) / 100,
      },
    }));
  }

  /** Registra un pago total o parcial y su asiento CxP contra caja/banco. */
  async cancelPurchase(companyId: string, id: string) {
    const purchase = await this.prisma.nationalPurchase.findFirst({ where: { id, company_id: companyId }, include: { items: true } });
    if (!purchase) {
      const impDelegate = (this.prisma as any).importOrder;
      const impOrder = impDelegate?.findFirst
        ? await impDelegate.findFirst({
            where: { id, company_id: companyId },
            include: { items: true, documents: true },
          })
        : null;
      if (!impOrder) throw new NotFoundException('Compra no encontrada.');
      if (impOrder.status === 'CANCELADA') throw new BadRequestException('El pedido al exterior ya está anulado.');
      if (Number(impOrder.paid_amount ?? 0) > 0) {
        throw new BadRequestException('No se puede anular un pedido al exterior que ya registra pagos.');
      }
      if (impOrder.shipment_id || impOrder.current_stage_index >= 3) {
        throw new BadRequestException('No se puede anular un pedido al exterior con embarque o expediente aduanero iniciado.');
      }
      const cancelled = await impDelegate.update({
        where: { id: impOrder.id },
        data: { status: 'CANCELADA' },
        include: { items: true, documents: true },
      });
      return mapPurchaseRecord(this.mapImportOrderToPurchase(cancelled), { includeExtended: true, includeItemsCount: true });
    }
    if (purchase.status === 'ANULADA') throw new BadRequestException('La compra ya está anulada.');
    if (Number(purchase.paid_amount ?? 0) > 0) throw new BadRequestException('No se puede anular una compra con pagos registrados.');
    if (Number(purchase.credit_amount ?? 0) > 0) throw new BadRequestException('No se puede anular una compra con notas de crédito.');
    if (purchase.reception_status !== 'PENDIENTE') throw new BadRequestException('No se puede anular una compra con mercadería recibida.');

    if (this.accounting) {
      const existente = await this.prisma.accountingEntry.findFirst({
        where: { company_id: companyId, source_module: 'PURCHASES', source_reference_id: purchase.purchase_number },
      });
      if (existente) {
        const reglas = await this.prisma.accountingRule.findMany({ where: { company_id: companyId, process_code: 'COMPRA', is_active: true }, orderBy: { line_order: 'asc' } });
        const porOrden = new Map<number, string>(reglas.map((r) => [Number(r.line_order), String(r.account_code)]));
        if (![1, 2, 3].every((n) => porOrden.has(n))) throw new BadRequestException('Las reglas COMPRA están incompletas para revertir el asiento.');
        const fecha = new Date();
        await this.accounting.execute({
          companyId,
          period: `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`,
          entryDate: fecha.toISOString(),
          glosa: `Anulación compra ${purchase.document_serial}-${purchase.document_number} · ${purchase.supplier_name}`,
          sourceModule: 'PURCHASES_CANCEL',
          journalCode: 'COM',
          sourceReferenceId: `${purchase.purchase_number}:ANULACION`,
          lines: [
            { lineOrder: 1, accountCode: porOrden.get(3)!, accountName: 'Cuentas por pagar', debitAmount: Number(purchase.total_amount), creditAmount: 0 },
            { lineOrder: 2, accountCode: porOrden.get(1)!, accountName: 'Compras', debitAmount: 0, creditAmount: Number(purchase.net_amount) },
            { lineOrder: 3, accountCode: porOrden.get(2)!, accountName: 'IGV crédito fiscal', debitAmount: 0, creditAmount: Number(purchase.igv_amount) },
          ],
        });
      }
    }
    const actualizada = await this.prisma.nationalPurchase.update({ where: { id }, data: { status: 'ANULADA' }, include: { items: true } });
    return mapPurchaseRecord(actualizada, { includeExtended: true, includeItemsCount: true });
  }

  async listSupplierCreditNotes(companyId: string, purchaseId: string) {
    const purchase = await this.prisma.nationalPurchase.findFirst({ where: { id: purchaseId, company_id: companyId }, select: { id: true } });
    if (!purchase) throw new NotFoundException('Compra no encontrada.');
    return this.prisma.supplierCreditNote.findMany({ where: { company_id: companyId, purchase_id: purchaseId }, orderBy: { created_at: 'desc' } });
  }

  async createSupplierCreditNote(companyId: string, purchaseId: string, dto: { amount: number; reason: string; issueDate?: string; notes?: string }, createdBy?: string) {
    const monto = Math.round(Number(dto.amount) * 100) / 100;
    if (!(monto > 0)) throw new BadRequestException('El importe debe ser mayor a cero.');
    if (!dto.reason?.trim()) throw new BadRequestException('Indique el motivo de la nota de crédito.');
    const fecha = dto.issueDate ? new Date(dto.issueDate) : new Date();
    const year = fecha.getFullYear();
    const neto = Math.round((monto / 1.18) * 100) / 100;
    const igv = Math.round((monto - neto) * 100) / 100;
    const resultado = await this.runTransaction(async (tx: any) => {
      // El lock y la creación viven en la misma transacción: si solo se
      // protegiera la lectura del máximo, dos notas concurrentes podrían
      // obtener el mismo número antes de que la primera se confirme.
      await tx.$queryRaw`SELECT 1::int AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`supplier-credit-note:${companyId}:${year}`})::bigint)) AS lock`;
      const purchase = await tx.nationalPurchase.findFirst({ where: { id: purchaseId, company_id: companyId } });
      if (!purchase) throw new NotFoundException('Compra no encontrada.');
      if (purchase.status === 'ANULADA') throw new BadRequestException('La compra está anulada.');
      const total = Number(purchase.total_amount);
      const credito = Number(purchase.credit_amount ?? 0);
      const pagado = Number(purchase.paid_amount ?? 0);
      const disponible = Math.round((total - credito - pagado) * 100) / 100;
      if (monto > disponible + 0.005) throw new BadRequestException(`El importe debe estar entre 0.01 y ${disponible.toFixed(2)}.`);
      const maxRows = await tx.$queryRaw<Array<{ max_seq: number | string | null }>>`
        SELECT COALESCE(MAX(CASE WHEN note_number ~ ${`^NCC-${year}-[0-9]+$`}
          THEN split_part(note_number, '-', 3)::int END), 0) AS max_seq
        FROM supplier_credit_notes
        WHERE company_id = ${companyId} AND note_number LIKE ${`NCC-${year}-%`}
      `;
      const numero = `NCC-${year}-${String(Number(maxRows[0]?.max_seq ?? 0) + 1).padStart(4, '0')}`;
      const nota = await tx.supplierCreditNote.create({ data: { company_id: companyId, purchase_id: purchaseId, note_number: numero, issue_date: fecha, amount: monto, net_amount: neto, igv_amount: igv, reason: dto.reason.trim(), notes: dto.notes?.trim() || null, created_by: createdBy || null } });
      const nuevoCredito = Math.round((credito + monto) * 100) / 100;
      await tx.nationalPurchase.update({ where: { id: purchaseId }, data: { credit_amount: nuevoCredito, status: pagado + nuevoCredito >= total - 0.005 ? 'PAGADA' : 'PAGO_PARCIAL' } });
      return { nota, numero, purchase };
    });
    const { nota, numero, purchase } = resultado;
    if (this.accounting) {
      const reglas = await this.prisma.accountingRule.findMany({ where: { company_id: companyId, process_code: 'COMPRA', is_active: true }, orderBy: { line_order: 'asc' } });
      const porOrden = new Map<number, string>(reglas.map((r) => [Number(r.line_order), String(r.account_code)]));
      if ([1, 2, 3].every((n) => porOrden.has(n))) {
        await this.accounting.execute({ companyId, period: `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`, entryDate: fecha.toISOString(),
          glosa: `Nota de crédito proveedor ${numero} · ${purchase.supplier_name}`, sourceModule: 'SUPPLIER_CREDIT_NOTE', journalCode: 'COM', sourceReferenceId: numero, idempotencyKey: `supplier-credit-note:${nota.id}`,
          lines: [
            { lineOrder: 1, accountCode: porOrden.get(3)!, accountName: 'Cuentas por pagar', debitAmount: monto, creditAmount: 0 },
            { lineOrder: 2, accountCode: porOrden.get(1)!, accountName: 'Compras', debitAmount: 0, creditAmount: neto },
            { lineOrder: 3, accountCode: porOrden.get(2)!, accountName: 'IGV crédito fiscal', debitAmount: 0, creditAmount: igv },
          ] });
      }
    }
    return { note: nota, purchase: await this.getPurchaseById(companyId, purchaseId) };
  }

  async payPurchase(companyId: string, id: string, dto: PayPurchaseDto, confirmedBy?: string) {
    let purchase: any = await this.prisma.nationalPurchase.findFirst({
      where: { id, company_id: companyId },
      include: { items: true },
    });
    if (!purchase) {
      const impDelegate = (this.prisma as any).importOrder;
      const impOrder = impDelegate?.findFirst
        ? await impDelegate.findFirst({
            where: { id, company_id: companyId },
            include: { items: true, documents: true },
          })
        : null;
      if (!impOrder) throw new NotFoundException('Compra no encontrada.');
      return this.executeImportOrderPurchaseOrPayment(
        companyId,
        impOrder,
        {
          paidAmount: dto.amount,
          paymentDate: dto.paymentDate,
          paymentMethod: dto.paymentMethod,
          bankName: dto.bankName,
          purchaseDocNumber: dto.referenceNumber,
          purchaseDocUrl: dto.documentUrl,
          documentFileName: dto.documentFileName,
          treasuryAccountId: dto.treasuryAccountId,
        },
        true,
        confirmedBy,
      );
    }
    if (purchase.status === 'ANULADA') throw new BadRequestException('La compra está anulada.');
    if (purchase.status === 'PAGADA') throw new BadRequestException('La compra ya está pagada.');

    let total = Number(purchase.total_amount);
    const pagado = Number(purchase.paid_amount ?? 0);
    const credito = Number(purchase.credit_amount ?? 0);
    const saldo = Math.round((total - credito - pagado) * 100) / 100;
    let monto = Math.round(Number(dto.amount ?? saldo) * 100) / 100;
    if (!(monto > 0) || monto > saldo) {
      throw new BadRequestException(`El monto debe estar entre 0.01 y ${saldo.toFixed(2)}.`);
    }
    const fecha = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
    const metodo = dto.paymentMethod ?? 'TRANSFERENCIA';
    const reglasPago = this.accounting
      ? await this.prisma.accountingRule.findMany({ where: { company_id: companyId, process_code: 'PAGO', is_active: true }, orderBy: { line_order: 'asc' } })
      : [];
    if (this.accounting && reglasPago.length === 0) {
      throw new BadRequestException('No hay reglas contables para PAGO. Configúrelas antes de pagar.');
    }
    let nuevoPagado = Math.round((pagado + monto) * 100) / 100;
    let nuevoEstado = nuevoPagado + credito >= total - 0.005 ? 'PAGADA' : 'PAGO_PARCIAL';

    const movimiento = await this.runTransaction(async (tx: any) => {
      // Seriabiliza pagos concurrentes de la misma compra y recalcula el saldo
      // dentro de la transacción para no sobrepagar ni duplicar movimientos.
      await tx.$queryRaw`SELECT 1::int AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${`purchase-pay:${companyId}:${id}`})::bigint)) AS lock`;
      const actual = await tx.nationalPurchase.findFirst({
        where: { id, company_id: companyId },
        include: { items: true },
      });
      if (!actual) throw new NotFoundException('Compra no encontrada.');
      if (actual.status === 'ANULADA') throw new BadRequestException('La compra está anulada.');
      if (actual.status === 'PAGADA') throw new BadRequestException('La compra ya está pagada.');
      const pagadoActual = Number(actual.paid_amount ?? 0);
      const creditoActual = Number(actual.credit_amount ?? 0);
      const totalActual = Number(actual.total_amount);
      const saldoActual = Math.round((totalActual - creditoActual - pagadoActual) * 100) / 100;
      monto = Math.round(Number(dto.amount ?? saldoActual) * 100) / 100;
      if (!(monto > 0) || monto > saldoActual) {
        throw new BadRequestException(`El monto debe estar entre 0.01 y ${saldoActual.toFixed(2)}.`);
      }
      nuevoPagado = Math.round((pagadoActual + monto) * 100) / 100;
      nuevoEstado = nuevoPagado + creditoActual >= totalActual - 0.005 ? 'PAGADA' : 'PAGO_PARCIAL';
      total = totalActual;
      purchase = actual;
      const creado = await tx.treasuryMovement.create({
        data: {
          company_id: companyId,
          movement_date: fecha,
          direction: 'EGRESO',
          document_reference: `${actual.document_serial}-${actual.document_number}`,
          counterpart_name: actual.supplier_name,
          concept: `Pago ${nuevoEstado === 'PAGADA' ? 'total' : 'parcial'} compra ${actual.purchase_number}`,
          amount: monto,
          source_module: 'PURCHASES',
          source_reference_id: actual.purchase_number,
          payment_method: metodo,
          bank_name: dto.bankName ?? null,
        },
      });
      await tx.nationalPurchase.update({
        where: { id },
        data: { status: nuevoEstado, paid_amount: nuevoPagado },
      });
      return creado;
    });

    await this.marcarCuotasPagadas(companyId, id, nuevoPagado);
    if (this.accounting) {
      const porOrdenPago = new Map<number, string>(reglasPago.map((r: any) => [Number(r.line_order), String(r.account_code)]));
      const cuentaCxp = porOrdenPago.get(1);
      const cuentaBanco = porOrdenPago.get(2);
      if (!cuentaCxp || (!cuentaBanco && metodo !== 'EFECTIVO')) {
        throw new BadRequestException('Las reglas PAGO están incompletas: faltan las líneas 1 y 2.');
      }
      const cxp = cuentaCxp;
      const respaldo = {
        code: metodo === 'EFECTIVO' ? '1011' : cuentaBanco!,
        name: metodo === 'EFECTIVO' ? 'Caja principal' : 'Cuenta corriente',
      };
      // La cuenta elegida en tesorería manda; si no llega, se conserva la regla.
      const cuentaCaja = this.tesoreria
        ? await this.tesoreria.cuentaParaAsiento(companyId, dto.treasuryAccountId, respaldo)
        : respaldo;
      const periodo = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
      await this.accounting.execute({
        companyId,
        period: periodo,
        entryDate: fecha.toISOString(),
        glosa: `Pago ${nuevoEstado === 'PAGADA' ? 'total' : 'parcial'} compra ${purchase.purchase_number} · ${purchase.supplier_name}`,
        sourceModule: 'PURCHASES',
        journalCode: 'CAJ',
        sourceReferenceId: `PAGO-${purchase.purchase_number}-${movimiento.id}`,
        idempotencyKey: `purchase-payment:${movimiento.id}`,
        lines: [
          {
            lineOrder: 1,
            accountCode: cxp,
            accountName: 'Cuentas por pagar comerciales',
            debitAmount: monto,
            creditAmount: 0,
          },
          {
            lineOrder: 2,
            accountCode: cuentaCaja.code,
            accountName: cuentaCaja.name,
            debitAmount: 0,
            creditAmount: monto,
          },
        ],
      });
    }

    return {
      id,
      status: nuevoEstado,
      amount: monto,
      paidAmount: nuevoPagado,
      balance: Math.round((total - nuevoPagado) * 100) / 100,
      paymentMethod: metodo,
      customsSync:
        nuevoEstado === 'PAGADA'
          ? await this.syncLinkedCustomsSettlementsOnPaid(companyId, purchase, {
              paidAt: fecha,
              bankName: dto.bankName || '018',
              referenceNumber: dto.referenceNumber || `PAGO-${purchase.purchase_number}`,
            })
          : undefined,
    };
  }

  private async syncLinkedCustomsSettlementsOnPaid(
    companyId: string,
    purchase: { id: string; purchase_number: string },
    paymentInfo: { paidAt: Date; bankName: string; referenceNumber: string },
  ): Promise<{ syncedCount: number; levanteGranted: boolean } | undefined> {
    const settlementDelegate = (this.prisma as any).customsSettlement;
    if (!settlementDelegate?.findMany || !settlementDelegate?.update) {
      return undefined;
    }

    const linkedSettlements = await settlementDelegate.findMany({
      where: {
        declaration: { company_id: companyId },
        status: { notIn: ['PAGADA', 'ANULADA'] },
        OR: [
          { voucher_storage_url: `payable:${purchase.id}` },
          { bank_operation_number: purchase.purchase_number },
        ],
      },
      include: { declaration: true },
    });

    if (!Array.isArray(linkedSettlements) || linkedSettlements.length === 0) {
      return undefined;
    }

    let syncedCount = 0;
    let levanteGranted = false;

    for (const s of linkedSettlements) {
      await settlementDelegate.update({
        where: { id: s.id },
        data: {
          status: 'PAGADA',
          paid_at: paymentInfo.paidAt,
          bank_code: paymentInfo.bankName.slice(0, 20),
          bank_operation_number: paymentInfo.referenceNumber.slice(0, 50),
        },
      });
      syncedCount += 1;

      const shipmentId = s.declaration?.shipment_id;
      if (!shipmentId) continue;

      const cdaRef = s.cda_number || s.settlement_number || s.id;
      const duaRef = s.declaration?.dua_number || cdaRef;

      if ((this.prisma as any).customsShipmentEvent?.create) {
        await (this.prisma as any).customsShipmentEvent.create({
          data: {
            shipment_id: shipmentId,
            event_type: 'PAGO_TRIBUTOS',
            event_timestamp: paymentInfo.paidAt,
            registered_by: 'COMPRAS_TESORERIA',
            reference_code: String(cdaRef),
            event_value: `Pagado en Compras (${purchase.purchase_number}) | Monto: S/ ${Number(s.amount_pen || 0).toFixed(2)}`,
          },
        });
      }

      const allForDec = await settlementDelegate.findMany({
        where: { declaration_id: s.declaration_id },
      });
      const allPaid =
        Array.isArray(allForDec) &&
        allForDec.length > 0 &&
        allForDec.every((item: any) => item.status === 'PAGADA' || item.status === 'ANULADA');

      if (allPaid && (this.prisma as any).importOrder?.findFirst) {
        const order = await (this.prisma as any).importOrder.findFirst({
          where: { shipment_id: shipmentId, company_id: companyId },
        });
        if (order) {
          if ((order.current_stage_index ?? 0) < 9) {
            await (this.prisma as any).importOrder.update({
              where: { id: order.id },
              data: {
                current_stage_index: 9,
                current_stage: 'Tributos',
                status: 'EN_DESPACHO',
              },
            });
          }
          if ((this.prisma as any).importOrderDocument?.findFirst) {
            const existingTributoDoc = await (this.prisma as any).importOrderDocument.findFirst({
              where: {
                order_id: order.id,
                document_type: 'LIQUIDACION_TRIBUTOS',
                document_number: String(cdaRef),
              },
            });
            if (!existingTributoDoc) {
              await (this.prisma as any).importOrderDocument.create({
                data: {
                  order_id: order.id,
                  stage_index: 9,
                  stage_name: 'Tributos',
                  document_type: 'LIQUIDACION_TRIBUTOS',
                  document_number: String(cdaRef),
                  file_name: `CDA_${cdaRef}.pdf`,
                  storage_url: `/documents/customs/cda/${cdaRef}.pdf`,
                  uploaded_by: 'COMPRAS_TESORERIA',
                },
              });
            }
          }
        }
      }

      if (allPaid && s.declaration?.channel === 'VERDE') {
        levanteGranted = true;
        if ((this.prisma as any).customsShipment?.updateMany) {
          await (this.prisma as any).customsShipment.updateMany({
            where: { id: shipmentId, company_id: companyId },
            data: { status: 'CON_LEVANTE' },
          });
        }
        if ((this.prisma as any).customsShipmentEvent?.create) {
          await (this.prisma as any).customsShipmentEvent.create({
            data: {
              shipment_id: shipmentId,
              event_type: 'LEVANTE',
              event_timestamp: paymentInfo.paidAt,
              registered_by: 'DESPACHO_SUNAT',
              reference_code: String(duaRef),
              event_value: 'Levante Automático SUNAT (Canal VERDE + CDA pagado en Compras)',
            },
          });
        }
        if ((this.prisma as any).importOrder?.findFirst) {
          const order = await (this.prisma as any).importOrder.findFirst({
            where: { shipment_id: shipmentId, company_id: companyId },
          });
          if (order) {
            if ((order.current_stage_index ?? 0) < 10) {
              await (this.prisma as any).importOrder.update({
                where: { id: order.id },
                data: {
                  current_stage_index: 10,
                  current_stage: 'Levante',
                  status: 'CON_LEVANTE',
                },
              });
            }
            if ((this.prisma as any).importOrderDocument?.findFirst) {
              const existingLevanteDoc = await (this.prisma as any).importOrderDocument.findFirst({
                where: {
                  order_id: order.id,
                  document_type: 'LEVANTE_AUTORIZADO',
                  document_number: `LEVANTE-${duaRef}`,
                },
              });
              if (!existingLevanteDoc) {
                await (this.prisma as any).importOrderDocument.create({
                  data: {
                    order_id: order.id,
                    stage_index: 10,
                    stage_name: 'Levante',
                    document_type: 'LEVANTE_AUTORIZADO',
                    document_number: `LEVANTE-${duaRef}`,
                    file_name: `LEVANTE_${duaRef}.pdf`,
                    storage_url: `/documents/customs/levante/${duaRef}.pdf`,
                    uploaded_by: 'DESPACHO_SUNAT',
                  },
                });
              }
            }
          }
        }
      }
    }

    return { syncedCount, levanteGranted };
  }

  async confirmImportPurchase(
    companyId: string,
    id: string,
    dto: ConfirmImportPurchaseDto,
    confirmedBy?: string,
  ) {
    const impDelegate = (this.prisma as any).importOrder;
    if (!impDelegate?.findFirst) {
      throw new NotFoundException('Módulo de órdenes de importación no disponible.');
    }
    const impOrder = await impDelegate.findFirst({
      where: { id, company_id: companyId },
      include: { items: true, documents: true },
    });
    if (!impOrder) {
      throw new NotFoundException(`Pedido al exterior con id ${id} no encontrado.`);
    }
    return this.executeImportOrderPurchaseOrPayment(companyId, impOrder, dto, false, confirmedBy);
  }

  private async executeImportOrderPurchaseOrPayment(
    companyId: string,
    impOrder: any,
    dto: ConfirmImportPurchaseDto,
    requirePositiveAmount: boolean,
    confirmedBy?: string,
  ) {
    if (impOrder.status === 'CANCELADA') {
      throw new BadRequestException('El pedido al exterior está anulado.');
    }

    const total = Number(impOrder.total_cif) > 0 ? r2(Number(impOrder.total_cif)) : r2(Number(impOrder.total_fob));
    const pagadoActual = r2(Number(impOrder.paid_amount ?? 0));
    const saldo = Math.max(0, r2(total - pagadoActual));
    const monto = dto.paidAmount !== undefined ? r2(Number(dto.paidAmount)) : requirePositiveAmount ? saldo : 0;

    if (requirePositiveAmount && !(monto > 0)) {
      throw new BadRequestException(`El monto debe ser mayor a cero y no superar ${saldo.toFixed(2)}.`);
    }
    if (monto < 0 || (monto > 0 && monto > saldo + 0.01)) {
      throw new BadRequestException(`El monto a pagar (${monto.toFixed(2)}) excede el saldo pendiente (${saldo.toFixed(2)}).`);
    }

    const fecha = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
    const metodo = dto.paymentMethod ?? 'TRANSFERENCIA';
    const resolvedTreasury =
      dto.treasuryAccountId && this.tesoreria
        ? await this.tesoreria.resolve(companyId, dto.treasuryAccountId)
        : null;
    const bankLabel =
      dto.bankName?.trim() ||
      (resolvedTreasury
        ? [resolvedTreasury.bankName || resolvedTreasury.name, resolvedTreasury.accountNumber]
            .filter(Boolean)
            .join(' · ')
        : undefined);
    const docRef =
      dto.purchaseDocNumber?.trim() ||
      impOrder.purchase_doc_number ||
      impOrder.proforma_number ||
      impOrder.order_number;
    const docUrl = dto.purchaseDocUrl?.trim() || impOrder.purchase_doc_url || undefined;
    const actor = confirmedBy?.trim() || 'Encargado de Compras';
    const nuevoPagado = r2(pagadoActual + monto);
    const shouldPromoteToApproved = impOrder.status === 'PENDIENTE_COMPRA' || impOrder.current_stage_index < 1;

    const resultTx = await this.runTransaction(async (tx: any) => {
      let movimiento: any = null;
      if (monto > 0) {
        movimiento = await tx.treasuryMovement.create({
          data: {
            company_id: companyId,
            movement_date: fecha,
            direction: 'EGRESO',
            document_reference: docRef,
            counterpart_name: impOrder.supplier_name,
            concept: `Pago exterior ${nuevoPagado >= total - 0.01 ? 'total' : 'parcial'} (${impOrder.currency_code || 'USD'}) ${impOrder.order_number}`,
            amount: monto,
            source_module: 'PURCHASES',
            source_reference_id: impOrder.order_number,
            payment_method: metodo,
            bank_name: bankLabel ?? null,
          },
        });
      }

      const updateData: any = {
        paid_amount: nuevoPagado,
        purchase_doc_number: docRef,
        ...(docUrl ? { purchase_doc_url: docUrl } : {}),
        purchase_confirmed_at: impOrder.purchase_confirmed_at ?? new Date(),
        purchase_confirmed_by: impOrder.purchase_confirmed_by ?? actor,
        ...(dto.notes?.trim()
          ? { notes: `${impOrder.notes ? `${impOrder.notes} · ` : ''}Compras: ${dto.notes.trim()}`.slice(0, 300) }
          : {}),
      };

      if (shouldPromoteToApproved) {
        updateData.status = 'APROBADA';
        updateData.current_stage = 'Aprobación / OC';
        updateData.current_stage_index = 1;
      }

      const updatedOrder = await tx.importOrder.update({
        where: { id: impOrder.id },
        data: updateData,
        include: { items: true, documents: true },
      });

      if (shouldPromoteToApproved && tx.importOrderStageHistory?.create) {
        await tx.importOrderStageHistory.create({
          data: {
            order_id: impOrder.id,
            stage_index: 1,
            stage_name: 'Aprobación / OC',
            status: 'COMPLETADO',
            user_name: actor,
            evidence_notes: `Compra al exterior confirmada desde Compras (${docRef})${monto > 0 ? ` · Abono: ${impOrder.currency_code} ${monto.toFixed(2)}` : ''}.`,
            document_url: docUrl || null,
          },
        });
      }

      if ((dto.purchaseDocUrl?.trim() || dto.purchaseDocNumber?.trim()) && tx.importOrderDocument?.create) {
        await tx.importOrderDocument.create({
          data: {
            order_id: impOrder.id,
            stage_index: 1,
            stage_name: 'Aprobación / OC',
            document_type: 'ORDEN_COMPRA',
            document_number: docRef,
            file_name: dto.documentFileName?.trim() || `Compra_Exterior_${docRef}.pdf`,
            storage_url: docUrl || `ref://${docRef}`,
            file_hash: crypto.createHash('sha256').update(`${impOrder.id}-${docRef}-${Date.now()}`).digest('hex'),
            is_mandatory: true,
            is_verified: true,
            uploaded_by: actor,
          },
        });
      }

      return { movimiento, updatedOrder };
    });

    // Intento no bloqueante de asiento contable si hay reglas PAGO configuradas
    if (monto > 0 && this.accounting && resultTx.movimiento) {
      try {
        const reglasPago = await this.prisma.accountingRule.findMany({
          where: { company_id: companyId, process_code: 'PAGO', is_active: true },
          orderBy: { line_order: 'asc' },
        });
        const porOrdenPago = new Map<number, string>(reglasPago.map((r: any) => [Number(r.line_order), String(r.account_code)]));
        const cuentaCxp = porOrdenPago.get(1);
        const cuentaBanco = porOrdenPago.get(2);
        if (cuentaCxp && (cuentaBanco || metodo === 'EFECTIVO')) {
          const respaldo = {
            code: metodo === 'EFECTIVO' ? '1011' : cuentaBanco!,
            name: metodo === 'EFECTIVO' ? 'Caja principal' : 'Cuenta corriente',
          };
          const cuentaCaja = this.tesoreria
            ? await this.tesoreria.cuentaParaAsiento(companyId, dto.treasuryAccountId, respaldo)
            : respaldo;
          const periodo = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
          await this.accounting.execute({
            companyId,
            period: periodo,
            entryDate: fecha.toISOString(),
            glosa: `Pago compra exterior ${impOrder.order_number} · ${impOrder.supplier_name}`,
            sourceModule: 'PURCHASES',
            journalCode: 'CAJ',
            sourceReferenceId: `PAGO-${impOrder.order_number}-${resultTx.movimiento.id}`,
            idempotencyKey: `purchase-payment:${resultTx.movimiento.id}`,
            lines: [
              { lineOrder: 1, accountCode: cuentaCxp, accountName: 'Cuentas por pagar exterior', debitAmount: monto, creditAmount: 0 },
              { lineOrder: 2, accountCode: cuentaCaja.code, accountName: cuentaCaja.name, debitAmount: 0, creditAmount: monto },
            ],
          });
        }
      } catch (err) {
        this.logger.warn(`Pago exterior ${impOrder.order_number} registrado sin asiento contable: ${(err as Error).message}`);
      }
    }

    const mappedStatus =
      nuevoPagado > 0 && nuevoPagado >= total - 0.01
        ? 'PAGADA'
        : nuevoPagado > 0
          ? 'PAGO_PARCIAL'
          : 'PENDIENTE';

    return {
      id: impOrder.id,
      isImportOrder: true,
      importOrderStatus: resultTx.updatedOrder.status,
      status: mappedStatus,
      amount: monto,
      paidAmount: nuevoPagado,
      balance: r2(Math.max(0, total - nuevoPagado)),
      paymentMethod: metodo,
      purchaseDocNumber: docRef,
    };
  }

  /**
   * Reintenta el asiento de una compra que quedó sin contabilizar.
   *
   * Es la acción que ofrece la auditoría para el caso "compra registrada sin
   * asiento": no crea nada nuevo, vuelve a ejecutar el mismo asiento de compra.
   */
  async postAccounting(companyId: string, id: string) {
    const compra = await this.prisma.nationalPurchase.findFirst({
      where: { id, company_id: companyId },
      include: { items: true },
    });
    if (!compra) throw new NotFoundException('Compra no encontrada.');
    if (compra.status === 'ANULADA') throw new BadRequestException('La compra está anulada.');

    const existente = await this.prisma.accountingEntry.findFirst({
      where: {
        company_id: companyId,
        source_module: 'PURCHASES',
        source_reference_id: compra.purchase_number,
      },
      select: { id: true },
    });
    if (existente) {
      return { compra: compra.purchase_number, asientoGenerado: true, yaExistia: true };
    }

    const mapped = mapPurchaseRecord(compra, { includeExtended: true, includeItemsCount: false });
    const contabilidad = await this.registrarAsientoCompra(
      companyId,
      mapped,
      new Date(compra.issue_date),
    );
    return { compra: compra.purchase_number, ...contabilidad, yaExistia: false };
  }

  /** Asiento de compra PCGE: Naturaleza (60/40/42) y Destino al almacén (20/61). */
  private async registrarAsientoCompra(
    companyId: string,
    purchase: any,
    issueDate: Date,
  ): Promise<{ asientoGenerado: boolean; motivo?: string }> {
    if (!this.accounting) return { asientoGenerado: false, motivo: 'contabilidad deshabilitada' };

    const existente = await this.prisma.accountingEntry.findFirst({
      where: {
        company_id: companyId,
        source_module: 'PURCHASES',
        source_reference_id: purchase.purchaseNumber,
      },
      select: { id: true },
    });
    if (existente) return { asientoGenerado: true };

    const configured = this.accountingMappings
      ? (await this.accountingMappings.getAccountsForOperation('COMPRA', companyId)).accounts
      : undefined;
    let accGastoCompra: string;
    let accIgvCredito: string;
    let accCxp: string;
    if (configured?.COMPRA && configured?.IGV && configured?.CXP) {
      accGastoCompra = configured.COMPRA.code;
      accIgvCredito = configured.IGV.code;
      accCxp = configured.CXP.code;
    } else {
      const reglas = await this.prisma.accountingRule.findMany({
        where: { company_id: companyId, process_code: 'COMPRA', is_active: true },
        orderBy: { line_order: 'asc' },
      });
      const porOrden = new Map<number, string>(reglas.map((r) => [r.line_order, r.account_code]));
      if (![1, 2, 3].every((n) => porOrden.has(n))) {
        const motivo = 'reglas COMPRA incompletas: se requieren las líneas 1 a 3';
        this.logger.error(`Compra ${purchase.purchaseNumber} sin reglas COMPRA completas; no se genera asiento.`);
        return { asientoGenerado: false, motivo };
      }
      accGastoCompra = porOrden.get(1)!;
      accIgvCredito = porOrden.get(2)!;
      accCxp = porOrden.get(3)!;
    }

    const periodo = `${issueDate.getFullYear()}-${String(issueDate.getMonth() + 1).padStart(2, '0')}`;
    try {
      await this.accounting.execute({
        companyId,
        period: periodo,
        entryDate: issueDate.toISOString(),
        glosa: `Compra ${purchase.documentSerial}-${purchase.documentNumber} · ${purchase.supplierName}`,
        sourceModule: 'PURCHASES',
        journalCode: 'COM',
        sourceReferenceId: purchase.purchaseNumber,
        lines: [
          // 1. Naturaleza: Compra de mercaderías
          {
            lineOrder: 1,
            accountCode: accGastoCompra,
            accountName: 'Mercaderías manufacturadas (Gasto Compra)',
            debitAmount: purchase.netAmount,
            creditAmount: 0,
          },
          // 2. Naturaleza: IGV Crédito fiscal
          {
            lineOrder: 2,
            accountCode: accIgvCredito,
            accountName: 'IGV - Cuenta propia / Crédito fiscal',
            debitAmount: purchase.igvAmount,
            creditAmount: 0,
          },
          // 3. Naturaleza: Cuentas por pagar comerciales a proveedores
          {
            lineOrder: 3,
            accountCode: accCxp,
            accountName: 'Facturas por pagar emitidas',
            debitAmount: 0,
            creditAmount: purchase.totalAmount,
          },
        ],
      });
      return { asientoGenerado: true };
    } catch (error) {
      const motivo = (error as Error).message;
      this.logger.error(
        `Compra ${purchase.purchaseNumber} registrada sin asiento: ${motivo}`,
      );
      // La compra ya está guardada: se informa el motivo en la respuesta en
      // lugar de devolver un 201 que aparente que todo se contabilizó.
      return { asientoGenerado: false, motivo: `No se pudo contabilizar la compra: ${motivo}` };
    }
  }

  /** Asiento de recepción: entrada al almacén (20) contra variación de existencias (61). */
  private async registrarAsientoRecepcion(
    companyId: string,
    purchase: any,
    importe: number,
    receivedAt: Date,
  ): Promise<{ asientoGenerado: boolean; motivo?: string }> {
    if (!this.accounting) return { asientoGenerado: false, motivo: 'contabilidad deshabilitada' };
    if (!(importe > 0)) return { asientoGenerado: true };
    const reglas = await this.prisma.accountingRule.findMany({
      where: { company_id: companyId, process_code: 'RECEPCION', is_active: true },
      orderBy: { line_order: 'asc' },
    });
    const porOrden = new Map<number, string>(reglas.map((r) => [r.line_order, r.account_code]));
    if (![1, 2].every((n) => porOrden.has(n))) {
      const motivo = 'reglas RECEPCION incompletas: se requieren las líneas 1 y 2';
      this.logger.error(`Recepción ${purchase.purchaseNumber} sin reglas RECEPCION completas; no se genera asiento.`);
      return { asientoGenerado: false, motivo };
    }
    const periodo = `${receivedAt.getFullYear()}-${String(receivedAt.getMonth() + 1).padStart(2, '0')}`;
    try {
      await this.accounting.execute({
        companyId,
        period: periodo,
        entryDate: receivedAt.toISOString(),
        glosa: `Recepción de compra ${purchase.documentSerial}-${purchase.documentNumber} · ${purchase.supplierName}`,
        sourceModule: 'PURCHASES_RECEPTION',
        journalCode: 'COM',
        sourceReferenceId: `${purchase.purchaseNumber}:RECEPCION:${receivedAt.getTime()}`,
        lines: [
          { lineOrder: 1, accountCode: porOrden.get(1)!, accountName: 'Mercaderías en almacén', debitAmount: importe, creditAmount: 0 },
          { lineOrder: 2, accountCode: porOrden.get(2)!, accountName: 'Variación de existencias', debitAmount: 0, creditAmount: importe },
        ],
      });
      return { asientoGenerado: true };
    } catch (error) {
      const motivo = (error as Error).message;
      this.logger.error(`Recepción ${purchase.purchaseNumber} sin asiento: ${motivo}`);
      return { asientoGenerado: false, motivo: `No se pudo contabilizar la recepción: ${motivo}` };
    }
  }
}
