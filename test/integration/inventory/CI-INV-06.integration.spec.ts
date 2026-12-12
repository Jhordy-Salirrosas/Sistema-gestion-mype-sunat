import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';
import { ProcessImportCostOrderUseCase } from '../../../src/modules/inventory/application/use-cases/processImportCostOrderUseCase';
import { ImportCostApprovedEvent } from '../../../src/modules/customs/domain/events/ImportCostApprovedEvent';
import {
  CUSTOMS_EVENT_PUBLISHER_PORT,
  type ICustomsEventPublisherPort,
} from '../../../src/modules/customs/domain/ports/customsEventPublisherPort';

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
 * CI-INV-06 — Ingreso por importación Op. 18 / DUA tipo 50 idempotente.
 *
 * Costura verificada: aprobación del costeo aduanero → `ImportCostApprovedEvent`
 * → `ImportCostApprovedEventListener` → `ProcessImportCostOrderUseCase` →
 * repositorios Prisma → PostgreSQL real. Se comprueba que la aprobación genera
 * exactamente UN movimiento 18 / documento 50 con saldo y capa coherentes, y
 * que volver a publicar el mismo evento (o reejecutar el caso de uso) no
 * duplica stock, capas ni movimientos.
 *
 * Hallazgo conocido (CF-INV-11): el asiento de nacionalización puede fallar si
 * el catálogo PCGE no tiene la cuenta de aranceles; el listener lo registra y
 * no bloquea el Kardex. Esta suite verifica el resultado de inventario.
 */
