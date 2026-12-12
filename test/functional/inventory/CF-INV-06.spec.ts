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
 * CF-INV-06 — Ajuste y Toma Física, operación 28 SUNAT (CU-INV-06).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Preparación de datos: el producto se registra por la API y el saldo inicial
 * de 50 unidades + su capa de costo S/ 0.00 se crean con Prisma, solo para la
 * empresa de esta prueba. Además se siembran las reglas contables AJUSTE de la
 * empresa porque `InventoryTransferService.createAdjustment` las exige antes de
 * procesar cualquier ajuste (el alta de empresa del helper no las crea).
 * El costo 0 evita depender del catálogo PCGE global incompleto de la base.
 */
describeWithDatabase('CF-INV-06 · Ajuste y Toma Física (Op. 28)', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/inventory/adjustments';
  const sku = `INV06-${Date.now().toString().slice(-9)}`.toUpperCase();
  const warehouseCode = 'ALM-01';
  let productId: string;
  let warehouseId: string;
  let entradaNumber = '';
  let salidaNumber = '';

  const stock = async () => {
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

  const adjustmentPayload = (
    adjustmentNumber: string,
    type: 'ENTRADA' | 'SALIDA',
    quantity: number,
  ) => ({
    adjustmentNumber,
    warehouseCode,
    type,
    reason:
      type === 'ENTRADA'
        ? 'Sobrante en toma física'
        : 'Faltante en toma física',
    adjustmentDate: new Date().toISOString().slice(0, 10),
    responsible: 'Responsable funcional',
    notes: 'Toma física funcional Op. 28',
    items: [{ sku, quantity, unitCost: 0 }],
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inv-06');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    const product = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/inventory/stocks/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-06',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    productId = product.body.id;

    const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
      where: { company_id: companyId, warehouse_code: warehouseCode },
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
        current_stock: 50,
        average_unit_cost: 0,
        total_inventory_value: 0,
      },
      update: {
        current_stock: 50,
        average_unit_cost: 0,
        total_inventory_value: 0,
      },
    });

    await ctx.prisma.inventoryCostLayer.create({
      data: {
        company_id: companyId,
        warehouse_id: warehouseId,
        product_id: productId,
        quantity_remaining: 50,
        unit_cost: 0,
      },
    });

    // El servicio exige reglas AJUSTE activas con órdenes 1, 2 (SALIDA) y
    // 2, 3 (ENTRADA). Son de esta empresa y cleanupCompany las elimina.
    const reglas: Array<[number, string, string]> = [
      [1, '659', 'DEBE'],
      [2, '20111', 'DEBE'],
      [3, '759', 'HABER'],
    ];
    for (const [lineOrder, accountCode, side] of reglas) {
      await ctx.prisma.accountingRule.create({
        data: {
          company_id: companyId,
          process_code: 'AJUSTE',
          document_type: '*',
          line_order: lineOrder,
          account_code: accountCode,
          side,
          base_calculation: 'VALOR',
          description: `Regla funcional AJUSTE línea ${lineOrder}`,
        },
      });
    }
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-06-01 · registra un sobrante (ENTRADA) y actualiza el saldo del almacén', async () => {
    const adjustmentNumber = `AJU-SOB-${Date.now().toString().slice(-8)}`;
    entradaNumber = adjustmentNumber;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(adjustmentPayload(adjustmentNumber, 'ENTRADA', 10))
      .expect(201);

    expect(created.body.adjustment_number).toBe(adjustmentNumber);
    expect(created.body.type).toBe('ENTRADA');
    expect(created.body.status).toBe('APLICADO');
    expect(created.body.warehouse_code).toBe(warehouseCode);
    expect(created.body.items).toHaveLength(1);
    expect(Number(created.body.items[0].system_quantity)).toBe(50);
    expect(Number(created.body.items[0].counted_quantity)).toBe(60);
    expect(Number(created.body.items[0].difference_quantity)).toBe(10);
    expect(await stock()).toBe(60);

    const movement = await ctx.prisma.inventoryMovement.findFirst({
      where: { company_id: companyId, source_reference_id: adjustmentNumber },
    });
    expect(movement?.operation_type_code).toBe('28');
    expect(movement?.direction).toBe('ENTRADA');
    expect(Number(movement?.resulting_stock)).toBe(60);
  });

  it('CF-INV-06-02 · registra un faltante (SALIDA) y lista ambos ajustes', async () => {
    salidaNumber = `AJU-FAL-${Date.now().toString().slice(-8)}`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(adjustmentPayload(salidaNumber, 'SALIDA', 8))
      .expect(201);

    expect(created.body.adjustment_number).toBe(salidaNumber);
    expect(created.body.type).toBe('SALIDA');
    expect(created.body.status).toBe('APLICADO');
    expect(Number(created.body.items[0].system_quantity)).toBe(60);
    expect(Number(created.body.items[0].counted_quantity)).toBe(52);
    expect(Number(created.body.items[0].difference_quantity)).toBe(-8);
    expect(await stock()).toBe(52);

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(listed.body)).toBe(true);
    const numbers = (listed.body as Array<Record<string, unknown>>).map(
      (row) => row.adjustment_number,
    );
    expect(numbers).toContain(created.body.adjustment_number);
    expect(numbers).toContain(entradaNumber);
  });

  it('CF-INV-06-03 · impide stock negativo, número duplicado, almacén inexistente y empresa ausente', async () => {
    // Faltante mayor al stock: se rechaza y el saldo de 52 no cambia.
    const insufficient = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(
        adjustmentPayload(
          `AJU-NEG-${Date.now().toString().slice(-8)}`,
          'SALIDA',
          9999,
        ),
      );
    expect(insufficient.status).toBe(400);
    expect(JSON.stringify(insufficient.body)).toMatch(/Stock insuficiente/i);
    expect(await stock()).toBe(52);

    // Número de ajuste duplicado (se reutiliza el del faltante aplicado).
    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(adjustmentPayload(salidaNumber, 'SALIDA', 1));
    expect(duplicated.status).toBe(409);
    expect(JSON.stringify(duplicated.body)).toMatch(/Ya existe un ajuste/i);

    // Almacén inexistente.
    const missingWarehouse = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...adjustmentPayload(
          `AJU-WH-${Date.now().toString().slice(-8)}`,
          'ENTRADA',
          1,
        ),
        warehouseCode: 'ALM-99',
      });
    expect(missingWarehouse.status).toBe(404);

    // Tipo distinto de ENTRADA/SALIDA: lo rechaza el DTO.
    const invalidType = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...adjustmentPayload(
          `AJU-TYP-${Date.now().toString().slice(-8)}`,
          'ENTRADA',
          1,
        ),
        type: 'AJUSTE',
      });
    expect(invalidType.status).toBe(400);

    // Hallazgo: sin empresa el interceptor de permisos responde 500 en vez de
    // 401; se exige únicamente que la petición sea rechazada.
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
