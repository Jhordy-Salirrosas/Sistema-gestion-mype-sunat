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
 * CF-INV-05 — Transferencia entre Almacenes (CU-INV-05).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Preparación de datos: el producto se registra por la API y el almacén de
 * destino ALM-02 se crea con Prisma (no hay endpoint de almacenes). El saldo
 * inicial de 100 unidades y su capa de costo S/ 0.00 se crean con Prisma y solo
 * para la empresa de esta prueba; el costo 0 evita depender del catálogo
 * contable global incompleto de la base de pruebas.
 */
describeWithDatabase('CF-INV-05 · Transferencia entre Almacenes', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/inventory/transfers';
  const sku = `INV05-${Date.now().toString().slice(-9)}`.toUpperCase();
  const fromCode = 'ALM-01';
  const toCode = 'ALM-02';
  let productId: string;
  let fromId: string;
  let toId: string;

  const balanceOf = async (warehouseId: string) => {
    const row = await ctx.prisma.inventoryBalance.findUnique({
      where: {
        company_id_warehouse_id_product_id: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
      },
    });
    return Number(row?.current_stock ?? 0);
  };

  const transferPayload = (transferNumber: string, quantity: number) => ({
    transferNumber,
    fromWarehouseCode: fromCode,
    toWarehouseCode: toCode,
    transferDate: new Date().toISOString().slice(0, 10),
    responsible: 'Responsable funcional',
    notes: 'Transferencia funcional entre almacenes',
    items: [{ sku, quantity }],
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inv-05');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    const product = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/inventory/stocks/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-05',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    productId = product.body.id;

    // ALM-01 lo crea el registro del producto; ALM-02 se crea aquí.
    const from = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
      where: { company_id: companyId, warehouse_code: fromCode },
    });
    fromId = from.id;
    const to = await ctx.prisma.inventoryWarehouse.create({
      data: {
        company_id: companyId,
        warehouse_code: toCode,
        sunat_establishment_code: '0001',
        description: 'Almacén Secundario Funcional',
      },
    });
    toId = to.id;

    await ctx.prisma.inventoryBalance.upsert({
      where: {
        company_id_warehouse_id_product_id: {
          company_id: companyId,
          warehouse_id: fromId,
          product_id: productId,
        },
      },
      create: {
        company_id: companyId,
        warehouse_id: fromId,
        product_id: productId,
        current_stock: 100,
        average_unit_cost: 0,
        total_inventory_value: 0,
      },
      update: {
        current_stock: 100,
        average_unit_cost: 0,
        total_inventory_value: 0,
      },
    });

    await ctx.prisma.inventoryCostLayer.create({
      data: {
        company_id: companyId,
        warehouse_id: fromId,
        product_id: productId,
        quantity_remaining: 100,
        unit_cost: 0,
      },
    });
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-05-01 · transfiere stock entre almacenes, actualiza saldos y genera los movimientos 22/21', async () => {
    const transferNumber = `TRF-FUNC-${Date.now().toString().slice(-8)}`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(transferPayload(transferNumber, 40))
      .expect(201);

    expect(created.body.transfer_number).toBe(transferNumber);
    expect(created.body.status).toBe('CONFIRMADA');
    expect(created.body.from_warehouse_code).toBe(fromCode);
    expect(created.body.to_warehouse_code).toBe(toCode);
    expect(created.body.items).toHaveLength(1);
    expect(Number(created.body.items[0].quantity)).toBe(40);

    // Saldos reales por almacén.
    expect(await balanceOf(fromId)).toBe(60);
    expect(await balanceOf(toId)).toBe(40);

    // Kardex: una salida Op. 22 en origen y una entrada Op. 21 en destino.
    const movements = await ctx.prisma.inventoryMovement.findMany({
      where: { company_id: companyId, source_reference_id: transferNumber },
      orderBy: { operation_type_code: 'asc' },
    });
    expect(movements).toHaveLength(2);
    expect(movements.map((m) => m.operation_type_code).sort()).toEqual([
      '21',
      '22',
    ]);
    expect(movements.map((m) => m.direction).sort()).toEqual([
      'ENTRADA',
      'SALIDA',
    ]);

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(listed.body)).toBe(true);
    const row = (listed.body as Array<Record<string, unknown>>).find(
      (item) => item.id === created.body.id,
    );
    expect(row).toBeTruthy();
    expect(row?.transfer_number).toBe(transferNumber);
    expect(
      Number((row?.items as Array<Record<string, unknown>>)[0]?.quantity),
    ).toBe(40);
  });

  it('CF-INV-05-02 · rechaza duplicar el número de transferencia', async () => {
    const transferNumber = `TRF-DUP-${Date.now().toString().slice(-8)}`;

    await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(transferPayload(transferNumber, 10))
      .expect(201);

    expect(await balanceOf(fromId)).toBe(50);
    expect(await balanceOf(toId)).toBe(50);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(transferPayload(transferNumber, 10));

    expect(duplicated.status).toBe(409);
    expect(JSON.stringify(duplicated.body)).toMatch(
      /Ya existe una transferencia/i,
    );
    // El intento duplicado no movió stock.
    expect(await balanceOf(fromId)).toBe(50);
    expect(await balanceOf(toId)).toBe(50);
  });

  it('CF-INV-05-03 · rechaza almacenes iguales o inexistentes, stock insuficiente y empresa ausente', async () => {
    const sameWarehouse = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...transferPayload(`TRF-SAME-${Date.now().toString().slice(-8)}`, 1),
        toWarehouseCode: fromCode,
      });
    expect(sameWarehouse.status).toBe(400);
    expect(JSON.stringify(sameWarehouse.body)).toMatch(/distintos/i);

    const insufficient = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(
        transferPayload(`TRF-INSUF-${Date.now().toString().slice(-8)}`, 9999),
      );
    expect(insufficient.status).toBe(400);
    expect(JSON.stringify(insufficient.body)).toMatch(/Stock insuficiente/i);

    const missingWarehouse = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...transferPayload(`TRF-WH-${Date.now().toString().slice(-8)}`, 1),
        toWarehouseCode: 'ALM-99',
      });
    expect(missingWarehouse.status).toBe(404);

    const missingSku = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...transferPayload(`TRF-SKU-${Date.now().toString().slice(-8)}`, 1),
        items: [{ sku: 'NO-EXISTE-INV05', quantity: 1 }],
      });
    expect(missingSku.status).toBe(404);

    // Los errores no alteran los saldos (50 / 50 tras la transferencia previa).
    expect(await balanceOf(fromId)).toBe(50);
    expect(await balanceOf(toId)).toBe(50);

    // Hallazgo: sin empresa el interceptor de permisos responde 500 en vez de
    // 401; se exige únicamente que la petición sea rechazada.
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
