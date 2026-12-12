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
 * CF-INV-03 — Saldo Inicial de Inventario, operación 16 (CU-INV-03).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-INV-03 · Saldo Inicial de Inventario (Op. 16)', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const stocksBase = '/api/v1/inventory/stocks';
  const openingBase = '/api/v1/inventory/opening';

  const createProduct = async (sku: string, description: string, extra: Record<string, unknown> = {}) =>
    request(ctx.app.getHttpServer() as App)
      .post(`${stocksBase}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sku, description, sunat_unit_code: 'NIU', cost_price: 1, sale_price: 2, ...extra })
      .expect(201);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inventory-opening');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    // No hay endpoint de alta de almacenes en el alcance de esta suite: se
    // prepara ALM-01 con Prisma dentro de la empresa de prueba (base real).
    await ctx.prisma.inventoryWarehouse
      .create({
        data: {
          company_id: companyId,
          warehouse_code: 'ALM-01',
          sunat_establishment_code: '0000',
          description: 'Almacén Principal Functional',
        },
      })
      .catch(() => null);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-03-01 · carga el saldo inicial de dos SKU y genera movimientos 16 y asiento de apertura', async () => {
    const skuA = `OPA-${Date.now().toString().slice(-7)}`;
    const skuB = `OPB-${Date.now().toString().slice(-7)}`;
    await createProduct(skuA, 'Producto apertura A');
    await createProduct(skuB, 'Producto apertura B');

    const opening = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-03-05',
        warehouseCode: 'ALM-01',
        period: '2026-03',
        openingReason: 'APORTE_CAPITAL',
        documentTypeCode: '00',
        documentSerial: 'SI',
        documentNumber: 'APERTURA-01',
        items: [
          { sku: skuA, quantity: 10, unitCost: 5 },
          { sku: skuB, quantity: 3, unitCost: 7.5 },
        ],
      })
      .expect(201);

    expect(opening.body.warehouseCode).toBe('ALM-01');
    expect(opening.body.openingDate).toBe('2026-03-05');
    expect(opening.body.period).toBe('2026-03');
    expect(opening.body.openingReason).toBe('APORTE_CAPITAL');
    expect(opening.body.document.documentTypeCode).toBe('00');
    // 10 x 5 + 3 x 7.5 = 72.5
    expect(opening.body.batchTotalValue).toBe(72.5);
    expect(opening.body.items).toHaveLength(2);
    expect(Number(opening.body.items[0].resultingStock)).toBe(10);
    expect(Number(opening.body.items[0].totalCost)).toBe(50);

    // Persistencia real: movimientos de operación 16 y saldos por almacén.
    const movements = await ctx.prisma.inventoryMovement.findMany({
      where: { company_id: companyId, operation_type_code: '16' },
      orderBy: { movement_date: 'asc' },
    });
    expect(movements).toHaveLength(2);
    expect(movements.every((m) => m.direction === 'ENTRADA')).toBe(true);
    expect(movements.every((m) => m.source_module === 'MIGRATION')).toBe(true);

    const balanceA = await ctx.prisma.inventoryBalance.findFirst({
      where: { company_id: companyId, product: { sku: skuA } },
    });
    expect(Number(balanceA?.current_stock)).toBe(10);
    expect(Number(balanceA?.average_unit_cost)).toBe(5);
    expect(Number(balanceA?.total_inventory_value)).toBe(50);

    // El asiento contable de apertura se genera y queda balanceado.
    expect(opening.body.accountingEntryId).toBeTruthy();
    const entry = await ctx.prisma.accountingEntry.findUnique({
      where: { id: opening.body.accountingEntryId },
      include: { lines: true },
    });
    expect(entry).not.toBeNull();
    expect(Number(entry?.total_debit)).toBe(72.5);
    expect(entry?.lines).toHaveLength(2);

    // Las existencias ya reflejan la valorización del saldo inicial.
    const stocks = await request(ctx.app.getHttpServer() as App)
      .get(stocksBase)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const balance = (
      stocks.body.balances as Array<{ sku: string; currentStock: number; totalInventoryValue: number }>
    ).find((b) => b.sku === skuA);
    expect(Number(balance?.currentStock)).toBe(10);
    expect(Number(balance?.totalInventoryValue)).toBe(50);
  });

  it('CF-INV-03-02 · rechaza SKU inexistente, servicio, cantidad cero, almacén inválido y saldo duplicado', async () => {
    const sku = `ERR-${Date.now().toString().slice(-7)}`;
    await createProduct(sku, 'Producto para validaciones');

    // SKU que no existe en el catálogo de la empresa.
    const missingProduct = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        warehouseCode: 'ALM-01',
        items: [{ sku: 'SKU-QUE-NO-EXISTE', quantity: 1, unitCost: 1 }],
      });
    expect(missingProduct.status).toBe(404);

    // Un servicio no mueve stock.
    const serviceSku = `SRV-${Date.now().toString().slice(-7)}`;
    await createProduct(serviceSku, 'Servicio de instalación', { is_service: true });
    const service = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-01',
        warehouseCode: 'ALM-01',
        items: [{ sku: serviceSku, quantity: 1, unitCost: 1 }],
      });
    expect(service.status).toBe(400);

    // Cantidad 0 rechazada por el DTO (debe ser estrictamente positiva).
    const zeroQuantity = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-01',
        warehouseCode: 'ALM-01',
        items: [{ sku, quantity: 0, unitCost: 1 }],
      });
    expect(zeroQuantity.status).toBe(400);

    // Almacén inexistente.
    const missingWarehouse = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-01',
        warehouseCode: 'ALM-99',
        items: [{ sku, quantity: 1, unitCost: 1 }],
      });
    expect(missingWarehouse.status).toBe(404);

    // SKU repetido en la misma carga.
    const repeatedSku = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-02',
        warehouseCode: 'ALM-01',
        items: [
          { sku, quantity: 1, unitCost: 1 },
          { sku, quantity: 2, unitCost: 1 },
        ],
      });
    expect(repeatedSku.status).toBe(400);

    // Lista vacía de ítems.
    const emptyItems = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({ warehouseCode: 'ALM-01', items: [] });
    expect(emptyItems.status).toBe(400);

    // Primera carga válida y su duplicado para el mismo día/almacén/SKU.
    await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-03',
        warehouseCode: 'ALM-01',
        period: '2026-04',
        documentNumber: 'APERTURA-ERR',
        items: [{ sku, quantity: 4, unitCost: 2 }],
      })
      .expect(201);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-04-03',
        warehouseCode: 'ALM-01',
        period: '2026-04',
        documentNumber: 'APERTURA-ERR',
        items: [{ sku, quantity: 4, unitCost: 2 }],
      });
    expect(duplicated.status).toBe(409);

    // Sin token no se puede registrar saldo inicial.
    await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .send({ warehouseCode: 'ALM-01', items: [{ sku, quantity: 1, unitCost: 1 }] })
      .expect(401);
  });

  it('CF-INV-03-03 · acumula una segunda apertura sobre el stock y recalcula el costo promedio', async () => {
    const sku = `ACU-${Date.now().toString().slice(-7)}`;
    await createProduct(sku, 'Producto acumulación');

    await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-05-10',
        warehouseCode: 'ALM-01',
        period: '2026-05',
        documentNumber: 'APERTURA-ACU-1',
        items: [{ sku, quantity: 10, unitCost: 5 }],
      })
      .expect(201);

    // Mismo período, día distinto: el saldo se acumula y el costo se pondera.
    const second = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-05-11',
        warehouseCode: 'ALM-01',
        period: '2026-05',
        documentNumber: 'APERTURA-ACU-2',
        items: [{ sku, quantity: 10, unitCost: 7 }],
      })
      .expect(201);

    expect(Number(second.body.items[0].resultingStock)).toBe(20);
    expect(Number(second.body.items[0].resultingAverageCost)).toBe(6);
    expect(Number(second.body.items[0].resultingTotalValue)).toBe(120);
    expect(second.body.batchTotalValue).toBe(70);

    const balance = await ctx.prisma.inventoryBalance.findFirst({
      where: { company_id: companyId, product: { sku } },
    });
    expect(Number(balance?.current_stock)).toBe(20);
    expect(Number(balance?.average_unit_cost)).toBe(6);
    expect(Number(balance?.total_inventory_value)).toBe(120);

    const kardex = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ metodo: 'PROMEDIO', warehouse_code: 'ALM-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Number(kardex.body.summary.totalStock)).toBe(20);
    expect(Number(kardex.body.summary.averageCost)).toBe(6);
    expect(Number(kardex.body.summary.totalValuation)).toBe(120);
    expect(kardex.body.movements).toHaveLength(2);
    expect(
      (kardex.body.movements as Array<{ operationTypeCode: string }>).every(
        (m) => m.operationTypeCode === '16',
      ),
    ).toBe(true);

    const costLayers = await ctx.prisma.inventoryCostLayer.findMany({
      where: { company_id: companyId, product: { sku } },
    });
    expect(costLayers).toHaveLength(2);
  });
});
