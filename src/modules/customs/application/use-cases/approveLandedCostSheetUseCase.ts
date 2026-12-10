import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  LANDED_COST_REPOSITORY_PORT,
  type ILandedCostRepositoryPort,
} from '../../domain/ports/landedCostRepositoryPort';
import {
  CUSTOMS_EVENT_PUBLISHER_PORT,
  type ICustomsEventPublisherPort,
} from '../../domain/ports/customsEventPublisherPort';
import {
  CUSTOMS_SHIPMENT_REPOSITORY_PORT,
  type ICustomsShipmentRepositoryPort,
} from '../../domain/ports/customsShipmentRepositoryPort';
import {
  GOODS_RECEIPT_REPOSITORY_PORT,
  type IGoodsReceiptRepositoryPort,
} from '../../domain/ports/goodsReceiptRepositoryPort';
import { ApproveLandedCostDto } from '../dto/approveLandedCostDto';
import { ImportCostApprovedEvent } from '../../domain/events/ImportCostApprovedEvent';
import { LandedCostStatus } from '../../domain/enums/landedCostStatus.enum';
import { ShipmentStatus } from '../../domain/enums/shipmentStatus.enum';
import { CalculateLandedCostUseCase } from './calculateLandedCostUseCase';

@Injectable()
export class ApproveLandedCostSheetUseCase {
  constructor(
    @Inject(LANDED_COST_REPOSITORY_PORT)
    private readonly landedCostRepository: ILandedCostRepositoryPort,
    @Inject(CUSTOMS_EVENT_PUBLISHER_PORT)
    private readonly eventPublisher: ICustomsEventPublisherPort,
    @Optional()
    private readonly calculateLandedCostUseCase?: CalculateLandedCostUseCase,
    @Optional()
    @Inject(CUSTOMS_SHIPMENT_REPOSITORY_PORT)
    private readonly shipmentRepository?: ICustomsShipmentRepositoryPort,
    @Optional()
    @Inject(GOODS_RECEIPT_REPOSITORY_PORT)
    private readonly goodsReceiptRepository?: IGoodsReceiptRepositoryPort,
  ) {}

