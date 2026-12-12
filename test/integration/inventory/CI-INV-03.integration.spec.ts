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
 * CI-INV-03 — Transferencia entre almacenes atómica.
 *
 * El servicio crea movimientos 22/21, consume/crea capas y actualiza ambos
 * saldos dentro de un único `$transaction`. Se verifica que un fallo en destino,
 * por stock o en el asiento contable no deje rastro en origen, y que el éxito
 * deje ambos almacenes consistentes.
 */
describeWithDatabase(
  'CI-INV-03 · Transferencia atómica entre almacenes',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;
    let productAId: string;
    let productBId: string;
    let fromId: string;
    let toId: string;

    const skuA = `CIINV03A-${Date.now().toString().slice(-9)}`.toUpperCase();
    const skuB = `CIINV03B-${Date.now().toString().slice(-9)}`.toUpperCase();
    const fromCode = 'ALM-01';
    const toCode = 'ALM-02';
    const transfersBase = '/api/v1/inventory/transfers';

    const server = () => ctx.app.getHttpServer() as App;

    const balanceOf = async (warehouseId: string, productId: string) => {
      const row = await ctx.prisma.inventoryBalance.findUnique({
        where: {
          company_id_warehouse_id_product_id: {
            company_id: companyId,
            warehouse_id: warehouseId,
            product_id: productId,
          },
        },
      });
      return {
        stock: Number(row?.current_stock ?? 0),
        averageCost: Number(row?.average_unit_cost ?? 0),
        value: Number(row?.total_inventory_value ?? 0),
      };
    };

    const layerStockOf = async (warehouseId: string, productId: string) => {
      const rows = await ctx.prisma.inventoryCostLayer.findMany({
        where: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
      });
      return {
        count: rows.length,
        quantity: rows.reduce(
          (sum, layer) => sum + Number(layer.quantity_remaining),
          0,
        ),
        unitCosts: rows
          .sort((a, b) => Number(a.entry_order - b.entry_order))
          .map((layer) => Number(layer.unit_cost)),
      };
    };

    const movementCountOf = (productId: string) =>
      ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId, product_id: productId },
      });

    const transferPayload = (
      transferNumber: string,
      sku: string,
      quantity: number,
      toWarehouseCode = toCode,
    ) => ({
      transferNumber,
      fromWarehouseCode: fromCode,
      toWarehouseCode,
      transferDate: '2026-05-10',
      responsible: 'Responsable integración CI-INV-03',
      notes: 'Transferencia de integración',
      items: [{ sku, quantity }],
    });

    const assertNoTrace = async (transferNumber: string) => {
      const transfer = await ctx.prisma.inventoryTransfer.findFirst({
        where: { company_id: companyId, transfer_number: transferNumber },
      });
      expect(transfer).toBeNull();
      const movements = await ctx.prisma.inventoryMovement.findMany({
        where: {
          company_id: companyId,
          source_reference_id: transferNumber,
        },
      });
      expect(movements).toHaveLength(0);
    };

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-03');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      const productA = await request(server())
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku: skuA,
          description: 'Producto A integración CI-INV-03',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productAId = productA.body.id;

      const productB = await request(server())
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku: skuB,
          description: 'Producto B integración CI-INV-03',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productBId = productB.body.id;

      const from = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: fromCode },
      });
      fromId = from.id;
      const to = await ctx.prisma.inventoryWarehouse.create({
        data: {
          company_id: companyId,
          warehouse_code: toCode,
          sunat_establishment_code: '0001',
          description: 'Almacén secundario integración',
        },
      });
      toId = to.id;

      // SKU A: 100 u sin costo (así la transferencia no intenta asiento, igual
      // que en la suite funcional ya verde). SKU B: 10 u a S/ 10.00, que sí
      // produce valor y permite forzar el fallo del asiento al final.
      await request(server())
        .post('/api/v1/inventory/opening')
        .set('Authorization', `Bearer ${token}`)
        .send({
          openingDate: '2026-05-01',
          warehouseCode: fromCode,
          period: '2026-05',
          openingReason: 'APORTE_CAPITAL',
          documentTypeCode: '00',
          documentSerial: 'SI',
          documentNumber: `CI-INV-03-${skuA}-${skuB}`,
          generateAccountingEntry: false,
          items: [
            { sku: skuA, quantity: 100, unitCost: 0 },
            { sku: skuB, quantity: 10, unitCost: 10 },
          ],
        })
        .expect(201);
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-03-01 · una transferencia exitosa deja origen y destino consistentes con sus movimientos 22/21', async () => {
      const transferNumber = `TRF-CI03-OK-${Date.now().toString().slice(-8)}`;
      const created = await request(server())
        .post(transfersBase)
        .set('Authorization', `Bearer ${token}`)
        .send(transferPayload(transferNumber, skuA, 40))
        .expect(201);

      expect(created.body.transfer_number).toBe(transferNumber);
      expect(created.body.status).toBe('CONFIRMADA');

      const from = await balanceOf(fromId, productAId);
      expect(from.stock).toBe(60);
      expect(from.value).toBe(0);
      const to = await balanceOf(toId, productAId);
      expect(to.stock).toBe(40);
      expect(to.value).toBe(0);

      expect(await layerStockOf(fromId, productAId)).toEqual({
        count: 1,
        quantity: 60,
        unitCosts: [0],
      });
      expect(await layerStockOf(toId, productAId)).toEqual({
        count: 1,
        quantity: 40,
        unitCosts: [0],
      });

      const movements = await ctx.prisma.inventoryMovement.findMany({
        where: {
          company_id: companyId,
          source_reference_id: transferNumber,
        },
        orderBy: { operation_type_code: 'asc' },
      });
      expect(movements).toHaveLength(2);
      expect(movements.map((m) => m.operation_type_code)).toEqual(['21', '22']);
      expect(movements.map((m) => m.direction).sort()).toEqual([
        'ENTRADA',
        'SALIDA',
      ]);
      const outbound = movements.find((m) => m.operation_type_code === '22');
      const inbound = movements.find((m) => m.operation_type_code === '21');
      expect(Number(outbound?.resulting_stock)).toBe(60);
      expect(Number(inbound?.resulting_stock)).toBe(40);
    });

    it('CI-INV-03-02 · fallos de stock, destino o asiento no dejan movimiento en origen ni saldo alterado', async () => {
      // 1) Falta stock: hay 60 y se piden 9999.
      const insufficientNumber = `TRF-CI03-INSUF-${Date.now().toString().slice(-8)}`;
      const insufficient = await request(server())
        .post(transfersBase)
        .set('Authorization', `Bearer ${token}`)
        .send(transferPayload(insufficientNumber, skuA, 9999));
      expect(insufficient.status).toBe(400);
      expect(JSON.stringify(insufficient.body)).toMatch(/Stock insuficiente/i);
      await assertNoTrace(insufficientNumber);
      expect((await balanceOf(fromId, productAId)).stock).toBe(60);
      expect((await balanceOf(toId, productAId)).stock).toBe(40);

      // 2) Destino inexistente.
      const missingDestinationNumber = `TRF-CI03-WH-${Date.now().toString().slice(-8)}`;
      const missingDestination = await request(server())
        .post(transfersBase)
        .set('Authorization', `Bearer ${token}`)
        .send(
          transferPayload(missingDestinationNumber, skuA, 1, 'ALM-99'),
        );
      expect(missingDestination.status).toBe(404);
      await assertNoTrace(missingDestinationNumber);
      expect((await balanceOf(fromId, productAId)).stock).toBe(60);
      expect((await balanceOf(toId, productAId)).stock).toBe(40);

      // 3) Fallo tardío: la transferencia valorizada ya consumió origen, creó
      // la capa de destino y armó los movimientos; el asiento contable usa las
      // cuentas por defecto 20111.01/20111.02, ausentes en el catálogo de la
      // base de pruebas, y la transacción completa debe revertirse.
      const valuedNumber = `TRF-CI03-VAL-${Date.now().toString().slice(-8)}`;
      const movementsBefore = await movementCountOf(productBId);
      const valued = await request(server())
        .post(transfersBase)
        .set('Authorization', `Bearer ${token}`)
        .send(transferPayload(valuedNumber, skuB, 2));

      expect(valued.status).toBe(400);
      expect(JSON.stringify(valued.body)).toMatch(/PCGE|no existe/i);
      await assertNoTrace(valuedNumber);
      expect(await movementCountOf(productBId)).toBe(movementsBefore);

      const originB = await balanceOf(fromId, productBId);
      expect(originB.stock).toBe(10);
      expect(originB.averageCost).toBe(10);
      expect(originB.value).toBe(100);
      const destinationB = await balanceOf(toId, productBId);
      expect(destinationB.stock).toBe(0);
      expect(destinationB.value).toBe(0);

      expect(await layerStockOf(fromId, productBId)).toEqual({
        count: 1,
        quantity: 10,
        unitCosts: [10],
      });
      expect((await layerStockOf(toId, productBId)).count).toBe(0);
    });
  },
);