describeWithDatabase(
  'CI-INV-06 · Ingreso por importación Op. 18 idempotente',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let token: string;

    const stocksBase = '/api/v1/inventory/stocks/products';
    const landedBase = '/api/v1/customs/landed-cost';
    const shipmentsUrl = '/api/v1/customs/shipments';
    const declarationsUrl = '/api/v1/customs/declarations/wizard';
    const receiptsUrl = '/api/v1/customs/goods-receipt';

    const year = new Date().getFullYear();
    const runSuffix = Date.now().toString().slice(-5);
    const seedSku = `CIINV06-SEED-${Date.now().toString().slice(-9)}`.toUpperCase();

    let seq = 0;
    let shipmentId: string;
    let shipmentNumber: string;
    let declarationId: string;
    let duaNumber: string;
    let importSku: string;
    let importProductId: string;
    let importWarehouseId: string;
    let movementId: string;
    let unitLandedCost: number;
    let totalLandedCost: number;
    const receivedQuantity = 8;

    const server = () => ctx.app.getHttpServer() as App;
    const http = () => request(server());

    const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;
    const nextShipmentNumber = () =>
      `EXP-${year}-${Date.now().toString().slice(-5)}${seq % 10}`;

    const createShipment = async () => {
      const created = await http()
        .post(shipmentsUrl)
        .set('Authorization', `Bearer ${token}`)
        .send({
          shipment_number: nextShipmentNumber(),
          incoterm: 'FOB',
          currency_code: 'USD',
          transport_mode: 'MARITIMO',
          origin_country_code: 'CN',
          destination_customs: '118',
        })
        .expect(201);

      const id = created.body.id as string;

      await http()
        .post(`${shipmentsUrl}/${id}/events`)
        .set('Authorization', `Bearer ${token}`)
        .send({ event_type: 'ARRIBO', event_timestamp: new Date().toISOString() })
        .expect(201);

      return { id, shipment_number: created.body.shipment_number as string };
    };

    const createDeclaration = async (targetShipmentId: string) => {
      const dua = nextDua();
      const productCode = `SKU-CIINV06-${runSuffix}-${seq}`;

      await http()
        .post(declarationsUrl)
        .set('Authorization', `Bearer ${token}`)
        .send({
          dua_number: dua,
          customs_agency_code: '118',
          regime_code: '10',
          numeration_date: new Date(Date.now() - 86_400_000).toISOString(),
          fob_value_usd: receivedQuantity * 100,
          freight_value_usd: 100,
          insurance_value_usd: 20,
          exchange_rate: 3.8,
          ad_valorem_rate: 6,
          perception_rate: 3.5,
          items: [
            {
              item_order: 1,
              product_code: productCode,
              hs_code: '8471300000',
              commercial_description: 'Laptop industrial para importación CI-INV-06',
              quantity: receivedQuantity,
              unit_code: 'NIU',
              net_weight_kg: 10,
              gross_weight_kg: 12,
              fob_unit_usd: 100,
            },
          ],
        })
        .expect(201);

      const declaration = await ctx.prisma.customsDeclaration.findFirst({
        where: { company_id: companyId, dua_number: dua },
      });
      expect(declaration).not.toBeNull();

      await ctx.prisma.customsDeclaration.update({
        where: { id: declaration!.id },
        data: { shipment_id: targetShipmentId },
      });

      await http()
        .post(`${shipmentsUrl}/${targetShipmentId}/events`)
        .set('Authorization', `Bearer ${token}`)
        .send({ event_type: 'LEVANTE', event_timestamp: new Date().toISOString() })
        .expect(201);

      return { declarationId: declaration!.id, productCode, dua };
    };

    const createReceipt = async (
      targetShipmentId: string,
      targetDeclarationId: string,
      productCode: string,
    ) => {
      await http()
        .post(receiptsUrl)
        .set('Authorization', `Bearer ${token}`)
        .send({
          receiptNumber: `REC-CIINV06-${Date.now().toString().slice(-9)}`,
          declarationId: targetDeclarationId,
          shipmentId: targetShipmentId,
          warehouseCode: 'ALM-01',
          responsibleName: 'Responsable Almacén CI-INV-06',
          responsibleDni: '44556677',
          receptionType: 'TOTAL',
          observations: 'Recepción conforme para el ingreso Op. 18',
          items: [
            {
              productCode,
              commercialDescription: 'Laptop industrial para importación CI-INV-06',
              declaredQuantity: receivedQuantity,
              receivedQuantity,
              unitCode: 'NIU',
            },
          ],
        })
        .expect(201);
    };

    const balanceOf = async () => {
      const row = await ctx.prisma.inventoryBalance.findUnique({
        where: {
          company_id_warehouse_id_product_id: {
            company_id: companyId,
            warehouse_id: importWarehouseId,
            product_id: importProductId,
          },
        },
      });
      return {
        stock: Number(row?.current_stock ?? 0),
        averageCost: Number(row?.average_unit_cost ?? 0),
        value: Number(row?.total_inventory_value ?? 0),
      };
    };

    const layersOf = () =>
      ctx.prisma.inventoryCostLayer.findMany({
        where: {
          company_id: companyId,
          warehouse_id: importWarehouseId,
          product_id: importProductId,
        },
        orderBy: { entry_order: 'asc' },
      });

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-06');
      companyId = company.id;
      token = ctx.tokenFor(companyId);

      // Producto nacional solo para que la API cree el almacén ALM-01; el
      // producto de importación lo crea el listener a partir del SKU de la DAM.
      await http()
        .post(stocksBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku: seedSku,
          description: 'Producto semilla CI-INV-06',
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
    }, 60_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-06-01 · aprobar el costeo genera un único movimiento Op. 18 / documento 50 con el stock correcto', async () => {
      const shipment = await createShipment();
      shipmentId = shipment.id;
      shipmentNumber = shipment.shipment_number;

      const declaration = await createDeclaration(shipmentId);
      declarationId = declaration.declarationId;
      duaNumber = declaration.dua;
      importSku = declaration.productCode;

      await createReceipt(shipmentId, declarationId, importSku);

      await http()
        .post(`${landedBase}/expenses`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          shipment_id: shipmentId,
          supplier_ruc: '20123456786',
          supplier_name: 'Operador Logístico CI-INV-06 S.A.C.',
          expense_concept: 'ALMACENAJE',
          invoice_serial_number: `F012-${Date.now().toString().slice(-8)}`,
          issue_date: new Date(Date.now() - 86_400_000).toISOString(),
          net_amount_pen: 200,
          igv_amount_pen: 36,
          total_amount_pen: 236,
          is_capitalizable: true,
          proration_method: 'VALOR_FOB',
        })
        .expect(201);

      const calculated = await http()
        .post(`${landedBase}/calculate`)
        .set('Authorization', `Bearer ${token}`)
        .send({ shipment_id: shipmentId })
        .expect(200);
      expect(calculated.body.series_breakdown).toHaveLength(1);
      expect(
        Number(calculated.body.series_breakdown[0].final_landed_cost_unit_pen),
      ).toBeGreaterThan(0);

      const approved = await http()
        .post(`${landedBase}/approve`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          shipmentId,
          approvedByAccountant: true,
          notes: 'Costeo aprobado CI-INV-06',
        })
        .expect(200);
      expect(String(approved.body.message)).toContain('Kardex');
      expect(approved.body.sheet.status).toBe('DEFINITIVO');
      expect(approved.body.costItemsCount).toBe(1);
      expect(approved.body.warehouseCode).toBe('ALM-01');

      // Exactamente un movimiento Op. 18 / documento 50 (DAM) para el producto.
      const movements = await ctx.prisma.inventoryMovement.findMany({
        where: { company_id: companyId, operation_type_code: '18' },
        include: { product: true },
      });
      expect(movements).toHaveLength(1);
      const movement = movements[0];
      movementId = movement.id;
      importProductId = movement.product_id;
      importWarehouseId = movement.warehouse_id;
      unitLandedCost = Number(movement.unit_cost);
      totalLandedCost = Number(movement.total_cost);

      expect(movement.product.sku).toBe(importSku);
      expect(movement.direction).toBe('ENTRADA');
      expect(movement.document_type_code).toBe('50');
      expect(movement.document_number).toBe(duaNumber);
      expect(Number(movement.quantity)).toBe(receivedQuantity);
      expect(unitLandedCost).toBeGreaterThan(0);
      expect(Number(movement.resulting_stock)).toBe(receivedQuantity);
      expect(movement.source_reference_id).toBe(shipmentNumber);
      expect(String(movement.notes)).toMatch(new RegExp(`DAM\\s+${duaNumber}`));

      // Saldo y capa de costo en el almacén del acta de recepción.
      const balance = await balanceOf();
      expect(balance.stock).toBe(receivedQuantity);
      expect(balance.averageCost).toBeCloseTo(unitLandedCost, 4);
      expect(balance.value).toBeCloseTo(Number(movement.resulting_total_value), 2);

      const layers = await layersOf();
      expect(layers).toHaveLength(1);
      expect(Number(layers[0].quantity_remaining)).toBe(receivedQuantity);
      expect(Number(layers[0].unit_cost)).toBeCloseTo(unitLandedCost, 4);
      expect(layers[0].source_movement_id).toBe(movementId);
    });

    it('CI-INV-06-02 · reprocesar el mismo evento (y reejecutar el caso de uso) no duplica stock, capas ni movimientos', async () => {
      const movementBefore = await ctx.prisma.inventoryMovement.findUniqueOrThrow({
        where: { id: movementId },
      });
      const balanceBefore = await balanceOf();
      const layersBefore = await layersOf();
      const movementCountBefore = await ctx.prisma.inventoryMovement.count({
        where: {
          company_id: companyId,
          product_id: importProductId,
          operation_type_code: '18',
        },
      });

      const sheet = await ctx.prisma.landedCostSheet.findUniqueOrThrow({
        where: { shipment_id: shipmentId },
      });

      // 1) Reenvío del evento original: el listener vuelve a ejecutar el caso
      //    de uso con el mismo shipmentId/SKU, que es la clave de idempotencia.
      const publisher = ctx.app.get<ICustomsEventPublisherPort>(
        CUSTOMS_EVENT_PUBLISHER_PORT,
      );
      await publisher.publishCostApproved(
        new ImportCostApprovedEvent({
          companyId,
          landedCostSheetId: sheet.id,
          version: sheet.version,
          shipmentId: shipmentNumber,
          declarationId,
          duaNumber,
          warehouseCode: 'ALM-01',
          approvedAt: new Date(),
          totalCifPen: Number(sheet.total_cif_pen),
          totalDutiesPen: Number(sheet.total_duties_pen),
          totalLocalExpensesPen: Number(sheet.total_local_expenses_pen),
          totalInventoryCostPen: Number(sheet.total_inventory_cost_pen),
          costItems: [
            {
              productCode: importSku,
              commercialDescription: 'Laptop industrial para importación CI-INV-06',
              quantity: receivedQuantity,
              unitLandedCostPen: unitLandedCost,
              totalLandedCostPen: totalLandedCost,
              destinationType: 'MERCADERIA',
            },
          ],
        }),
      );

      // 2) Reejecución directa del caso de uso con el mismo comando: reporta el
      //    ítem como ya procesado y devuelve el saldo existente.
      const useCase = ctx.app.get(ProcessImportCostOrderUseCase);
      const reprocessed = await useCase.execute({
        companyId,
        shipmentId: shipmentNumber,
        damNumber: duaNumber,
        warehouseCode: 'ALM-01',
        items: [
          {
            sku: importSku,
            description: 'Laptop industrial para importación CI-INV-06',
            receivedQuantity,
            unitLandedCostPen: unitLandedCost,
            destinationType: 'MERCADERIA',
          },
        ],
      });

      expect(reprocessed.processedMovements).toBe(0);
      expect(reprocessed.alreadyProcessedCount).toBe(1);
      expect(reprocessed.skippedFixedAssets).toBe(0);
      expect(reprocessed.itemsSummary).toHaveLength(1);
      expect(reprocessed.itemsSummary[0].sku).toBe(importSku);
      expect(reprocessed.itemsSummary[0].resultingStock).toBe(receivedQuantity);
      expect(reprocessed.itemsSummary[0].unitCost).toBeCloseTo(unitLandedCost, 4);

      // Sin movimientos, capas ni stock adicionales: sigue exactamente igual.
      const movementCountAfter = await ctx.prisma.inventoryMovement.count({
        where: {
          company_id: companyId,
          product_id: importProductId,
          operation_type_code: '18',
        },
      });
      expect(movementCountAfter).toBe(movementCountBefore);
      expect(movementCountAfter).toBe(1);

      const movementAfter = await ctx.prisma.inventoryMovement.findUniqueOrThrow({
        where: { id: movementId },
      });
      expect(Number(movementAfter.quantity)).toBe(Number(movementBefore.quantity));
      expect(Number(movementAfter.resulting_stock)).toBe(
        Number(movementBefore.resulting_stock),
      );

      const balanceAfter = await balanceOf();
      expect(balanceAfter.stock).toBe(receivedQuantity);
      expect(balanceAfter.value).toBeCloseTo(balanceBefore.value, 2);

      const layersAfter = await layersOf();
      expect(layersAfter).toHaveLength(layersBefore.length);
      expect(layersAfter).toHaveLength(1);
      expect(Number(layersAfter[0].quantity_remaining)).toBe(receivedQuantity);
      expect(layersAfter[0].id).toBe(layersBefore[0].id);
    });
  },
);
