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
 * CI-INV-05 — Saldo inicial Op. 16 atómico.
 *
 * Costura verificada: `InventoryOpeningService` → `$transaction` de Prisma →
 * PostgreSQL real. En una sola transacción deben quedar el movimiento 16, el
 * saldo, la capa de costo y el asiento de apertura; cualquier rechazo posterior
 * a una escritura (SKU inexistente, duplicado) debe revertir todo.
 *
 * Hallazgo: el control de duplicado usa la fecha de apertura
 * (`source_reference_id = OPENING-<almacén>-<fecha>-<sku>`), no el período:
 * dos aperturas del mismo período en días distintos sí se acumulan (comportamiento
 * ya cubierto por CF-INV-03-03). El caso "duplicado del mismo período" se
 * comprueba con la misma fecha y almacén.
 */
describeWithDatabase(
  'CI-INV-05 · Saldo inicial Op. 16 atómico (saldo + capa + asiento)',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;
    let warehouseId: string;

    const openingBase = '/api/v1/inventory/opening';
    const suffix = Date.now().toString().slice(-9);
    const skuA = `CIINV05A-${suffix}`.toUpperCase();
    const skuB = `CIINV05B-${suffix}`.toUpperCase();
    const skuC = `CIINV05C-${suffix}`.toUpperCase();
    const skuD = `CIINV05D-${suffix}`.toUpperCase();
    const skuE = `CIINV05E-${suffix}`.toUpperCase();
    const skuF = `CIINV05F-${suffix}`.toUpperCase();
    const skuG = `CIINV05G-${suffix}`.toUpperCase();

    let productAId: string;
    let productBId: string;
    let productCId: string;
    let productDId: string;
    let productEId: string;
    let productFId: string;
    let productGId: string;

    const server = () => ctx.app.getHttpServer() as App;

    const postOpening = (payload: Record<string, unknown>) =>
      request(server())
        .post(openingBase)
        .set('Authorization', `Bearer ${token}`)
        .send(payload);

    const createProduct = async (sku: string, description: string) => {
      const created = await request(server())
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          description,
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      return created.body.id as string;
    };

    const balanceRow = (productId: string) =>
      ctx.prisma.inventoryBalance.findUnique({
        where: {
          company_id_warehouse_id_product_id: {
            company_id: companyId,
            warehouse_id: warehouseId,
            product_id: productId,
          },
        },
      });

    const layerRows = (productId: string) =>
      ctx.prisma.inventoryCostLayer.findMany({
        where: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
        },
        orderBy: { entry_order: 'asc' },
      });

    const movementRows = (productId: string) =>
      ctx.prisma.inventoryMovement.findMany({
        where: { company_id: companyId, product_id: productId },
        orderBy: { created_at: 'asc' },
      });

    const openingPayload = (
      date: string,
      period: string,
      documentNumber: string,
      items: Array<{ sku: string; quantity: number; unitCost: number }>,
      extra: Record<string, unknown> = {},
    ) => ({
      openingDate: date,
      warehouseCode: 'ALM-01',
      period,
      openingReason: 'APORTE_CAPITAL',
      documentTypeCode: '00',
      documentSerial: 'SI',
      documentNumber,
      items,
      ...extra,
    });

    const expectNoTrace = async (productId: string) => {
      // El alta del producto ya crea un saldo en cero para ALM-01: lo que no
      // debe quedar es ninguna escritura de la apertura rechazada.
      const balance = await balanceRow(productId);
      if (balance) {
        expect(Number(balance.current_stock)).toBe(0);
        expect(Number(balance.total_inventory_value)).toBe(0);
        expect(balance.last_movement_at).toBeNull();
      }
      expect(await movementRows(productId)).toHaveLength(0);
      expect(await layerRows(productId)).toHaveLength(0);
    };

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-05');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      productAId = await createProduct(skuA, 'Producto apertura A CI-INV-05');
      productBId = await createProduct(skuB, 'Producto apertura B CI-INV-05');
      productCId = await createProduct(skuC, 'Producto apertura C CI-INV-05');
      productDId = await createProduct(skuD, 'Producto apertura D CI-INV-05');
      productEId = await createProduct(skuE, 'Producto apertura E CI-INV-05');
      productFId = await createProduct(skuF, 'Producto apertura F CI-INV-05');
      productGId = await createProduct(skuG, 'Producto apertura G CI-INV-05');

      const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: 'ALM-01' },
      });
      warehouseId = warehouse.id;
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-05-01 · una apertura deja movimiento 16, saldo, capa y asiento de apertura en una sola transacción', async () => {
      const opening = await postOpening(
        openingPayload('2026-03-05', '2026-03', 'CI-INV-05-OPE-01', [
          { sku: skuA, quantity: 10, unitCost: 5 },
          { sku: skuB, quantity: 3, unitCost: 7.5 },
        ]),
      ).expect(201);

      // Respuesta del caso de uso: 10 x 5 + 3 x 7.5 = 72.5.
      expect(opening.body.batchTotalValue).toBe(72.5);
      expect(opening.body.accountingEntryId).toBeTruthy();
      expect(opening.body.items).toHaveLength(2);

      const movementsA = await movementRows(productAId);
      const movementsB = await movementRows(productBId);
      expect(movementsA).toHaveLength(1);
      expect(movementsB).toHaveLength(1);
      expect(movementsA[0].operation_type_code).toBe('16');
      expect(movementsB[0].operation_type_code).toBe('16');
      expect(movementsA[0].source_module).toBe('MIGRATION');
      expect(movementsA[0].direction).toBe('ENTRADA');

      const balanceA = await balanceRow(productAId);
      const balanceB = await balanceRow(productBId);
      expect(Number(balanceA?.current_stock)).toBe(10);
      expect(Number(balanceA?.average_unit_cost)).toBe(5);
      expect(Number(balanceA?.total_inventory_value)).toBe(50);
      expect(Number(balanceB?.current_stock)).toBe(3);
      expect(Number(balanceB?.average_unit_cost)).toBe(7.5);
      expect(Number(balanceB?.total_inventory_value)).toBe(22.5);

      // La capa de costo nace en la misma transacción y apunta al movimiento 16.
      const layersA = await layerRows(productAId);
      const layersB = await layerRows(productBId);
      expect(layersA).toHaveLength(1);
      expect(layersB).toHaveLength(1);
      expect(Number(layersA[0].quantity_remaining)).toBe(10);
      expect(Number(layersA[0].unit_cost)).toBe(5);
      expect(layersA[0].source_movement_id).toBe(movementsA[0].id);
      expect(Number(layersB[0].quantity_remaining)).toBe(3);
      expect(Number(layersB[0].unit_cost)).toBe(7.5);
      expect(layersB[0].source_movement_id).toBe(movementsB[0].id);

      // El saldo persistido coincide con el resultado del movimiento (costura).
      expect(Number(balanceA?.total_inventory_value)).toBe(
        Number(movementsA[0].resulting_total_value),
      );
      expect(Number(balanceB?.total_inventory_value)).toBe(
        Number(movementsB[0].resulting_total_value),
      );

      // Asiento de apertura balanceado y ligado al mismo período/documento.
      const entry = await ctx.prisma.accountingEntry.findUniqueOrThrow({
        where: { id: opening.body.accountingEntryId },
        include: { lines: { orderBy: { line_order: 'asc' } } },
      });
      expect(entry.journal_code).toBe('APE');
      expect(entry.period).toBe('2026-03');
      expect(entry.source_module).toBe('INVENTORY');
      expect(entry.source_reference_id).toBe('OPENING-SI-CI-INV-05-OPE-01');
      expect(Number(entry.total_debit)).toBe(72.5);
      expect(Number(entry.total_credit)).toBe(72.5);
      expect(entry.is_balanced).toBe(true);
      expect(entry.lines).toHaveLength(2);
      expect(entry.lines.map((l) => l.account_code)).toEqual(['20111', '5011']);
      expect(Number(entry.lines[0].debit_amount)).toBe(72.5);
      expect(Number(entry.lines[1].credit_amount)).toBe(72.5);
    });

    it('CI-INV-05-02 · un SKU inexistente revierte el ítem válido ya escrito y no deja saldo, capa ni asiento parciales', async () => {
      const entryCountBefore = await ctx.prisma.accountingEntry.count({
        where: { company_id: companyId },
      });
      const movementsBefore = await ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId },
      });

      // El SKU válido va primero: el servicio alcanza a escribir su movimiento,
      // saldo y capa antes de tropezar con el SKU inexistente.
      const rejected = await postOpening(
        openingPayload('2026-06-01', '2026-06', 'CI-INV-05-OPE-02', [
          { sku: skuC, quantity: 5, unitCost: 2 },
          { sku: 'CI-INV-05-SKU-INEXISTENTE', quantity: 1, unitCost: 1 },
        ]),
      );
      expect(rejected.status).toBe(404);
      expect(JSON.stringify(rejected.body)).toMatch(/no encontrado/i);

      await expectNoTrace(productCId);

      // Nada más cambió: ni movimientos, ni asientos contables parciales.
      expect(
        await ctx.prisma.inventoryMovement.count({ where: { company_id: companyId } }),
      ).toBe(movementsBefore);
      expect(
        await ctx.prisma.accountingEntry.count({ where: { company_id: companyId } }),
      ).toBe(entryCountBefore);

      // La apertura válida del escenario 01 sigue intacta.
      expect(Number((await balanceRow(productAId))?.current_stock)).toBe(10);
    });

    it('CI-INV-05-03 · cantidad cero y duplicado de la misma fecha/almacén no dejan saldo ni capas parciales', async () => {
      // Cantidad 0: la validación del DTO rechaza el lote completo antes de abrir
      // la transacción; aun así se incluye un ítem válido para probar que nada
      // se escribe de forma parcial.
      const zeroQuantity = await postOpening(
        openingPayload('2026-06-02', '2026-06', 'CI-INV-05-OPE-03', [
          { sku: skuD, quantity: 1, unitCost: 1 },
          { sku: skuE, quantity: 0, unitCost: 1 },
        ]),
      );
      expect(zeroQuantity.status).toBe(400);
      await expectNoTrace(productDId);
      await expectNoTrace(productEId);

      // Primera apertura válida de F el 2026-04-03.
      await postOpening(
        openingPayload('2026-04-03', '2026-04', 'CI-INV-05-OPE-04', [
          { sku: skuF, quantity: 4, unitCost: 2 },
        ]),
      ).expect(201);
      expect(Number((await balanceRow(productFId))?.current_stock)).toBe(4);
      expect(await layerRows(productFId)).toHaveLength(1);

      const movementsBefore = await ctx.prisma.inventoryMovement.count({
        where: { company_id: companyId },
      });

      // Segundo lote: G es válido y se escribe primero; F repite la misma fecha
      // y almacén (duplicado del mismo período). El conflicto revierte G.
      const duplicated = await postOpening(
        openingPayload('2026-04-03', '2026-04', 'CI-INV-05-OPE-05', [
          { sku: skuG, quantity: 5, unitCost: 3 },
          { sku: skuF, quantity: 4, unitCost: 2 },
        ]),
      );
      expect(duplicated.status).toBe(409);
      expect(JSON.stringify(duplicated.body)).toMatch(/Ya existe un saldo inicial/i);

      await expectNoTrace(productGId);

      // F conserva exactamente la primera apertura (4 u a S/ 2.00).
      expect(await movementRows(productFId)).toHaveLength(1);
      expect(await layerRows(productFId)).toHaveLength(1);
      const balanceF = await balanceRow(productFId);
      expect(Number(balanceF?.current_stock)).toBe(4);
      expect(Number(balanceF?.average_unit_cost)).toBe(2);
      expect(Number(balanceF?.total_inventory_value)).toBe(8);

      expect(
        await ctx.prisma.inventoryMovement.count({ where: { company_id: companyId } }),
      ).toBe(movementsBefore);
    });
  },
);
