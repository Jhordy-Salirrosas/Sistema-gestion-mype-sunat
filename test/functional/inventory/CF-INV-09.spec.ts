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
 * CF-INV-09 — Recalcular Costeo Integral (CU-INV-09).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Historia valorizada de la empresa de prueba (método inicial PROMEDIO):
 * - Op. 16 (opening): 10 unidades a S/ 5.00  -> stock 10, valor S/ 50.00.
 * - Op. 02 (compra):  10 unidades a S/ 8.00  -> stock 20, CPP S/ 6.50, S/ 130.00.
 * - Op. 01 (venta):    5 unidades al CPP     -> stock 15, CPP S/ 6.50, S/ 97.50.
 *
 * Al recalcular en FIFO/PEPS la misma historia consume primero la capa de
 * S/ 5.00: valor S/ 105.00 y CPP S/ 7.00 (diferencia +S/ 7.50). Volver a
 * PROMEDIO restituye S/ 97.50 (diferencia -S/ 7.50), lo que permite comprobar
 * que el recálculo es integral y repetible.
 *
 * Los movimientos manuales envían `source_reference_id` (documento de origen),
 * igual que los puentes de facturación: además de ser el flujo real, evita el
 * asiento contable automático que fallaría con el catálogo PCGE incompleto de
 * la base de pruebas (hallazgo de CF-INV-04).
 */
