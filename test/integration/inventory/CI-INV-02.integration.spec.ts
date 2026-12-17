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
 * CI-INV-02 — Concurrencia sobre el mismo SKU/almacén.
 *
 * Dos salidas HTTP simultáneas deben serializarse en la costura de persistencia
 * (bloqueo por almacén + FOR UPDATE sobre el saldo). Nunca se admite stock
 * negativo ni una actualización perdida: si entre ambas exceden lo disponible,
 * exactamente una falla; si caben, ambas se aplican sobre estados sucesivos.
 */
describeWithDatabase(
  'CI-INV-02 · Concurrencia de salidas sobre el mismo SKU',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;
    let productId: string;
    let warehouseId: string;

    const sku = `CIINV02-${Date.now().toString().slice(-9)}`.toUpperCase();
    const movementsBase = '/api/v1/inventory/movements';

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
      });

    const exit = (revision: string, quantity: number) =>
      request(server())
        .post(movementsBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          direction: 'SALIDA',
          operation_type_code: '01',
          quantity,
          source_reference_id: `CI-INV-02-${revision}-${sku}`,
          notes: `Salida concurrente ${revision}`,
        });

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-02');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      const product = await request(server())
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          description: 'Producto integración CI-INV-02',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productId = product.body.id;

      const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: 'ALM-01' },
      });
      warehouseId = warehouse.id;

      // Saldo inicial real de 100 u a S/ 10.00 (una sola capa).
      await request(server())
        .post('/api/v1/inventory/opening')
        .set('Authorization', `Bearer ${token}`)
        .send({
          openingDate: '2026-04-01',
          warehouseCode: 'ALM-01',
          period: '2026-04',
          openingReason: 'APORTE_CAPITAL',
          documentTypeCode: '00',
          documentSerial: 'SI',
          documentNumber: `CI-INV-02-${sku}`,
          generateAccountingEntry: false,
          items: [{ sku, quantity: 100, unitCost: 10 }],
        })
        .expect(201);
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-02-01 · dos salidas simultáneas que exceden el disponible: una falla y el stock no queda negativo', async () => {
      // 60 + 60 = 120 > 100: solo una puede confirmarse.
      const [first, second] = await Promise.all([
        exit('A', 60),
        exit('B', 60),
      ]);

      const statuses = [first.status, second.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 400]);

      const rejected = first.status === 400 ? first : second;
      expect(JSON.stringify(rejected.body)).toMatch(
        /Stock insuficiente|Capas de costo insuficientes/i,
      );

      const balance = await balanceRow();
      expect(Number(balance.current_stock)).toBe(40);
      expect(Number(balance.current_stock)).toBeGreaterThanOrEqual(0);
      expect(Number(balance.average_unit_cost)).toBe(10);
      expect(Number(balance.total_inventory_value)).toBe(400);

      const remainingLayers = await layers();
      const layerStock = remainingLayers.reduce(
        (sum, layer) => sum + Number(layer.quantity_remaining),
        0,
      );
      expect(layerStock).toBe(40);
      expect(layerStock).toBe(Number(balance.current_stock));

      // La apertura + una única salida confirmada.
      expect(
        await ctx.prisma.inventoryMovement.count({
          where: { company_id: companyId, product_id: productId },
        }),
      ).toBe(2);
    });

    it('CI-INV-02-02 · dos salidas simultáneas que caben se serializan sin actualización perdida', async () => {
      // Hay 40: 15 + 20 = 35 caben. Si hubiera lectura/escritura perdida, el
      // saldo final sería 25 o 20 en vez de 5.
      const [first, second] = await Promise.all([
        exit('C', 15),
        exit('D', 20),
      ]);

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      // Serialización observable: si C (15) entra primero los saldos son [5, 25];
      // si D (20) entra primero los saldos son [5, 20]. Con pérdida de actualización
      // ambas respuestas partirían de 40 y el saldo final no sería 5.
      const resultingStocks = [
        Number(first.body.resultingStock),
        Number(second.body.resultingStock),
      ].sort((a, b) => a - b);
      expect([[5, 20], [5, 25]]).toContainEqual(resultingStocks);

      const balance = await balanceRow();
      expect(Number(balance.current_stock)).toBe(5);
      expect(Number(balance.average_unit_cost)).toBe(10);
      expect(Number(balance.total_inventory_value)).toBe(50);

      const remainingLayers = await layers();
      const layerStock = remainingLayers.reduce(
        (sum, layer) => sum + Number(layer.quantity_remaining),
        0,
      );
      expect(layerStock).toBe(5);
      expect(layerStock).toBe(Number(balance.current_stock));

      // Apertura + 3 salidas confirmadas (una del caso anterior, dos de este).
      expect(
        await ctx.prisma.inventoryMovement.count({
          where: { company_id: companyId, product_id: productId },
        }),
      ).toBe(4);
    });
  },
);
