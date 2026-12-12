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
 * CF-INV-01 — Catálogo de Productos y Existencias (CU-INV-01).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-INV-01 · Catálogo de Productos y Existencias', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/inventory/stocks';

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inventory-stocks');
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

  it('CF-INV-01-01 · registra un producto nacional, lo lista y expone almacenes y existencias', async () => {
    const sku = `NAC-${Date.now().toString().slice(-7)}`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Cemento Portland Tipo I 42.5 kg',
        sunat_unit_code: 'kgm',
        cost_price: 12.5,
        sale_price: 20,
        min_stock_alert: 5,
        brand: 'Sol (UNACEM)',
        tags: ['alta-rotacion'],
      })
      .expect(201);

    expect(created.body.sku).toBe(sku.toUpperCase());
    expect(Number(created.body.cost_price)).toBe(12.5);
    // Hallazgo: la unidad se guarda en mayúsculas (KGM), no como se envió.
    expect(created.body.sunat_unit_code).toBe('KGM');

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const row = (listed.body as Array<{ sku: string; unitCode: string; costPrice: number }>).find(
      (p) => p.sku === sku.toUpperCase(),
    );
    expect(row).toBeDefined();
    expect(row?.unitCode).toBe('KGM');
    expect(Number(row?.costPrice)).toBe(12.5);

    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/products/${sku}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(detail.body.sku).toBe(sku.toUpperCase());
    expect(Array.isArray(detail.body.balances)).toBe(true);
    // El alta deja saldo inicial en 0 en el almacén principal.
    expect(detail.body.balances.length).toBeGreaterThanOrEqual(1);
    expect(Number(detail.body.balances[0].current_stock)).toBe(0);

    const warehouses = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/warehouses`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const codes = (warehouses.body as Array<{ warehouse_code: string }>).map(
      (w) => w.warehouse_code,
    );
    expect(codes).toContain('ALM-01');
  });

  it('CF-INV-01-02 · registra un producto importado con SPN de 10 dígitos, lo actualiza y valida reglas', async () => {
    const sku = `IMP-${Date.now().toString().slice(-7)}`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Porcelanato 60x60 pulido rectificado',
        origin_type: 'IMPORTADO',
        hs_code: '6907.21.00.00',
        cost_price: 30,
        sale_price: 45,
        wholesale_price: 40,
        weight_kg: 22.5,
        volume_m3: 0.02,
      })
      .expect(201);

    expect(created.body.origin_type).toBe('IMPORTADO');
    expect(created.body.hs_code).toBe('6907.21.00.00');
    expect(created.body.country_of_origin).toBe('CN');

    const updated = await request(ctx.app.getHttpServer() as App)
      .patch(`${base}/products/${sku}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sale_price: 25, min_price: 10, description: 'Porcelanato 60x60 rectificado' })
      .expect(200);

    expect(Number(updated.body.sale_price)).toBe(25);
    expect(Number(updated.body.min_price)).toBe(10);
    expect(updated.body.description).toBe('Porcelanato 60x60 rectificado');

    // Persistencia real: se consulta la tabla, no la respuesta en memoria.
    const inDatabase = await ctx.prisma.inventoryProduct.findFirst({
      where: { company_id: companyId, sku: sku.toUpperCase() },
    });
    expect(Number(inDatabase?.sale_price)).toBe(25);

    // SKU duplicado dentro de la misma empresa.
    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sku, description: 'Duplicado S.A.C.' });
    expect(duplicated.status).toBe(409);

    // Partida arancelaria (SPN) que no tiene 10 dígitos.
    const badSpn = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: `BAD-${Date.now().toString().slice(-7)}`,
        description: 'Producto importado con partida inválida',
        origin_type: 'IMPORTADO',
        hs_code: '12345',
      });
    expect(badSpn.status).toBe(400);

    // El precio mínimo no puede superar al precio de venta.
    const badPrice = await request(ctx.app.getHttpServer() as App)
      .patch(`${base}/products/${sku}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ sale_price: 10, min_price: 20 });
    expect(badPrice.status).toBe(400);

    // Producto inexistente.
    const missing = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/products/SKU-QUE-NO-EXISTE`)
      .set('Authorization', `Bearer ${token}`);
    expect(missing.status).toBe(404);
  });

  it('CF-INV-01-03 · refleja el saldo inicial en existencias y en el kardex, y rechaza consultas inválidas', async () => {
    const sku = `KAR-${Date.now().toString().slice(-7)}`;
    await request(ctx.app.getHttpServer() as App)
      .post(`${base}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Fierro corrugado 1/2 pulgada',
        sunat_unit_code: 'MTR',
        cost_price: 5,
        sale_price: 8,
      })
      .expect(201);

    // El saldo inicial se carga por la API real de apertura (op. 16).
    const opening = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/inventory/opening')
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-02-10',
        warehouseCode: 'ALM-01',
        period: '2026-02',
        openingReason: 'EJERCICIO_ANTERIOR',
        documentTypeCode: '00',
        documentSerial: 'SI',
        documentNumber: 'APERTURA-INV01',
        items: [{ sku, quantity: 10, unitCost: 5 }],
      })
      .expect(201);

    expect(opening.body.warehouseCode).toBe('ALM-01');
    expect(opening.body.period).toBe('2026-02');
    expect(opening.body.batchTotalValue).toBe(50);

    const stocks = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const balance = (
      stocks.body.balances as Array<{
        sku: string;
        currentStock: number;
        averageUnitCost: number;
        totalInventoryValue: number;
      }>
    ).find((b) => b.sku === sku.toUpperCase());
    expect(balance).toBeDefined();
    expect(Number(balance?.currentStock)).toBe(10);
    expect(Number(balance?.averageUnitCost)).toBe(5);
    expect(Number(balance?.totalInventoryValue)).toBe(50);
    expect(Number(stocks.body.totalValuationPen)).toBe(50);

    const kardex = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/kardex/${sku}`)
      .query({ metodo: 'PROMEDIO', warehouse_code: 'ALM-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(kardex.body.costMethod).toBe('PROMEDIO');
    expect(kardex.body.product.sku).toBe(sku.toUpperCase());
    expect(Number(kardex.body.summary.totalStock)).toBe(10);
    expect(Number(kardex.body.summary.averageCost)).toBe(5);
    expect(Number(kardex.body.summary.totalValuation)).toBe(50);
    expect(kardex.body.movements).toHaveLength(1);
    expect(kardex.body.movements[0].operationTypeCode).toBe('16');
    expect(kardex.body.movements[0].direction).toBe('ENTRADA');
    expect(Number(kardex.body.movements[0].quantity)).toBe(10);

    // Kardex de un SKU inexistente y método de costeo no soportado.
    await request(ctx.app.getHttpServer() as App)
      .get(`${base}/kardex/SKU-QUE-NO-EXISTE`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    await request(ctx.app.getHttpServer() as App)
      .get(`${base}/kardex/${sku}`)
      .query({ metodo: 'UEPS' })
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    // Sin token no se accede a existencias.
    await request(ctx.app.getHttpServer() as App).get(base).expect(401);
  });
});
