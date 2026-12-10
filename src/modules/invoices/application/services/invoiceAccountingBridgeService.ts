import { invoicePaymentAccount } from './invoicePaymentAccount';
import { BRIDGE_OMITTED, BRIDGE_RESOLVED } from './invoiceBridgeOmission';
import { devuelveUnidades, esNota02Historica } from './notePhysicalReturnPolicy';
/**
 * Puente facturación → Kardex + Contabilidad (TA-68, HU-12).
 *
 * Cuando una factura queda ACEPTADA por SUNAT hay que mover dos cosas fuera del
 * módulo de facturación: el stock (Kardex, tabla 12 del PLE) y el asiento
 * contable (registro de ventas, formato 14.1). Antes de este servicio nada del
 * módulo de facturación tocaba `InventoryMovement` ni `AccountingEntry`: el
 * documento existía y la contabilidad no se enteraba.
 *
 * Decisiones que importan:
 *
 *  1. **No reimplementa nada.** Inyecta `RegisterManualMovementUseCase` y
 *     `GenerateAccountingEntryUseCase`, que ya aplican el promedio ponderado y
 *     la partida doble. Duplicar esa lógica crearía dos verdades sobre el stock.
 *  2. **Es idempotente por diseño.** El movimiento de inventario tiene
 *     `@@unique([company_id, source_reference_id, operation_type_code, product_id])`,
 *     así que el servicio consulta la referencia antes de insertar y se salta
 *     las líneas ya registradas. Reprocesar una factura no duplica el Kardex.
 *  3. **No tumba la factura.** La factura ya está aceptada por SUNAT: si el
 *     asiento falla, el documento fiscal es válido y el fallo es contable. Se
 *     devuelve el detalle del error en el resultado para que se reintente, en
 *     lugar de lanzar una excepción que haría creer que la emisión falló.
 */
import { Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../../../database/prismaService';
import { RegisterManualMovementUseCase } from '../../../inventory/application/use-cases/registerManualMovementUseCase';
import { GenerateAccountingEntryUseCase } from '../../../accounting/application/use-cases/generateAccountingEntryUseCase';
import { InventoryCostLayerService } from '../../../inventory/application/services/inventoryCostLayerService';
import { AccountingMappingService } from '../../../accounting/application/services/accountingMappingService';
import { CUENTAS_VENTA, balanceAsiento, lineasAsientoNotaCredito, lineasAsientoVenta, periodoDe, type CuentasVentaOverride } from './accountingBridge';
import { movimientosDeFactura, type LineaParaKardex } from './kardexBridge';

/** Módulo que se escribe en `source_module` del asiento. */
export const MODULO_ORIGEN = 'M1_INVOICES';
export const claveAsientoM1 = (invoiceId: string) => `m1:invoice:${invoiceId}`;

/** Resultado del puente; nunca lanza, siempre informa. */
export interface ResultadoPuente {
  motivoOmision?: string;
  /** Movimientos de Kardex registrados en esta pasada. */
  movimientosRegistrados: number;
  /** Líneas que ya tenían su movimiento (reproceso). */
  movimientosOmitidos: number;
  /** Identificador del asiento contable, si se pudo crear. */
  asientoId?: string;
  /** ¿El asiento ya existía y no se duplicó? */
  asientoOmitido: boolean;
  /** Asiento de costo de ventas, si se pudo determinar el costo. */
  asientoCostoId?: string;
  /** Sin escritura de asiento de costo en esta pasada. */
  asientoCostoOmitido?: boolean;
  /** Costo total contabilizado. */
  costoVenta?: number;
  /** Errores no bloqueantes, con la fase en la que ocurrieron. */
  errores: readonly string[];
  /** ¿Se completaron las dos partes? */
  completo: boolean;
}

/** Factura mínima que necesita el puente. */
export interface FacturaParaPuente {
  estado?: 'ACEPTADO' | 'OBSERVADO';
  pago?: { forma?: 'Contado' | 'Credito'; medio?: string; version?: number };
  inventarioAlCrear?: Record<string, boolean>;
  omisionesPendientes?: string[];
  politicaDevolucionFisica02?: number;
  id: string;
  companyId: string;
  tipoComprobante: string;
  serie: string;
  correlativo: number;
  fechaEmision: string;
  /** Número del comprobante tal como se emitió (serie-correlativo). */
  numeroCompleto?: string;
  moneda?: string;
  cliente?: { razonSocial?: string; numeroDocumento?: string };
  items: readonly LineaParaKardex[];
  /**
   * Importes ya liquidados. Los calcula quien llama con `UblGeneratorService`,
   * para que el asiento use exactamente las mismas cifras que el XML enviado a
   * SUNAT y no una segunda liquidación que podría diferir.
   */
  importes: {
    gravado: number;
    igv: number;
    exonerado: number;
    inafecto: number;
    icbper: number;
    detraccion: number;
    retencion: number;
    total: number;
    descuentoNoAfecto?: number;
  };
  /** Motivo para no generar asiento automático; el Kardex sigue su curso. */
  motivoBloqueoAsiento?: string | null;
  /** Código de almacén de origen del stock; por defecto usa el del sistema. */
  almacen?: string;
  /** Motivo Catálogo 09 SUNAT si es Nota de Crédito. */
  motivoNota?: string;
  /** Comprobante original que modifica una nota. */
  documentoAfectadoId?: string;
  documentoAfectadoNumero?: string;
}

@Injectable()
export class InvoiceAccountingBridgeService {
  private readonly logger = new Logger(InvoiceAccountingBridgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly registroMovimientos: RegisterManualMovementUseCase,
    private readonly generadorAsientos: GenerateAccountingEntryUseCase,
    @Optional() _capas?: InventoryCostLayerService,
    @Optional() private readonly accountingMappings?: AccountingMappingService,
  ) {}

  /** Traduce la matriz global de la empresa a las claves del puente de venta. */
  private async cuentasVenta(
    companyId: string,
  ): Promise<CuentasVentaOverride | null> {
    if (!this.accountingMappings) return null;
    const { accounts } = await this.accountingMappings.getAccountsForOperation(
      'VENTA',
      companyId,
    );
    const get = (role: string) => {
      const item = accounts[role];
      return item ? { codigo: item.code, nombre: item.name } : undefined;
    };
    const cuentas: CuentasVentaOverride = {
      porCobrar: get('CXC'),
      igv: get('IGV'),
      gravada: get('INGRESO'),
      exonerada: get('VENTA_EXONERADA'),
      inafecta: get('VENTA_INAFECTA'),
      icbper: get('ICBPER'),
      detraccion: get('DETRACCION'),
      porCobrarRetenido: get('RETENCION'),
      descuento: get('DESCUENTO'),
    };
    return cuentas;
  }

  /** Resuelve las cuentas del costo con la matriz global y las reglas heredadas. */
  private async costAccounts(companyId: string): Promise<{
    cuentaCosto?: string;
    cuentaInventario?: string;
  }> {
    const configured = this.accountingMappings
      ? (await this.accountingMappings.getAccountsForOperation('VENTA', companyId)).accounts
      : undefined;
    if (configured?.COSTO_VENTA?.code && configured?.INVENTARIO?.code) {
      return {
        cuentaCosto: configured.COSTO_VENTA.code,
        cuentaInventario: configured.INVENTARIO.code,
      };
    }
    const mappings = (await (this.prisma as any).accountingMapping?.findMany({
      where: { company_id: companyId, process_code: 'VENTA', is_active: true },
    })) ?? [];
    const roles = new Map<string, string>(mappings.map((m: any) => [m.role_code, m.account_code]));
    const reglas = (await (this.prisma as any).accountingRule?.findMany({
      where: { company_id: companyId, process_code: 'VENTA', is_active: true },
      orderBy: { line_order: 'asc' },
    })) ?? [];
    const porOrden = new Map<number, string>(reglas.map((r: any) => [Number(r.line_order), String(r.account_code)]));
    return {
      cuentaCosto: porOrden.get(10) ?? roles.get('COSTO_VENTA'),
      cuentaInventario: porOrden.get(11) ?? roles.get('INVENTARIO') ?? roles.get('INVENTARIO_SALIDA'),
    };
  }

  /**
   * Registra el Kardex y el asiento de una factura.
   *
   * @param factura comprobante con sus líneas e importes ya liquidados.
   */
  public async registrar(factura: FacturaParaPuente): Promise<ResultadoPuente> {
    if (esNota02Historica(factura.tipoComprobante, factura.motivoNota, factura.politicaDevolucionFisica02)) {
      return { completo: true, movimientosRegistrados: 0, movimientosOmitidos: 0, asientoOmitido: true,
        asientoCostoOmitido: true, errores: [], motivoOmision: 'M1_LEGACY_02_NO_RETROACTIVITY' };
    }
    const errores: string[] = [];
    const numero =
      factura.numeroCompleto ??
      `${factura.serie}-${String(factura.correlativo).padStart(8, '0')}`;

    const { requiereCosto, ...kardex } = await this.registrarKardex(factura, numero, errores);
    const contabilidad = factura.motivoBloqueoAsiento
      ? (errores.push(factura.motivoBloqueoAsiento), { asientoOmitido: true })
      : await this.registrarAsiento(factura, numero, errores);

    // El asiento de contado ya carga tesorería: registrar el cobro comercial
    // sin crear un segundo asiento COBRO. Clave estable para recuperarse de
    // un fallo entre asiento y cobro, incluso si el asiento ya existía.
    if (!errores.length && factura.pago?.version === 1 && factura.pago.forma === 'Contado' && factura.pago.medio && ['01', '03'].includes(factura.tipoComprobante)) {
      try {
        const amount = Math.round((factura.importes.total - factura.importes.detraccion - factura.importes.retencion) * 100) / 100;
        if (amount > 0) await this.prisma.collection.upsert({
          where: { id: `m1-cash:${factura.id}` }, update: {},
          create: { id: `m1-cash:${factura.id}`, company_id: factura.companyId,
            invoice_id: factura.id, invoice_number: numero, collection_date: new Date(`${factura.fechaEmision}T12:00:00-05:00`),
            customer_name: factura.cliente?.razonSocial ?? '', customer_doc: factura.cliente?.numeroDocumento,
            description: `Cobro de contado ${numero}`, amount, payment_method: factura.pago.medio, status: 'REGISTRADO' },
        });
      } catch { errores.push('Contabilidad: cobro de contado pendiente de registrar; reprocese el puente.'); }
    }
    const costo = factura.motivoBloqueoAsiento || errores.some(e => e.startsWith('Kardex'))
      ? {}
      : !requiereCosto ? { costoVenta: 0, asientoCostoOmitido: true }
      : factura.tipoComprobante === '07'
        ? await this.revertirCostoNota(factura, numero, errores)
        : !['01', '03'].includes(factura.tipoComprobante)
          ? {}
          : await this.registrarCostoVenta(factura, numero, errores);

    const completo = errores.length === 0;

    if (!completo) {
      // Se registra en el log del worker para que el reintento tenga contexto.
      this.logger.warn(
        `Puente contable incompleto para ${numero}: ${errores.join(' | ')}`,
      );
    }

    return {
      ...kardex,
      ...contabilidad,
      ...costo,
      errores,
      completo,
    };
  }

  /** Escribe los movimientos de salida de almacén que falten. */
  private async registrarKardex(
    factura: FacturaParaPuente,
    numero: string,
    errores: string[],
  ): Promise<{ movimientosRegistrados: number; movimientosOmitidos: number; requiereCosto: boolean }> {
    let pendientes = movimientosDeFactura(factura.items, {
      tipoComprobante: factura.tipoComprobante,
      serie: factura.serie,
      correlativo: factura.correlativo,
      fechaEmision: factura.fechaEmision,
      almacen: factura.almacen,
      motivoNota: factura.motivoNota,
    });

    let servicios = 0;
    const fisicos: typeof pendientes[number][] = [];
    for (const movimiento of pendientes) {
      const producto = await this.prisma.inventoryProduct.findFirst({ where: { company_id: factura.companyId, sku: movimiento.sku }, select: { is_inventory: true } });
      if (producto?.is_inventory === false && factura.tipoComprobante !== '07') {
        if (factura.inventarioAlCrear?.[movimiento.sku] === false) { servicios++; continue; }
        const delivered = await this.existeMovimiento(factura.companyId, numero, movimiento.sku, movimiento.quantity, movimiento.operation_type_code);
        if (delivered === true || delivered === 'INCONSISTENTE') { fisicos.push(movimiento); continue; }
        const cause = factura.inventarioAlCrear?.[movimiento.sku] === true ? 'PRODUCT_CHANGED_TO_SERVICE' : 'INVENTORY_CLASSIFICATION_UNKNOWN';
        const fragment = JSON.stringify({sku:movimiento.sku}).slice(1,-1);
        if (!await this.prisma.transactionHistory.findFirst({ where: { invoice_id: factura.id, company_id: factura.companyId, codigo_error: BRIDGE_OMITTED, mensaje_error: { contains: fragment } } })) {
          await this.prisma.$transaction(async tx => {
            await tx.transactionHistory.create({ data: { invoice_id: factura.id, company_id: factura.companyId,
              estado_anterior: factura.estado ?? 'ACEPTADO', estado_nuevo: factura.estado ?? 'ACEPTADO', codigo_error: BRIDGE_OMITTED,
              mensaje_error: JSON.stringify({ sku: movimiento.sku, causa: cause, etapa: 'PUENTE_KARDEX', mensaje: 'Descarga omitida: producto actualmente clasificado como servicio; revisión del puente requerida.' }) } });
            await tx.$executeRaw`UPDATE invoices SET payload_ubl = jsonb_set(COALESCE(payload_ubl, '{}'::jsonb), '{m1BridgePending}', 'true'::jsonb) WHERE id = ${factura.id} AND company_id = ${factura.companyId}`;
          });
        }
        errores.push(`Kardex ${movimiento.sku}: descarga omitida por clasificación como servicio (${cause}); puente pendiente.`);
        servicios++; continue;
      }
      fisicos.push(movimiento);
    }
    pendientes = fisicos;
    let requiereCosto = pendientes.length > 0;
    if (factura.tipoComprobante === '07' && pendientes.length) {
      if (!factura.documentoAfectadoId) {
        errores.push('Kardex: falta el comprobante original para acreditar el costo de devolución.');
        return { movimientosRegistrados: 0, movimientosOmitidos: servicios, requiereCosto };
      }
      const original = await this.prisma.invoice.findFirst({ where: { id: factura.documentoAfectadoId, company_id: factura.companyId },
        select: { serie: true, correlativo: true, payload_ubl: true } });
      if (!original) {
        errores.push('Kardex: el comprobante original no existe.');
        return { movimientosRegistrados: 0, movimientosOmitidos: servicios, requiereCosto };
      }
      const referencia = `${original.serie}-${String(original.correlativo).padStart(8, '0')}`;
      const originales = await this.prisma.inventoryMovement.findMany({ where: {
        company_id: factura.companyId, source_reference_id: referencia, operation_type_code: '01',
      }, select: { quantity: true, total_cost: true, warehouse: { select: { warehouse_code: true } }, product: { select: { sku: true } } } });
      const valorizados: typeof pendientes[number][] = [];
      for (const movimiento of pendientes) {
        const salida = originales.find(m => m.product.sku === movimiento.sku);
        if (!salida) {
          const producto = await this.prisma.inventoryProduct.findFirst({ where: { company_id: factura.companyId, sku: movimiento.sku }, select: { is_inventory: true } });
          if (producto?.is_inventory === false) { servicios++; continue; }
        }
        if (!salida || !(Number(salida.quantity) > 0) || salida.total_cost == null || !Number.isFinite(Number(salida.total_cost)) || movimiento.quantity > Number(salida.quantity)) {
          errores.push(`Kardex ${movimiento.sku}: falta costo histórico o la devolución supera la salida original.`);
          continue;
        }
        valorizados.push({ ...movimiento, warehouse_code: salida.warehouse?.warehouse_code ?? (original.payload_ubl as unknown as { almacen?: string })?.almacen ?? factura.almacen,
          unit_cost: Number(salida.total_cost) / Number(salida.quantity) });
      }
      pendientes = valorizados;
      requiereCosto = pendientes.length > 0;
    }

    let registrados = 0;
    let omitidos = servicios;

    for (const movimiento of pendientes) {
      const sku = movimiento.sku;

      // Idempotencia: el modelo tiene un índice único por (company, referencia,
      // operación, producto). Se comprueba antes para no depender de capturar un
      // error de constraint.
      const yaRegistrado = await this.existeMovimiento(
        factura.companyId,
        numero,
        sku,
        movimiento.quantity,
        movimiento.operation_type_code,
      );

      if (yaRegistrado === 'INCONSISTENTE') {
        errores.push(`Kardex ${sku}: la cantidad del movimiento existente no coincide con el documento; requiere conciliación.`);
        continue;
      }
      if (yaRegistrado === null) {
        // El SKU no existe en el inventario de la empresa: la línea no se puede
        // mover y hay que decirlo. Silenciarlo dejaría el Kardex incompleto sin
        // que nadie lo sepa; tratarlo como error fatal tumbaría un asiento que
        // sí es correcto.
        errores.push(
          `Kardex ${sku}: el producto no existe en el inventario de la empresa, ` +
            'así que la línea no genera movimiento de almacén.',
        );
        continue;
      }

      if (yaRegistrado) {
        omitidos += 1;
        await this.resolverOmision(factura, sku);
        continue;
      }

      try {
        await this.registroMovimientos.execute(movimiento, factura.companyId);
        registrados += 1;
        await this.resolverOmision(factura, sku);
      } catch (error) {
        // Un SKU que no existe en el inventario no invalida la factura: es un
        // producto que no se controla por almacén. Se informa y se sigue.
        errores.push(
          `Kardex ${sku}: ${(error as Error).message}`,
        );
      }
    }

    return { movimientosRegistrados: registrados, movimientosOmitidos: omitidos, requiereCosto };
  }

  private async resolverOmision(factura: FacturaParaPuente, sku: string) {
    if (!factura.omisionesPendientes?.includes(sku)) return;
    const remaining = factura.omisionesPendientes.filter(s => s !== sku);
    await this.prisma.$transaction(async tx => {
      await tx.transactionHistory.create({ data: { invoice_id: factura.id, company_id: factura.companyId,
        estado_anterior: factura.estado ?? 'ACEPTADO', estado_nuevo: factura.estado ?? 'ACEPTADO', codigo_error: BRIDGE_RESOLVED,
        mensaje_error: JSON.stringify({ sku, etapa: 'PUENTE_KARDEX', mensaje: 'Descarga verificada o completada al reprocesar el puente.' }) } });
      await tx.$executeRaw`UPDATE invoices SET payload_ubl = jsonb_set(COALESCE(payload_ubl, '{}'::jsonb), '{m1BridgePending}', to_jsonb(${remaining.length > 0}::boolean)) WHERE id = ${factura.id} AND company_id = ${factura.companyId}`;
    });
    factura.omisionesPendientes = remaining;
  }

  /** Crea el asiento contable si esa factura no tiene uno ya. */
  private async registrarAsiento(
    factura: FacturaParaPuente,
    numero: string,
    errores: string[],
  ): Promise<{ asientoId?: string; asientoOmitido: boolean }> {
    const existente = await this.prisma.accountingEntry.findFirst({
      where: {
        company_id: factura.companyId,
        OR: [
          { idempotency_key: claveAsientoM1(factura.id) },
          { source_module: MODULO_ORIGEN, source_reference_id: numero },
          { source_module: MODULO_ORIGEN, source_reference_id: factura.id },
          { source_module: 'INVOICES', source_reference_id: factura.id },
        ],
      },
      select: { id: true },
    });

    if (existente) {
      return { asientoId: existente.id, asientoOmitido: true };
    }

    const i = factura.importes;
    const descuento = Math.round(
      (i.gravado + i.igv + i.exonerado + i.inafecto + i.icbper - i.total) * 100,
    ) / 100;
    const cuentasConfiguradas = await this.cuentasVenta(factura.companyId);
    const mappings = (await (this.prisma as any).accountingMapping?.findMany({
      where: { company_id: factura.companyId, process_code: 'VENTA', is_active: true },
    })) ?? [];
    const roles = new Map<string, string>(mappings.map((m: any) => [m.role_code, m.account_code]));
    const reglas = (await (this.prisma as any).accountingRule?.findMany({
      where: { company_id: factura.companyId, process_code: 'VENTA', is_active: true },
      orderBy: { line_order: 'asc' },
    })) ?? [];
    if (reglas.length === 0 && !cuentasConfiguradas) {
      errores.push('Contabilidad: no hay reglas de contabilización para VENTA. Configúrelas antes de emitir.');
      return { asientoOmitido: false };
    }
    const porOrden = new Map<number, string>(reglas.map((r: any) => [Number(r.line_order), String(r.account_code)]));
    const cuentaRegla = (orden: number, rol: string, nombre: string) => {
      const codigo = porOrden.get(orden) ?? roles.get(rol);
      return codigo ? { codigo, nombre } : undefined;
    };
    const cuentas = {
      ...(cuentaRegla(1, 'CXC', 'Cuentas por cobrar') ? { porCobrar: cuentaRegla(1, 'CXC', 'Cuentas por cobrar')! } : {}),
      ...(cuentaRegla(2, 'IGV', 'IGV - Cuenta propia') ? { igv: cuentaRegla(2, 'IGV', 'IGV - Cuenta propia')! } : {}),
      ...(cuentaRegla(3, 'VENTA_GRAVADA', 'Ventas gravadas') ? { gravada: cuentaRegla(3, 'VENTA_GRAVADA', 'Ventas gravadas')! } : {}),
      ...(cuentaRegla(4, 'VENTA_EXONERADA', 'Ventas exoneradas') ? { exonerada: cuentaRegla(4, 'VENTA_EXONERADA', 'Ventas exoneradas')! } : {}),
      ...(cuentaRegla(5, 'VENTA_INAFECTA', 'Ventas inafectas') ? { inafecta: cuentaRegla(5, 'VENTA_INAFECTA', 'Ventas inafectas')! } : {}),
      ...(cuentaRegla(6, 'ICBPER', 'ICBPER por pagar') ? { icbper: cuentaRegla(6, 'ICBPER', 'ICBPER por pagar')! } : {}),
      ...(cuentaRegla(7, 'DETRACCION', 'Cuentas por cobrar - detracciones') ? { detraccion: cuentaRegla(7, 'DETRACCION', 'Cuentas por cobrar - detracciones')! } : {}),
      ...(cuentaRegla(8, 'RETENCION', 'IGV - Retenciones') ? { porCobrarRetenido: cuentaRegla(8, 'RETENCION', 'IGV - Retenciones')! } : {}),
      ...(cuentaRegla(9, 'DESCUENTO', 'Descuentos concedidos') ? { descuento: cuentaRegla(9, 'DESCUENTO', 'Descuentos concedidos')! } : {}),
    };
    if (cuentasConfiguradas) {
      for (const [role, value] of Object.entries(cuentasConfiguradas)) {
        if (value) (cuentas as Record<string, { codigo: string; nombre: string }>)[role] = value;
      }
    }
    // Solo nuevas ventas con snapshot; nunca reclasifica asientos históricos.
    if (['01', '03'].includes(factura.tipoComprobante) && factura.pago?.version === 1 && factura.pago.forma === 'Contado') {
      try {
        const [cobroRules, cobroMappings] = await Promise.all([
          this.prisma.accountingRule.findMany({ where: { company_id: factura.companyId, process_code: 'COBRO', is_active: true } }),
          this.prisma.accountingMapping.findMany({ where: { company_id: factura.companyId, process_code: 'COBRO', is_active: true } }),
        ]);
        const cash = invoicePaymentAccount(factura.pago.forma, factura.pago.medio, cobroRules, cobroMappings);
        if (cash) cuentas.porCobrar = cash;
      } catch (error) {
        errores.push(`Contabilidad: ${error instanceof Error ? error.message : 'No se pudo resolver el medio de pago'}`);
        return { asientoOmitido: false };
      }
    }
    const requeridas: [keyof typeof CUENTAS_VENTA, number][] = [
      ['porCobrar', i.total - i.detraccion - i.retencion], ['descuento', i.descuentoNoAfecto ?? descuento],
      ['detraccion', i.detraccion], ['porCobrarRetenido', i.retencion], ['gravada', i.gravado],
      ['exonerada', i.exonerado], ['inafecta', i.inafecto], ['igv', i.igv], ['icbper', i.icbper],
    ];
    const faltantes = requeridas.filter(([rol, monto]) => monto > 0 && !cuentas[rol]).map(([rol]) => rol);
    if (faltantes.length) {
      errores.push(`Contabilidad: mapeo VENTA incompleto (${faltantes.join(', ')}); asiento pendiente, sin cuentas de respaldo.`);
      return { asientoOmitido: false };
    }
    const datos = { ...i, descuento: descuento > 0 ? descuento : 0, cuentas };
    const lineas = factura.tipoComprobante === '07'
      ? lineasAsientoNotaCredito(datos)
      : lineasAsientoVenta(datos);
    const balance = balanceAsiento(lineas);

    if (!balance.cuadra) {
      // Se avisa con las cifras en lugar de dejar que la partida doble falle
      // con "no cuadra" sin decir cuánto falta ni de qué lado.
      errores.push(
        `Contabilidad: el asiento no cuadra (debe ${balance.debe.toFixed(2)} ` +
          `contra haber ${balance.haber.toFixed(2)}).`,
      );
      return { asientoOmitido: false };
    }

    try {
      const observacionPago = this.observacionPagoDe(factura);
      const asiento = await this.generadorAsientos.execute({
        companyId: factura.companyId,
        period: periodoDe(factura.fechaEmision),
        entryDate: new Date(`${factura.fechaEmision}T00:00:00Z`).toISOString(),
        glosa: this.glosaDe(factura, numero),
        ...(observacionPago ? { observation: observacionPago } : {}),
        sourceModule: MODULO_ORIGEN,
        journalCode: 'VEN',
        sourceReferenceId: factura.id,
        idempotencyKey: claveAsientoM1(factura.id),
        lines: lineas.map((l) => ({ ...l })),
      });

      return { asientoId: asiento.id, asientoOmitido: false };
    } catch (error) {
      errores.push(`Contabilidad: ${(error as Error).message}`);
      return { asientoOmitido: false };
    }
  }

  /** Revierte el costo original de las líneas devueltas por una nota de crédito. */
  private async revertirCostoNota(
    factura: FacturaParaPuente,
    numero: string,
    errores: string[],
  ): Promise<{ asientoCostoId?: string; costoVenta?: number; asientoCostoOmitido?: boolean }> {
    if (!devuelveUnidades(factura.motivoNota)) return { costoVenta: 0 };
    const referencia = `${factura.id}:COSTO-REV`;
    const existente = await this.prisma.accountingEntry.findFirst({
      where: { company_id: factura.companyId, source_module: MODULO_ORIGEN, source_reference_id: referencia },
      select: { id: true },
    });
    if (existente) return { asientoCostoId: existente.id, asientoCostoOmitido: true };

    const originalId = factura.documentoAfectadoId;
    if (!originalId) {
      errores.push('Costo de nota: falta el comprobante original que se devuelve.');
      return {};
    }
    const original = await this.prisma.invoice.findUnique({
      where: { id: originalId },
      select: { serie: true, correlativo: true },
    });
    if (!original) {
      errores.push('Costo de nota: el comprobante original no existe.');
      return {};
    }
    if (errores.some(e => e.startsWith('Kardex'))) return {};
    const movimientos = await this.prisma.inventoryMovement.findMany({
      where: { company_id: factura.companyId, source_reference_id: numero, operation_type_code: '05' },
      select: { total_cost: true },
    });
    if (!movimientos.length) {
      errores.push('Costo de nota: falta el movimiento de devolución valorizado.');
      return {};
    }
    const costo = Math.round(movimientos.reduce((sum, m) => sum + Number(m.total_cost), 0) * 100) / 100;
    if (!Number.isFinite(costo)) { errores.push('Costo de nota: falta costo acreditado.'); return {}; }
    if (costo <= 0) return { costoVenta: 0, asientoCostoOmitido: true };
    const { cuentaCosto, cuentaInventario } = await this.costAccounts(factura.companyId);
    if (!cuentaCosto || !cuentaInventario) { errores.push('Contabilidad: mapeo VENTA incompleto (COSTO_VENTA/INVENTARIO); reverso pendiente.'); return {}; }
    try {
      const asiento = await this.generadorAsientos.execute({
        companyId: factura.companyId,
        period: periodoDe(factura.fechaEmision),
        entryDate: new Date(`${factura.fechaEmision}T00:00:00Z`).toISOString(),
        glosa: `Reverso costo de ventas según ${numero}`,
        sourceModule: MODULO_ORIGEN,
        journalCode: 'VEN',
        sourceReferenceId: referencia,
        idempotencyKey: `m1:invoice-cost-rev:${factura.id}`,
        lines: [
          { lineOrder: 1, accountCode: cuentaInventario, accountName: 'Mercaderías', debitAmount: costo, creditAmount: 0 },
          { lineOrder: 2, accountCode: cuentaCosto, accountName: 'Costo de ventas', debitAmount: 0, creditAmount: costo },
        ],
      });
      return { asientoCostoId: asiento.id, costoVenta: -costo, asientoCostoOmitido: false };
    } catch (error) {
      errores.push(`Reverso costo: ${(error as Error).message}`);
      return {};
    }
  }

  /** Costo FIFO de las líneas vendidas, o null si no hay capas suficientes. */
  /** Contabiliza el costo de las salidas de almacén de la factura. */
  private async registrarCostoVenta(
    factura: FacturaParaPuente,
    numero: string,
    errores: string[],
  ): Promise<{ asientoCostoId?: string; costoVenta?: number; asientoCostoOmitido?: boolean }> {
    const referencia = `${factura.id}:COSTO`;
    const existente = await this.prisma.accountingEntry.findFirst({
      where: { company_id: factura.companyId, source_module: MODULO_ORIGEN, source_reference_id: referencia },
      select: { id: true },
    });
    if (existente) return { asientoCostoId: existente.id, asientoCostoOmitido: true };

    const movimientos = await this.prisma.inventoryMovement.findMany({
      where: { company_id: factura.companyId, source_reference_id: numero, operation_type_code: '01' },
      select: { total_cost: true },
    });
    // El movimiento ya valorizó y consumió el inventario; nunca volver a leer capas.
    const costo = Math.round(movimientos.reduce((sum, m) => sum + Number(m.total_cost), 0) * 100) / 100;
    if (!Number.isFinite(costo)) {
      errores.push('Costo de ventas: movimiento sin costo real acreditado.');
      return {};
    }
    if (costo <= 0) return { costoVenta: 0, asientoCostoOmitido: true };

    const { cuentaCosto, cuentaInventario } = await this.costAccounts(factura.companyId);
    if (!cuentaCosto || !cuentaInventario) { errores.push('Contabilidad: mapeo VENTA incompleto (COSTO_VENTA/INVENTARIO); costo pendiente.'); return {}; }
    try {
      const asiento = await this.generadorAsientos.execute({
        companyId: factura.companyId,
        period: periodoDe(factura.fechaEmision),
        entryDate: new Date(`${factura.fechaEmision}T00:00:00Z`).toISOString(),
        glosa: `Costo de ventas según ${numero}`,
        sourceModule: MODULO_ORIGEN,
        journalCode: 'VEN',
        sourceReferenceId: referencia,
        idempotencyKey: `m1:invoice-cost:${factura.id}`,
        lines: [
          { lineOrder: 1, accountCode: cuentaCosto, accountName: 'Costo de ventas', debitAmount: costo, creditAmount: 0 },
          { lineOrder: 2, accountCode: cuentaInventario, accountName: 'Mercaderías', debitAmount: 0, creditAmount: costo },
        ],
      });
      return { asientoCostoId: asiento.id, costoVenta: costo, asientoCostoOmitido: false };
    } catch (error) {
      errores.push(`Costo de ventas: ${(error as Error).message}`);
      return { costoVenta: costo };
    }
  }

  /**
   * ¿Ya existe el movimiento de venta de este producto para esta factura?
   *
   * Se busca por el número de documento completo, que es lo que el puente
   * escribe en `source_reference_id` a través del repositorio de inventario.
   *
   * Devuelve `null` cuando el SKU no está en el inventario de la empresa: eso no
   * es un duplicado ni un "no hay movimiento previo", es la señal de que la
   * línea no se puede mover a un almacén y hay que avisarlo.
   */
  private async existeMovimiento(
    companyId: string,
    numeroDocumento: string,
    sku: string,
    cantidad: number,
    operacion: string,
  ): Promise<boolean | null | 'INCONSISTENTE'> {
    const producto = await this.prisma.inventoryProduct.findFirst({
      where: { company_id: companyId, sku },
      select: { id: true },
    });

    // Si el producto no existe, el caso de uso fallará y el mensaje dirá qué
    // SKU falta; aquí solo se descarta el duplicado sobre un producto real.
    // Se devuelve `null` (no `false`) porque "no está en el inventario" no es
    // lo mismo que "no hay movimiento previo", y el llamador necesita
    // distinguirlo para avisarlo.
    if (!producto) return null;

    const movimiento = await this.prisma.inventoryMovement.findFirst({
      where: {
        company_id: companyId,
        source_reference_id: numeroDocumento,
        operation_type_code: operacion,
        product_id: producto.id,
      },
      select: { id: true, quantity: true },
    });

    if (movimiento?.quantity != null && Number(movimiento.quantity) !== cantidad) return 'INCONSISTENTE';
    return movimiento !== null;
  }

  /** Detalle comercial de forma/medio de pago para trazabilidad contable. */
  private observacionPagoDe(factura: FacturaParaPuente): string | undefined {
    const forma = factura.pago?.forma;
    if (!forma) return undefined;
    if (forma === 'Credito') return 'Forma de pago: Crédito';
    return factura.pago?.medio
      ? `Forma de pago: Contado · Medio: ${factura.pago.medio}`
      : 'Forma de pago: Contado';
  }

  /** Glosa del asiento: describe el documento sin superar el largo de columna. */
  private glosaDe(factura: FacturaParaPuente, numero: string): string {
    const cliente = factura.cliente?.razonSocial?.trim() || 'cliente';
    const glosa = `${factura.tipoComprobante === '07' ? 'Reverso de venta' : factura.tipoComprobante === '08' ? 'Cargo' : 'Venta'} según ${numero} a ${cliente}`;
    return glosa.length > 200 ? `${glosa.slice(0, 197)}...` : glosa;
  }
}

/** Las cuentas usadas se reexportan para documentar el asiento en los tests. */
export { CUENTAS_VENTA };