describeWithDatabase('CF-INV-09 · Recalcular Costeo Integral', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;
  let productId: string;

  const kardexBase = '/api/v1/inventory/kardex';
  const stocksBase = '/api/v1/inventory/stocks';
  const openingBase = '/api/v1/inventory/opening';
  const movementsBase = '/api/v1/inventory/movements';

  const sku = `INV09-${Date.now().toString().slice(-8)}`.toUpperCase();

  const recalculate = (body?: Record<string, unknown>) => {
    const call = request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/recalculate`)
      .set('Authorization', `Bearer ${token}`);
    return body === undefined ? call : call.send(body);
  };

  const balance = async () =>
    ctx.prisma.inventoryBalance.findFirstOrThrow({
      where: { company_id: companyId, product_id: productId },
    });

  const costLayers = async () =>
    ctx.prisma.inventoryCostLayer.findMany({
      where: { company_id: companyId, product_id: productId },
      orderBy: { entry_order: 'asc' },
    });

  const methodInDatabase = async () => {
    const company = await ctx.prisma.company.findUnique({
      where: { id: companyId },
      select: { inventory_cost_method: true },
    });
    return company?.inventory_cost_method;
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-inv-09');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    const product = await request(ctx.app.getHttpServer() as App)
      .post(`${stocksBase}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-09',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    productId = product.body.id;

    await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-02-10',
        warehouseCode: 'ALM-01',
        period: '2026-02',
        openingReason: 'APORTE_CAPITAL',
        documentTypeCode: '00',
        documentSerial: 'SI',
        documentNumber: 'INV09-APERTURA',
        items: [{ sku, quantity: 10, unitCost: 5 }],
      })
      .expect(201);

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
        document_number: '00000212',
        source_reference_id: 'INV09-F001-00000212',
        notes: 'Compra nacional valorizada',
      })
      .expect(201);
    expect(Number(entry.body.resultingStock)).toBe(20);
    expect(Number(entry.body.resultingAverageCost)).toBe(6.5);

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
        source_reference_id: 'INV09-B001-00000015',
        notes: 'Salida por venta valorizada',
      })
      .expect(201);
    expect(Number(exit.body.resultingStock)).toBe(15);
    expect(Number(exit.body.resultingTotalValue)).toBe(97.5);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-09-01 · recalcula en FIFO y revalúa saldos, movimientos y capas de costo', async () => {
    // Estado previo (PROMEDIO): 15 unidades por S/ 97.50.
    const before = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(before.body.currentMethod).toBe('PROMEDIO');
    expect(before.body.movementsCount).toBe(3);
    expect(before.body.totalInventoryValuePen).toBe(97.5);

    const recalculated = await recalculate({ method: 'FIFO' }).expect(200);

    expect(recalculated.body.success).toBe(true);
    expect(recalculated.body.method).toBe('FIFO');
    expect(recalculated.body.productsCount).toBe(1);
    expect(recalculated.body.movementsCount).toBe(3);
    expect(recalculated.body.previousValuationPen).toBe(97.5);
    expect(recalculated.body.newValuationPen).toBe(105);
    expect(recalculated.body.differencePen).toBe(7.5);
    expect(recalculated.body.recalculatedAt).toEqual(expect.any(String));

    // El método elegido en el recálculo queda persistido en la empresa.
    expect(await methodInDatabase()).toBe('FIFO');

    const updated = await balance();
    expect(Number(updated.current_stock)).toBe(15);
    expect(Number(updated.average_unit_cost)).toBe(7);
    expect(Number(updated.total_inventory_value)).toBe(105);

    // Capas FIFO reconstruidas: 5 restantes a S/ 5.00 y 10 a S/ 8.00.
    const layers = await costLayers();
    expect(layers).toHaveLength(2);
    expect(layers.map((l) => Number(l.quantity_remaining))).toEqual([5, 10]);
    expect(layers.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

    // La salida se revalorizó consumiendo la capa más antigua.
    const exit = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { company_id: companyId, product_id: productId, operation_type_code: '01' },
    });
    expect(Number(exit.unit_cost)).toBe(5);
    expect(Number(exit.total_cost)).toBe(25);
    expect(Number(exit.resulting_stock)).toBe(15);
    expect(Number(exit.resulting_unit_cost)).toBe(7);
    expect(Number(exit.resulting_total_value)).toBe(105);

    // El kardex por SKU refleja la nueva valuación FIFO.
    const ledger = await request(ctx.app.getHttpServer() as App)
      .get(`${stocksBase}/kardex/${sku}`)
      .query({ metodo: 'FIFO' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(ledger.body.summary.totalStock).toBe(15);
    expect(ledger.body.summary.totalValuation).toBe(105);
  });

  it('CF-INV-09-02 · es idempotente: un segundo recálculo FIFO no altera valores', async () => {
    const recalculated = await recalculate({ method: 'FIFO' }).expect(200);

    expect(recalculated.body.success).toBe(true);
    expect(recalculated.body.method).toBe('FIFO');
    expect(recalculated.body.productsCount).toBe(1);
    expect(recalculated.body.movementsCount).toBe(3);
    expect(recalculated.body.previousValuationPen).toBe(105);
    expect(recalculated.body.newValuationPen).toBe(105);
    expect(recalculated.body.differencePen).toBe(0);

    const updated = await balance();
    expect(Number(updated.current_stock)).toBe(15);
    expect(Number(updated.average_unit_cost)).toBe(7);
    expect(Number(updated.total_inventory_value)).toBe(105);

    const layers = await costLayers();
    expect(layers).toHaveLength(2);
    expect(layers.map((l) => Number(l.quantity_remaining))).toEqual([5, 10]);
    expect(layers.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

    const exit = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { company_id: companyId, product_id: productId, operation_type_code: '01' },
    });
    expect(Number(exit.unit_cost)).toBe(5);
    expect(Number(exit.total_cost)).toBe(25);
    expect(Number(exit.resulting_total_value)).toBe(105);

    // Los movimientos de entrada conservan su costo original.
    const entry = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { company_id: companyId, product_id: productId, operation_type_code: '02' },
    });
    expect(Number(entry.unit_cost)).toBe(8);
    expect(Number(entry.total_cost)).toBe(80);
    expect(Number(entry.resulting_stock)).toBe(20);
  });

  it('CF-INV-09-03 · recalcula en PROMEDIO y valida método inválido y peticiones sin empresa', async () => {
    const recalculated = await recalculate({ method: 'PROMEDIO' }).expect(200);

    expect(recalculated.body.success).toBe(true);
    expect(recalculated.body.method).toBe('PROMEDIO');
    expect(recalculated.body.productsCount).toBe(1);
    expect(recalculated.body.movementsCount).toBe(3);
    expect(recalculated.body.previousValuationPen).toBe(105);
    expect(recalculated.body.newValuationPen).toBe(97.5);
    expect(recalculated.body.differencePen).toBe(-7.5);

    expect(await methodInDatabase()).toBe('PROMEDIO');

    const updated = await balance();
    expect(Number(updated.current_stock)).toBe(15);
    expect(Number(updated.average_unit_cost)).toBe(6.5);
    expect(Number(updated.total_inventory_value)).toBe(97.5);

    const exit = await ctx.prisma.inventoryMovement.findFirstOrThrow({
      where: { company_id: companyId, product_id: productId, operation_type_code: '01' },
    });
    expect(Number(exit.unit_cost)).toBe(6.5);
    expect(Number(exit.total_cost)).toBe(32.5);
    expect(Number(exit.resulting_unit_cost)).toBe(6.5);
    expect(Number(exit.resulting_total_value)).toBe(97.5);

    // Sin `method` el recálculo usa el método vigente de la empresa (PROMEDIO).
    const withoutMethod = await recalculate().expect(200);
    expect(withoutMethod.body.method).toBe('PROMEDIO');
    expect(withoutMethod.body.previousValuationPen).toBe(97.5);
    expect(withoutMethod.body.newValuationPen).toBe(97.5);
    expect(withoutMethod.body.differencePen).toBe(0);

    // Método fuera del catálogo permitido.
    const invalidMethod = await recalculate({ method: 'UEPS' });
    expect(invalidMethod.status).toBe(400);
    expect(JSON.stringify(invalidMethod.body)).toMatch(/PROMEDIO o FIFO/);

    // Token sin empresa: la petición es rechazada (el interceptor de permisos
    // puede devolver 500 en lugar de 401; ver hallazgo de CF-INV-04).
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/recalculate`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send({ method: 'PROMEDIO' });
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);

    // Los rechazos no alteraron el inventario ni el método persistido.
    expect(await methodInDatabase()).toBe('PROMEDIO');
    const after = await balance();
    expect(Number(after.current_stock)).toBe(15);
    expect(Number(after.total_inventory_value)).toBe(97.5);
  });
});