  async execute(dto: ApproveLandedCostDto, companyId: string): Promise<any> {
    // 1. Obtener la hoja de costos del expediente
    let sheet = await this.landedCostRepository.findLandedCostSheetByShipmentId(
      dto.shipmentId,
      companyId,
    );

    if (!sheet && this.calculateLandedCostUseCase) {
      try {
        await this.calculateLandedCostUseCase.execute(
          { shipment_id: dto.shipmentId, approved_by_accountant: false },
          companyId,
        );
        sheet = await this.landedCostRepository.findLandedCostSheetByShipmentId(
          dto.shipmentId,
          companyId,
        );
      } catch {
        // En caso falle el auto-cálculo, se manejará en la validación inferior
      }
    }

    if (!sheet) {
      throw new NotFoundException(
        `Hoja de liquidación de costos no encontrada para el expediente '${dto.shipmentId}'.`,
      );
    }

    if (sheet.approved_by_accountant && sheet.status === LandedCostStatus.DEFINITIVO) {
      throw new BadRequestException(
        `La hoja de liquidación de costos del expediente '${dto.shipmentId}' ya se encuentra formalmente aprobada.`,
      );
    }

    // 2. Verificar Acta de Recepción en Rampa (obligatoria para ingresar stock real conforme y almacén)
    const declarations = sheet.shipment?.declarations || [];
    const primaryDeclId = dto.declarationId ?? declarations[0]?.id;
    let confirmedReceipt: any = null;
    if (this.goodsReceiptRepository && primaryDeclId) {
      const receipts = await this.goodsReceiptRepository.listByCompany(companyId, {
        declarationId: primaryDeclId,
      });
      if (!receipts || receipts.length === 0) {
        throw new BadRequestException(
          'Debes firmar primero el Acta de Recepción en Rampa (Paso 5.1) antes de aprobar el costeo e ingresar el stock al Kardex.',
        );
      }
      confirmedReceipt = receipts[0];
    }

    const receiptItems: any[] = confirmedReceipt?.items || [];
    const warehouseCode: string | undefined =
      confirmedReceipt?.warehouseCode || confirmedReceipt?.warehouse_code || undefined;

    // 3. Extraer ítems para valorización con su destino contable y cantidad conforme (descontando mermas)
    const costItems: any[] = [];

    for (const decl of declarations) {
      for (const item of decl.items || []) {
        const declaredQty = Number(item.quantity);
        const sku = item.product_code ?? item.hs_code;
        const matchedReceipt = receiptItems.find(
          (ri: any) =>
            (ri.productCode || ri.product_code) === sku ||
            (ri.commercialDescription || ri.commercial_description) === item.commercial_description,
        );
        const conformingQty = matchedReceipt
          ? Math.max(
              0,
              Number(matchedReceipt.receivedQuantity ?? matchedReceipt.received_quantity ?? declaredQty) -
                Number(matchedReceipt.damagedQuantity ?? matchedReceipt.damaged_quantity ?? 0),
            )
          : declaredQty;

        const unitCost = Number(item.final_landed_cost_unit_pen || item.landed_cost_unit_pen);
        const totalCost = Number((conformingQty * unitCost).toFixed(2));

        costItems.push({
          itemId: item.id,
          allocatedLocalCostPen: Number(item.allocated_local_cost_pen ?? 0),
          productCode: sku,
          commercialDescription: item.commercial_description,
          quantity: conformingQty,
          unitLandedCostPen: unitCost,
          totalLandedCostPen: totalCost,
          destinationType: item.destination_type ?? 'MERCADERIA',
        });
      }
    }

    // 4. Publicar y esperar confirmación real de Inventario/Kardex antes de sellar estado DEFINITIVO/COSTEADO
    const targetShipmentId = sheet.shipment_id || sheet.shipment?.id || dto.shipmentId;
    const positiveStockItems = costItems
      .filter((ci) => ci.quantity > 0 || ci.destinationType === 'ACTIVO_FIJO')
      .map(({ itemId: _id, allocatedLocalCostPen: _loc, ...rest }) => rest);

    await this.eventPublisher.publishCostApproved(
      new ImportCostApprovedEvent({
        companyId,
        landedCostSheetId: sheet.id ?? `sheet-${dto.shipmentId}`,
        version: sheet.version ?? 1,
        shipmentId: sheet.shipment?.shipment_number ?? sheet.shipment_id ?? dto.shipmentId,
        declarationId: primaryDeclId || null,
        duaNumber: declarations[0]?.dua_number ?? null,
        warehouseCode,
        approvedAt: new Date(),
        totalCifPen: Number(sheet.total_cif_pen),
        totalDutiesPen: Number(sheet.total_duties_pen),
        totalLocalExpensesPen: Number(sheet.total_local_expenses_pen),
        totalInventoryCostPen: Number(sheet.total_inventory_cost_pen),
        costItems: positiveStockItems,
      }),
    );

    // 5. Persistir actualización de aprobación definitiva solo tras ingreso exitoso en Kardex
    const updatedSheet = await this.landedCostRepository.saveLandedCostSheet({
      shipmentId: targetShipmentId,
      totalCifPen: Number(sheet.total_cif_pen),
      totalDutiesPen: Number(sheet.total_duties_pen),
      totalLocalExpensesPen: Number(sheet.total_local_expenses_pen),
      totalInventoryCostPen: Number(sheet.total_inventory_cost_pen),
      status: LandedCostStatus.DEFINITIVO,
      approvedByAccountant: true,
      itemsProration: (costItems || [])
        .filter((ci: any) => Boolean(ci.itemId))
        .map((ci: any) => ({
          itemId: ci.itemId,
          allocatedLocalCostPen: ci.allocatedLocalCostPen,
          finalLandedCostUnitPen: ci.unitLandedCostPen,
        })),
    });

    // 6. Marcar expediente como COSTEADO y sincronizar Etapa 13 (Costeo) en Apartado 2
    if (this.shipmentRepository) {
      await this.shipmentRepository.updateShipmentStatus(
        targetShipmentId,
        companyId,
        ShipmentStatus.COSTEADO,
      );

      await this.shipmentRepository.addEvent({
        shipmentId: targetShipmentId,
        eventType: 'COSTEO_APROBADO',
        eventTimestamp: new Date(),
        registeredBy: 'CONTABILIDAD_ALMACEN',
        referenceCode: declarations[0]?.dua_number || targetShipmentId,
        eventValue: `Landed Cost definitivo aprobado e ingresado a Kardex (${warehouseCode || 'ALM-01'}). Costo total: S/ ${Number(sheet.total_inventory_cost_pen).toFixed(2)}`,
      });

      if (this.shipmentRepository.syncLinkedOrderFromShipment) {
        const duaRef = declarations[0]?.dua_number || targetShipmentId;
        await this.shipmentRepository.syncLinkedOrderFromShipment(targetShipmentId, companyId, {
          stageIndex: 13,
          stageName: 'Costeo',
          documentType: 'HOJA_COSTEO',
          documentNumber: `HOJA-${duaRef}`,
          fileName: `LANDED_COST_${duaRef}.pdf`,
          registeredBy: 'CONTABILIDAD_ALMACEN',
        });
      }
    }

    return {
      message: `Hoja de liquidación aprobada e ingreso valorizado registrado en Kardex (${warehouseCode || 'ALM-01'}).`,
      sheet: updatedSheet,
      warehouseCode: warehouseCode || 'ALM-01',
      costItemsCount: costItems.length,
      commercialItemsCount: costItems.filter((ci) => ci.destinationType === 'MERCADERIA').length,
      fixedAssetItemsCount: costItems.filter((ci) => ci.destinationType === 'ACTIVO_FIJO').length,
    };
  }
}

