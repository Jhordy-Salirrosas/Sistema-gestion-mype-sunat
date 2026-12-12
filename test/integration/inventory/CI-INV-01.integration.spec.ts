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
 * `test/setup.ts` (configuración principal de Jest) fija `DATABASE_URL` a una
 * URL simulada. Estas pruebas de integración necesitan la base real de pruebas,
 * así que la re-apuntan antes de que Nest instancie Prisma. No se modifica el
 * helper (regla de la tarea): el ajuste vive en la propia suite.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-INV-01 — Movimiento manual: stock, costo promedio y capas en la misma
 * transacción (costura UseCase → repositorios Prisma → PostgreSQL real).
 *
 * La suite no repite validaciones de campos: verifica que la entrada y la
 * salida dejen saldo, CPP y capas coherentes, y que un fallo tardío (asiento
 * contable) revierta por completo los efectos ya escritos.
 */
describeWithDatabase(
  'CI-INV-01 · Movimiento manual con stock, CPP y capas transaccionales',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;
    let productId: string;
    let warehouseId: string;

    const sku = `CIINV01-${Date.now().toString().slice(-9)}`.toUpperCase();
    const movementsBase = '/api/v1/inventory/movements';
    const openingBase = '/api/v1/inventory/opening';

    const server = () => ctx.app.getHttpServer() as App;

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

    const movementCount = () =>
      ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId, product_id: productId },
      });

    const createOpening = async (quantity: number, unitCost: number) => {
      await request(server())
        .post(openingBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          openingDate: '2026-03-01',
          warehouseCode: 'ALM-01',
          period: '2026-03',
          openingReason: 'APORTE_CAPITAL',
          documentTypeCode: '00',
          documentSerial: 'SI',
          documentNumber: `CI-INV-01-${sku}`,
          generateAccountingEntry: false,
          items: [{ sku, quantity, unitCost }],
        })
        .expect(201);
    };

    const postMovement = (payload: Record<string, unknown>) =>
      request(server())
        .post(movementsBase)
        .set('Authorization', `Bearer ${token}`)
        .send(payload);

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-01');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      const product = await request(server())
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          description: 'Producto integración CI-INV-01',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productId = product.body.id;

      const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: 'ALM-01' },
      });
      warehouseId = warehouse.id;

      // Saldo y capa iniciales reales: 10 u a S/ 5.00.
      await createOpening(10, 5);
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-01-01 · una ENTRADA manual actualiza saldo, CPP y capas en la misma transacción', async () => {
      const before = await balanceRow();
      expect(Number(before.current_stock)).toBe(10);
      expect(Number(before.average_unit_cost)).toBe(5);
      expect(Number(before.total_inventory_value)).toBe(50);
      const beforeLayers = await layers();
      expect(beforeLayers).toHaveLength(1);
      expect(Number(beforeLayers[0].quantity_remaining)).toBe(10);
      expect(Number(beforeLayers[0].unit_cost)).toBe(5);

      const entry = await postMovement({
        sku,
        direction: 'ENTRADA',
        operation_type_code: '02',
        quantity: 10,
        unit_cost: 8,
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '00000901',
        source_reference_id: `CI-INV-01-ENT-${sku}`,
        notes: 'Entrada valuada de integración CI-INV-01',
      }).expect(201);

      expect(Number(entry.body.resultingStock)).toBe(20);
      expect(Number(entry.body.resultingAverageCost)).toBe(6.5);
      expect(Number(entry.body.resultingTotalValue)).toBe(130);

      const balance = await balanceRow();
      expect(Number(balance.current_stock)).toBe(20);
      expect(Number(balance.average_unit_cost)).toBe(6.5);
      expect(Number(balance.total_inventory_value)).toBe(130);

      // La capa de entrada se registró en la misma transacción que el saldo.
      const afterLayers = await layers();
      expect(afterLayers).toHaveLength(2);
      expect(afterLayers.map((l) => Number(l.quantity_remaining))).toEqual([
        10, 10,
      ]);
      expect(afterLayers.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

      const persisted = await ctx.prisma.inventoryMovement.findUniqueOrThrow({
        where: { id: entry.body.movementId as string },
      });
      expect(persisted.direction).toBe('ENTRADA');
      expect(Number(persisted.resulting_stock)).toBe(20);
      expect(Number(persisted.resulting_unit_cost)).toBe(6.5);
      expect(Number(persisted.resulting_total_value)).toBe(130);
    });

    it('CI-INV-01-02 · una SALIDA descuenta stock/CPP/capas y un error posterior revierte todo', async () => {
      const exit = await postMovement({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 5,
        document_type_code: '03',
        document_serial: 'B001',
        document_number: '00000902',
        source_reference_id: `CI-INV-01-SAL-${sku}`,
        notes: 'Salida valuada de integración CI-INV-01',
      }).expect(201);

      expect(Number(exit.body.resultingStock)).toBe(15);
      expect(Number(exit.body.resultingAverageCost)).toBe(6.5);
      expect(Number(exit.body.resultingTotalValue)).toBe(97.5);

      const balanceAfterExit = await balanceRow();
      expect(Number(balanceAfterExit.current_stock)).toBe(15);
      expect(Number(balanceAfterExit.average_unit_cost)).toBe(6.5);
      expect(Number(balanceAfterExit.total_inventory_value)).toBe(97.5);

      // El consumo FIFO de capas deja 5 u a S/ 5.00 y 10 u a S/ 8.00.
      const layersAfterExit = await layers();
      expect(layersAfterExit.map((l) => Number(l.quantity_remaining))).toEqual([
        5, 10,
      ]);
      expect(layersAfterExit.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

      const movementsBefore = await movementCount();
      expect(movementsBefore).toBe(3); // apertura + entrada + salida

      // Fallo tardío deliberado: sin `source_reference_id` el caso de uso genera
      // el asiento contable y la cuenta PCGE 69111 no existe en la base de
      // pruebas. El error ocurre después de escribir movimiento, capas y saldo.
      const failed = await postMovement({
        sku,
        direction: 'SALIDA',
        operation_type_code: '01',
        quantity: 2,
        document_type_code: '03',
        document_serial: 'B001',
        document_number: '00000903',
        notes: 'CI-INV-01 rollback intencional',
      });
      expect(failed.status).toBe(400);
      expect(JSON.stringify(failed.body)).toMatch(/PCGE|no existe/i);

      // Rollback: saldo, capas y movimientos quedan exactamente como estaban.
      const balanceAfterFailure = await balanceRow();
      expect(Number(balanceAfterFailure.current_stock)).toBe(15);
      expect(Number(balanceAfterFailure.average_unit_cost)).toBe(6.5);
      expect(Number(balanceAfterFailure.total_inventory_value)).toBe(97.5);

      const layersAfterFailure = await layers();
      expect(layersAfterFailure).toHaveLength(2);
      expect(
        layersAfterFailure.map((l) => Number(l.quantity_remaining)),
      ).toEqual([5, 10]);
      expect(layersAfterFailure.map((l) => Number(l.unit_cost))).toEqual([5, 8]);

      expect(await movementCount()).toBe(movementsBefore);
      const orphan = await ctx.prisma.inventoryMovement.findFirst({
        where: {
          company_id: companyId,
          product_id: productId,
          notes: 'CI-INV-01 rollback intencional',
        },
      });
      expect(orphan).toBeNull();
    });
  },
);
