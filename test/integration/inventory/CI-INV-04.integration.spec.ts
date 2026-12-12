import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';

/**
 * Ver CI-INV-01: la configuración principal de Jest fuerza una URL simulada y
 * la suite re-apunta Prisma a la base real de pruebas antes de arrancar Nest.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-INV-04 — Recálculo de costeo idempotente.
 *
 * Historia valorizada: apertura 10 u a S/ 5.00, compra 10 u a S/ 8.00 y salida
 * de 5 u al CPP. Recalcular dos veces el mismo método debe dejar la misma
 * valuación y las mismas capas; cambiar de método debe revaluar de verdad.
 */
describeWithDatabase(
  'CI-INV-04 · Recálculo de costeo idempotente',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;
    let productId: string;
    let warehouseId: string;

    const sku = `CIINV04-${Date.now().toString().slice(-9)}`.toUpperCase();
    const kardexBase = '/api/v1/inventory/kardex';
    const stocksBase = '/api/v1/inventory/stocks';
    const movementsBase = '/api/v1/inventory/movements';
    const openingBase = '/api/v1/inventory/opening';

    const server = () => ctx.app.getHttpServer() as App;

    const recalculate = (method?: 'PROMEDIO' | 'FIFO') => {
      const call = request(server())
        .post(`${kardexBase}/config/recalculate`)
        .set('Authorization', `Bearer ${token}`);
      return method === undefined ? call : call.send({ method });
    };

    const balanceRow = async () =>
      ctx.prisma.inventoryBalance.findFirstOrThrow({
        where: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
      });

    const layers = async () =>
      ctx.prisma.inventoryCostLayer.findMany({
        where: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
        orderBy: { entry_order: 'asc' },
      });

    const methodInDatabase = async () => {
      const company = await ctx.prisma.company.findUniqueOrThrow({
        where: { id: companyId },
        select: { inventory_cost_method: true },
      });
      return company.inventory_cost_method;
    };

    const exitMovement = async () =>
      ctx.prisma.inventoryMovement.findFirstOrThrow({
        where: {
          company_id: companyId,
          product_id: productId,
          operation_type_code: '01',
        },
      });

    const expectBalance = async (
      stock: number,
      averageCost: number,
      value: number,
    ) => {
      const balance = await balanceRow();
      expect(Number(balance.current_stock)).toBe(stock);
      expect(Number(balance.average_unit_cost)).toBe(averageCost);
      expect(Number(balance.total_inventory_value)).toBe(value);
    };

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-04');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      const product = await request(server())
        .post(`${stocksBase}/products`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          description: 'Producto integración CI-INV-04',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productId = product.body.id;

      const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: 'ALM-01' },
      });
      warehouseId = warehouse.id;

      await request(server())
        .post(openingBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          openingDate: '2026-02-10',
          warehouseCode: 'ALM-01',
          period: '2026-02',
          openingReason: 'APORTE_CAPITAL',
          documentTypeCode: '00',
          documentSerial: 'SI',
          documentNumber: `CI-INV-04-${sku}`,
          generateAccountingEntry: false,
          items: [{ sku, quantity: 10, unitCost: 5 }],
        })
        .expect(201);

      const entry = await request(server())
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
          document_number: '00000404',
          source_reference_id: `CI-INV-04-ENT-${sku}`,
          notes: 'Compra valorizada de integración',
        })
        .expect(201);
      expect(Number(entry.body.resultingStock)).toBe(20);
      expect(Number(entry.body.resultingAverageCost)).toBe(6.5);

      const exit = await request(server())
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
          document_number: '00000405',
          source_reference_id: `CI-INV-04-SAL-${sku}`,
          notes: 'Salida valorizada de integración',
        })
        .expect(201);
      expect(Number(exit.body.resultingStock)).toBe(15);
      expect(Number(exit.body.resultingTotalValue)).toBe(97.5);
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-04-01 · recalcular dos veces en PROMEDIO no altera valuación ni duplica capas', async () => {
      await expectBalance(15, 6.5, 97.5);
      const beforeLayers = await layers();
      expect(beforeLayers).toHaveLength(2);
      expect(beforeLayers.map((l) => Number(l.quantity_remaining))).toEqual([
        5, 10,
      ]);
      const layerIdsBefore = beforeLayers.map((l) => l.id);

      const first = await recalculate('PROMEDIO').expect(200);
      expect(first.body.success).toBe(true);
      expect(first.body.method).toBe('PROMEDIO');
      expect(first.body.productsCount).toBe(1);
      expect(first.body.movementsCount).toBe(3);
      expect(first.body.previousValuationPen).toBe(97.5);
      expect(first.body.newValuationPen).toBe(97.5);
      expect(first.body.differencePen).toBe(0);

      await expectBalance(15, 6.5, 97.5);
      const afterFirst = await layers();
      expect(afterFirst).toHaveLength(2);
      expect(afterFirst.map((l) => l.id)).toEqual(layerIdsBefore);
      expect(afterFirst.map((l) => Number(l.quantity_remaining))).toEqual([
        5, 10,
      ]);

      const second = await recalculate('PROMEDIO').expect(200);
      expect(second.body.previousValuationPen).toBe(97.5);
      expect(second.body.newValuationPen).toBe(97.5);
      expect(second.body.differencePen).toBe(0);
      expect(await methodInDatabase()).toBe('PROMEDIO');

      await expectBalance(15, 6.5, 97.5);
      const afterSecond = await layers();
      expect(afterSecond).toHaveLength(2);
      expect(afterSecond.map((l) => l.id)).toEqual(layerIdsBefore);
      expect(afterSecond.map((l) => Number(l.quantity_remaining))).toEqual([
        5, 10,
      ]);
      expect(
        await ctx.prisma.inventoryMovement.count({
          where: { company_id: companyId, product_id: productId },
        }),
      ).toBe(3);
    });

    it('CI-INV-04-02 · cambiar a FIFO revalúa y volver a recalcular el mismo método es idempotente', async () => {
      const fifo = await recalculate('FIFO').expect(200);
      expect(fifo.body.method).toBe('FIFO');
      expect(fifo.body.productsCount).toBe(1);
      expect(fifo.body.movementsCount).toBe(3);
      expect(fifo.body.previousValuationPen).toBe(97.5);
      expect(fifo.body.newValuationPen).toBe(105);
      expect(fifo.body.differencePen).toBe(7.5);
      expect(await methodInDatabase()).toBe('FIFO');

      await expectBalance(15, 7, 105);
      const fifoLayers = await layers();
      expect(fifoLayers).toHaveLength(2);
      expect(fifoLayers.map((l) => Number(l.quantity_remaining))).toEqual([
        5, 10,
      ]);
      expect(fifoLayers.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

      // La salida se revalorizó consumiendo la capa más antigua.
      const fifoExit = await exitMovement();
      expect(Number(fifoExit.unit_cost)).toBe(5);
      expect(Number(fifoExit.total_cost)).toBe(25);

      // Segundo recálculo FIFO: misma valuación y exactamente las mismas capas.
      const fifoAgain = await recalculate('FIFO').expect(200);
      expect(fifoAgain.body.previousValuationPen).toBe(105);
      expect(fifoAgain.body.newValuationPen).toBe(105);
      expect(fifoAgain.body.differencePen).toBe(0);
      await expectBalance(15, 7, 105);
      const fifoLayersAgain = await layers();
      expect(fifoLayersAgain).toHaveLength(2);
      expect(
        fifoLayersAgain.map((l) => Number(l.quantity_remaining)),
      ).toEqual([5, 10]);
      expect(fifoLayersAgain.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

      // Cambiar de método sí recalcula: vuelve al CPP original.
      const promedio = await recalculate('PROMEDIO').expect(200);
      expect(promedio.body.previousValuationPen).toBe(105);
      expect(promedio.body.newValuationPen).toBe(97.5);
      expect(promedio.body.differencePen).toBe(-7.5);
      expect(await methodInDatabase()).toBe('PROMEDIO');
      await expectBalance(15, 6.5, 97.5);

      const promedioExit = await exitMovement();
      expect(Number(promedioExit.unit_cost)).toBe(6.5);
      expect(Number(promedioExit.total_cost)).toBe(32.5);

      // El recálculo revalúa movimientos, pero no crea movimientos nuevos.
      expect(
        await ctx.prisma.inventoryMovement.count({
          where: { company_id: companyId, product_id: productId },
        }),
      ).toBe(3);
    });
  },
);
