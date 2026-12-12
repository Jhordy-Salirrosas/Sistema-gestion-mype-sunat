import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type FunctionalContext,
} from '../support/functionalApp';

/**
 * CF-INV-07 — Kardex Valorizado y Reportes (CU-INV-07).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Preparación de datos:
 * - El producto se registra por la API (`POST /api/v1/inventory/stocks/products`,
 *   que además crea el almacén ALM-01).
 * - El stock valorizado se genera con `POST /api/v1/inventory/opening` (Op. 16,
 *   S/ 5.00 x 10) y con movimientos manuales valorizados (`POST
 *   /api/v1/inventory/movements`).
 * - Los movimientos manuales envían `source_reference_id` (documento de origen),
 *   igual que los puentes de facturación. Además de ser el flujo real de esos
 *   puentes, evita el asiento contable automático, que en la base de pruebas
 *   fallaría porque el catálogo PCGE sembrado está incompleto (mismo hallazgo
 *   documentado en CF-INV-04).
 * - La pestaña de Caja y Bancos no tiene endpoint de alta: sus filas
 *   (`treasury_movements`) se preparan con Prisma para la empresa de la prueba.
 */
describeWithDatabase('CF-INV-07 · Kardex Valorizado y Reportes', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const kardexBase = '/api/v1/inventory/kardex';
  const stocksBase = '/api/v1/inventory/stocks';
  const openingBase = '/api/v1/inventory/opening';
  const movementsBase = '/api/v1/inventory/movements';

  const sku = `INV07-${Date.now().toString().slice(-8)}`.toUpperCase();

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-inv-07');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    await request(ctx.app.getHttpServer() as App)
      .post(`${stocksBase}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-07',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
        cost_price: 5,
        sale_price: 9,
      })
      .expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-07-01 · devuelve el kardex valorizado con saldo inicial, totales y saldo corriente', async () => {
    // Saldo inicial: 10 unidades a S/ 5.00 (Op. 16, movimiento valorizado).
    const opening = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-02-10',
        warehouseCode: 'ALM-01',
        period: '2026-02',
        openingReason: 'APORTE_CAPITAL',
        documentTypeCode: '00',
        documentSerial: 'SI',
        documentNumber: 'INV07-APERTURA',
        items: [{ sku, quantity: 10, unitCost: 5 }],
      })
      .expect(201);
    expect(Number(opening.body.items[0].resultingStock)).toBe(10);
    expect(opening.body.batchTotalValue).toBe(50);

    // Compra nacional: 10 unidades a S/ 8.00 -> CPP = 6.50.
    const entry = await request(ctx.app.getHttpServer() as App)
      .post(movementsBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 10,
        unit_cost: 8,
        movement_date: '2026-02-12',
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '00000112',
        source_reference_id: 'INV07-F001-00000112',
        notes: 'Compra nacional valorizada',
      })
      .expect(201);
    expect(Number(entry.body.quantity)).toBe(10);
    expect(Number(entry.body.resultingStock)).toBe(20);
    expect(Number(entry.body.resultingAverageCost)).toBe(6.5);
    expect(Number(entry.body.resultingTotalValue)).toBe(130);

    // Venta: 5 unidades al CPP vigente -> salen por S/ 32.50.
    const exit = await request(ctx.app.getHttpServer() as App)
      .post(movementsBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 5,
        movement_date: '2026-02-15',
        document_type_code: '03',
        document_serial: 'B001',
        document_number: '00000015',
        source_reference_id: 'INV07-B001-00000015',
        notes: 'Salida por venta valorizada',
      })
      .expect(201);
    expect(Number(exit.body.resultingStock)).toBe(15);
    expect(Number(exit.body.resultingAverageCost)).toBe(6.5);
    expect(Number(exit.body.resultingTotalValue)).toBe(97.5);

    const kardex = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({
        sku,
        warehouse: 'ALM-01',
        start_date: '2026-02-01',
        end_date: '2026-02-28',
      })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(kardex.body.mode).toBe('WAREHOUSE');
    expect(kardex.body.truncated).toBe(false);
    expect(kardex.body.filters.sku).toBe(sku);
    expect(kardex.body.filters.warehouse).toBe('ALM-01');

    // Op. 16 se presenta como saldo inicial, no como entrada del período.
    expect(kardex.body.opening.stock).toBe(10);
    expect(kardex.body.opening.unitCost).toBe(5);
    expect(kardex.body.opening.totalValue).toBe(50);

    // Totales de movimientos del período (sin repetir la Op. 16).
    expect(kardex.body.totals.count).toBe(2);
    expect(kardex.body.totals.entries).toBe(80);
    expect(kardex.body.totals.exits).toBe(32.5);
    expect(kardex.body.totals.entriesQuantity).toBe(10);
    expect(kardex.body.totals.exitsQuantity).toBe(5);

    const movements = kardex.body.movements as Array<{
      id: string;
      sku: string;
      direction: string;
      operationTypeCode: string;
      quantity: number;
      unitCost: number;
      totalCost: number;
      resultingStock: number;
      balanceAfter: number;
      isInternalTransfer: boolean;
    }>;
    expect(movements).toHaveLength(2);
    expect(movements[0].direction).toBe('ENTRADA');
    expect(movements[0].operationTypeCode).toBe('02');
    expect(movements[0].quantity).toBe(10);
    expect(movements[0].unitCost).toBe(8);
    expect(movements[0].totalCost).toBe(80);
    expect(movements[0].resultingStock).toBe(20);
    expect(movements[0].balanceAfter).toBe(20);
    expect(movements[0].sku).toBe(sku);
    expect(movements[1].direction).toBe('SALIDA');
    expect(movements[1].operationTypeCode).toBe('01');
    expect(movements[1].unitCost).toBe(6.5);
    expect(movements[1].totalCost).toBe(32.5);
    expect(movements[1].resultingStock).toBe(15);
    expect(movements[1].balanceAfter).toBe(15);
    expect(movements.every((m) => m.isInternalTransfer === false)).toBe(true);

    // Saldo final del reporte y valuación por almacén.
    expect(kardex.body.final.stock).toBe(15);
    expect(kardex.body.final.unitCost).toBe(6.5);
    expect(kardex.body.final.totalValue).toBe(97.5);
    expect(kardex.body.warehouses).toEqual([
      { warehouseCode: 'ALM-01', stock: 15, value: 97.5 },
    ]);

    // Persistencia real del saldo tras los movimientos.
    const balance = await ctx.prisma.inventoryBalance.findFirst({
      where: { company_id: companyId, product: { sku } },
    });
    expect(Number(balance?.current_stock)).toBe(15);
    expect(Number(balance?.average_unit_cost)).toBe(6.5);
    expect(Number(balance?.total_inventory_value)).toBe(97.5);

    // Sin filtro de almacén el reporte es consolidado y conserva los totales.
    const consolidated = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({ sku, start_date: '2026-02-01', end_date: '2026-02-28' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(consolidated.body.mode).toBe('CONSOLIDATED');
    expect(consolidated.body.final.stock).toBe(15);
    expect(consolidated.body.final.totalValue).toBe(97.5);
  });

  it('CF-INV-07-02 · reporta Caja y Bancos con saldo corriente y filtra por sentido y fechas', async () => {
    // Empresa sin movimientos de tesorería: el reporte parte vacío.
    const empty = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(empty.body.totals).toEqual({
      totalIngresos: 0,
      totalEgresos: 0,
      netBalance: 0,
      count: 0,
    });
    expect(empty.body.items).toEqual([]);

    // No existe endpoint de alta de tesorería: se preparan las filas por empresa.
    await ctx.prisma.treasuryMovement.createMany({
      data: [
        {
          company_id: companyId,
          movement_date: new Date('2026-02-05T10:00:00.000Z'),
          direction: 'INGRESO',
          document_reference: 'F001-00000100',
          counterpart_name: 'CLIENTE UNO S.A.C.',
          concept: 'Cobro de factura electrónica',
          amount: 100.5,
          currency_code: 'PEN',
          source_module: 'INVOICES',
          payment_method: 'TRANSFERENCIA',
          bank_name: 'BCP',
        },
        {
          company_id: companyId,
          movement_date: new Date('2026-02-06T10:00:00.000Z'),
          direction: 'EGRESO',
          document_reference: 'F001-00000200',
          counterpart_name: 'PROVEEDOR UNO S.A.C.',
          concept: 'Pago a proveedor nacional',
          amount: 40.25,
          currency_code: 'PEN',
          source_module: 'PURCHASES',
          payment_method: 'TRANSFERENCIA',
          bank_name: 'BCP',
        },
        {
          company_id: companyId,
          movement_date: new Date('2026-03-01T10:00:00.000Z'),
          direction: 'INGRESO',
          document_reference: 'B001-00000010',
          counterpart_name: 'CLIENTE DOS',
          concept: 'Cobro de boleta',
          amount: 10,
          currency_code: 'PEN',
          source_module: 'INVOICES',
          payment_method: 'EFECTIVO',
          bank_name: 'CAJA',
        },
      ],
    });

    const cash = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(cash.body.totals).toEqual({
      totalIngresos: 110.5,
      totalEgresos: 40.25,
      netBalance: 70.25,
      count: 3,
    });
    const items = cash.body.items as Array<{
      direction: string;
      amount: number;
      currencyCode: string;
      runningBalance: number;
      sourceModule: string;
      documentReference: string;
    }>;
    expect(items.map((i) => i.direction)).toEqual(['INGRESO', 'EGRESO', 'INGRESO']);
    expect(items.map((i) => i.amount)).toEqual([100.5, 40.25, 10]);
    expect(items.map((i) => i.runningBalance)).toEqual([100.5, 60.25, 70.25]);
    expect(items[0].currencyCode).toBe('PEN');
    expect(items[0].sourceModule).toBe('INVOICES');
    expect(items[0].documentReference).toBe('F001-00000100');

    // Solo ingresos: el saldo corriente suma únicamente ese sentido.
    const incomes = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .query({ direction: 'INGRESO' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(incomes.body.totals.count).toBe(2);
    expect(incomes.body.totals.totalIngresos).toBe(110.5);
    expect(incomes.body.totals.totalEgresos).toBe(0);
    expect(incomes.body.totals.netBalance).toBe(110.5);

    const expenses = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .query({ direction: 'EGRESO' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(expenses.body.totals.count).toBe(1);
    expect(expenses.body.totals.netBalance).toBe(-40.25);

    // Rango de fechas: febrero deja fuera el ingreso de marzo.
    const february = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .query({ start_date: '2026-02-01', end_date: '2026-02-28' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(february.body.totals.count).toBe(2);
    expect(february.body.totals.netBalance).toBe(60.25);

    // Sentido inválido y rango invertido son rechazados.
    const invalidDirection = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .query({ direction: 'ingreso' })
      .set('Authorization', `Bearer ${token}`);
    expect(invalidDirection.status).toBe(400);
    expect(JSON.stringify(invalidDirection.body)).toMatch(/INGRESO o EGRESO/);

    const invalidRange = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/cash`)
      .query({ start_date: '2026-03-01', end_date: '2026-02-01' })
      .set('Authorization', `Bearer ${token}`);
    expect(invalidRange.status).toBe(400);
    expect(JSON.stringify(invalidRange.body)).toMatch(/no puede ser mayor/i);
  });

  it('CF-INV-07-03 · consolida el inventario y expone el kardex por SKU en PROMEDIO y FIFO', async () => {
    const consolidated = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/consolidated`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(consolidated.body.totalProducts).toBe(1);
    expect(consolidated.body.totalStockGlobal).toBe(15);
    expect(consolidated.body.totalValueGlobal).toBe(97.5);

    const product = (
      consolidated.body.products as Array<{
        sku: string;
        totalStock: number;
        averageUnitCost: number;
        totalValue: number;
        warehouses: Array<{
          warehouseCode: string;
          stock: number;
          averageCost: number;
          totalValue: number;
        }>;
      }>
    ).find((p) => p.sku === sku);
    expect(product).toBeTruthy();
    expect(product?.totalStock).toBe(15);
    expect(product?.averageUnitCost).toBe(6.5);
    expect(product?.totalValue).toBe(97.5);
    expect(product?.warehouses).toEqual([
      {
        warehouseCode: 'ALM-01',
        warehouseName: 'Almacén Principal',
        stock: 15,
        averageCost: 6.5,
        totalValue: 97.5,
      },
    ]);

    // Kardex por producto con el método de la empresa (PROMEDIO).
    const ledger = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ metodo: 'PROMEDIO', warehouse_code: 'ALM-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(ledger.body.costMethod).toBe('PROMEDIO');
    expect(ledger.body.product.sku).toBe(sku);
    expect(ledger.body.summary.totalStock).toBe(15);
    expect(ledger.body.summary.averageCost).toBe(6.5);
    expect(ledger.body.summary.totalValuation).toBe(97.5);
    expect(ledger.body.summary.warehouseBalances).toEqual([
      {
        warehouseCode: 'ALM-01',
        warehouseDescription: 'Almacén Principal',
        stock: 15,
        averageCost: 6.5,
        totalValue: 97.5,
      },
    ]);

    const movimientos = ledger.body.movements as Array<{
      direction: string;
      operationTypeCode: string;
      quantity: number;
      unitCost: number;
      resultingStock: number;
      resultingAverageCost: number;
      resultingTotalValue: number;
    }>;
    expect(movimientos).toHaveLength(3);
    expect(movimientos.map((m) => m.operationTypeCode)).toEqual(['16', '02', '01']);
    expect(movimientos[0].direction).toBe('ENTRADA');
    expect(movimientos[0].unitCost).toBe(5);
    expect(movimientos[0].resultingStock).toBe(10);
    expect(movimientos[1].unitCost).toBe(8);
    expect(movimientos[1].resultingAverageCost).toBe(6.5);
    expect(movimientos[2].direction).toBe('SALIDA');
    expect(movimientos[2].unitCost).toBe(6.5);
    expect(movimientos[2].resultingStock).toBe(15);
    expect(movimientos[2].resultingTotalValue).toBe(97.5);

    // Mismo kardex valuado por PEPS: quedan 5 a S/ 5.00 y 10 a S/ 8.00.
    const fifo = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ metodo: 'FIFO', warehouse_code: 'ALM-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(fifo.body.costMethod).toBe('FIFO');
    expect(fifo.body.summary.totalStock).toBe(15);
    expect(fifo.body.summary.averageCost).toBe(7);
    expect(fifo.body.summary.totalValuation).toBe(105);
    const fifoMovements = fifo.body.movements as Array<{
      operationTypeCode: string;
      unitCost: number;
      totalCost: number;
      resultingStock: number;
      resultingTotalValue: number;
    }>;
    expect(fifoMovements).toHaveLength(3);
    expect(fifoMovements[2].unitCost).toBe(5);
    expect(fifoMovements[2].totalCost).toBe(25);
    expect(fifoMovements[2].resultingStock).toBe(15);
    expect(fifoMovements[2].resultingTotalValue).toBe(105);

    // Filtros inexistentes devuelven vacío; fechas inválidas son rechazadas.
    const missingSku = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({ sku: 'SKU-QUE-NO-EXISTE-INV07' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(missingSku.body.movements).toEqual([]);
    expect(missingSku.body.final.stock).toBe(0);
    expect(missingSku.body.filters.sku).toBe('SKU-QUE-NO-EXISTE-INV07');

    const missingWarehouse = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({ warehouse: 'ALM-99' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(missingWarehouse.body.movements).toEqual([]);
    expect(missingWarehouse.body.mode).toBe('WAREHOUSE');

    const invalidRange = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({ start_date: '2026-03-01', end_date: '2026-02-01' })
      .set('Authorization', `Bearer ${token}`);
    expect(invalidRange.status).toBe(400);
    expect(JSON.stringify(invalidRange.body)).toMatch(/no puede ser mayor/i);

    const invalidDate = await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .query({ start_date: 'no-es-fecha' })
      .set('Authorization', `Bearer ${token}`);
    expect(invalidDate.status).toBe(400);

    // Kardex por SKU: producto inexistente y método no soportado.
    const ledgerMissing = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/NO-EXISTE-INV07`)
      .set('Authorization', `Bearer ${token}`);
    expect(ledgerMissing.status).toBe(404);

    const invalidMethod = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ metodo: 'UEPS' })
      .set('Authorization', `Bearer ${token}`);
    expect(invalidMethod.status).toBe(400);
    expect(JSON.stringify(invalidMethod.body)).toMatch(/PROMEDIO o FIFO/);

    const ledgerInvalidRange = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ start_date: '2026-03-01', end_date: '2026-02-01' })
      .set('Authorization', `Bearer ${token}`);
    expect(ledgerInvalidRange.status).toBe(400);

    // Sin token no hay acceso a los reportes.
    await request(ctx.app.getHttpServer() as App)
      .get(kardexBase)
      .expect(401);
  });
});
