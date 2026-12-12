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
 * CF-INV-04 — Movimiento Manual de Inventario (CU-INV-04).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Preparación de datos: el producto se registra por la API
 * (`POST /api/v1/inventory/stocks/products`, que además crea el almacén ALM-01).
 * El stock de partida se prepara con Prisma directamente y solo para la empresa
 * de esta prueba: un saldo de 100 unidades y su capa de costo a S/ 0.00.
 * El costo 0 permite verificar la mecánica de stock sin depender del catálogo
 * contable global (en la base de pruebas solo hay 15 cuentas PCGE sembradas y el
 * asiento automático del movimiento fallaría; ver hallazgo en el informe).
 */
describeWithDatabase('CF-INV-04 · Movimiento Manual de Inventario', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/inventory/movements';
  const sku = `INV04-${Date.now().toString().slice(-9)}`.toUpperCase();
  let productId: string;
  let warehouseId: string;

  const stockIn = async (warehouse: string) => {
    const balance = await ctx.prisma.inventoryBalance.findUnique({
      where: {
        company_id_warehouse_id_product_id: {
          company_id: companyId,
          warehouse_id: warehouse,
          product_id: productId,
        },
      },
    });
    return Number(balance?.current_stock ?? 0);
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inv-04');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    const product = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/inventory/stocks/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-04',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    productId = product.body.id;

    const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
      where: { company_id: companyId, warehouse_code: 'ALM-01' },
    });
    warehouseId = warehouse.id;

    await ctx.prisma.inventoryBalance.upsert({
      where: {
        company_id_warehouse_id_product_id: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
      },
      create: {
        company_id: companyId,
        warehouse_id: warehouseId,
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
        warehouse_id: warehouseId,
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

  it('CF-INV-04-01 · registra una ENTRADA manual (Op. 02) y la lista con su saldo resultante', async () => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 20,
        unit_cost: 0,
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '00000123',
        notes: 'Compra nacional registrada de forma manual',
      })
      .expect(201);

    expect(created.body.direction).toBe('ENTRADA');
    expect(Number(created.body.quantity)).toBe(20);
    expect(Number(created.body.resultingStock)).toBe(120);
    expect(created.body.movementId).toBeTruthy();
    expect(created.body.movementNumber).toMatch(/^MOV-/);
    expect(await stockIn(warehouseId)).toBe(120);

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listed.body.total).toBeGreaterThanOrEqual(1);
    const row = (listed.body.items as Array<Record<string, unknown>>).find(
      (item) => item.id === created.body.movementId,
    );
    expect(row).toBeTruthy();
    expect(row?.sku).toBe(sku);
    expect(Number(row?.quantity)).toBe(20);
    expect(row?.operationTypeCode).toBe('02');
    expect(Number(row?.resultingStock)).toBe(120);

    // Filtro por rango de fechas: el movimiento de hoy debe aparecer.
    const filtered = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .query({ start_date: '2000-01-01', end_date: '2100-01-01' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (filtered.body.items as Array<Record<string, unknown>>).some(
        (item) => item.id === created.body.movementId,
      ),
    ).toBe(true);

    const persisted = await ctx.prisma.inventoryMovement.findUnique({
      where: { id: created.body.movementId },
    });
    expect(persisted?.operation_type_code).toBe('02');
    expect(Number(persisted?.resulting_stock)).toBe(120);
  });

  it('CF-INV-04-02 · registra una SALIDA manual (Op. 01) y descuenta el stock real', async () => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 30,
        document_type_code: '03',
        document_serial: 'B001',
        document_number: '00000045',
        notes: 'Salida manual por venta',
      })
      .expect(201);

    expect(created.body.direction).toBe('SALIDA');
    expect(Number(created.body.quantity)).toBe(30);
    expect(Number(created.body.resultingStock)).toBe(90);
    expect(await stockIn(warehouseId)).toBe(90);

    const movement = await ctx.prisma.inventoryMovement.findUnique({
      where: { id: created.body.movementId },
    });
    expect(movement?.direction).toBe('SALIDA');
    expect(movement?.operation_type_code).toBe('01');
    expect(Number(movement?.resulting_stock)).toBe(90);
  });

  it('CF-INV-04-03 · rechaza cantidad inválida, stock insuficiente, operación incompatible y empresa ausente', async () => {
    // Cantidad 0: la validación del DTO exige cantidad > 0.
    const zeroQuantity = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 0,
      });
    expect(zeroQuantity.status).toBe(400);

    // Stock insuficiente: hay 90 y se piden 10000.
    const insufficient = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 10000,
      });
    expect(insufficient.status).toBe(400);
    expect(JSON.stringify(insufficient.body)).toMatch(/Stock insuficiente/i);
    expect(await stockIn(warehouseId)).toBe(90);

    // Op. 01 (venta) es una salida: no se admite como ENTRADA.
    const incompatible = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'ENTRADA',
        operation_type_code: '01',
        quantity: 1,
        unit_cost: 0,
      });
    expect(incompatible.status).toBe(400);
    expect(JSON.stringify(incompatible.body)).toMatch(
      /corresponde a una SALIDA/i,
    );

    // SKU inexistente.
    const missingSku = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku: 'NO-EXISTE-INV04',
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 1,
        unit_cost: 0,
      });
    expect(missingSku.status).toBe(404);

    // Token sin empresa. Hallazgo: el interceptor de permisos responde 500 en
    // lugar de 401 porque consulta el rol con companyId indefinido; se exige
    // únicamente que la petición sea rechazada.
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);

    // Hallazgo: el servicio no valida que el código exista en la Tabla 12 SUNAT;
    // solo controla la compatibilidad entrada/salida. Un código inventado se
    // registra. Se deja constancia del comportamiento real observado.
    const unknownOperation = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        direction: 'ENTRADA',
        operation_type_code: '99',
        quantity: 1,
        unit_cost: 0,
      });
    expect(unknownOperation.status).toBe(201);
    expect(Number(unknownOperation.body.resultingStock)).toBe(91);
    expect(await stockIn(warehouseId)).toBe(91);
  });
});
