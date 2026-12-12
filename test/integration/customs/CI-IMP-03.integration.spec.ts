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
import {
  CUSTOMS_EVENT_PUBLISHER_PORT,
  type ICustomsEventPublisherPort,
} from '../../../src/modules/customs/domain/ports/customsEventPublisherPort';
import { ImportCostApprovedEvent } from '../../../src/modules/customs/domain/events/ImportCostApprovedEvent';

/**
 * `test/setup.ts` (configuración principal de Jest) fija `DATABASE_URL` a una
 * URL simulada; esta suite de integración necesita el PostgreSQL real de
 * pruebas. Se re-apunta dentro del propio spec para no tocar el helper.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-IMP-03 — Costeo aprobado → evento de dominio → Kardex Op. 18 / Tipo 50.
 *
 * Costura verificada: `ApproveLandedCostSheetUseCase` publica
 * `ImportCostApprovedEvent` en el publicador en proceso →
 * `ImportCostApprovedEventListener` → `ProcessImportCostOrderUseCase` →
 * `inventory_movements` / `inventory_balances` en PostgreSQL real.
 *
 * La idempotencia se prueba reejecutando el mismo evento y el mismo comando:
 * el stock no se duplica aunque el evento se entregue dos veces.
 */
describeWithDatabase('CI-IMP-03 · Costeo aprobado → evento → Kardex Op.18', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const shipmentsUrl = '/api/v1/customs/shipments';
  const declarationsUrl = '/api/v1/customs/declarations/wizard';
  const receiptsUrl = '/api/v1/customs/goods-receipt';
  const landedCostUrl = '/api/v1/customs/landed-cost';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);
  const num = (value: unknown) => Number(value);

  let shipmentSeq = 0;
  const nextShipmentNumber = () =>
    `EXP-${year}-${runSuffix}${++shipmentSeq}`;
  const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;
  const nextSku = () => `SKU-IMP03-${runSuffix}-${seq}`;

  const expensePayload = (
    shipmentId: string,
    invoiceSuffix: string,
  ) => ({
    shipment_id: shipmentId,
    supplier_ruc: '20123456789',
    supplier_name: 'Operador Logístico CI-IMP-03 S.A.C.',
    expense_concept: 'ALMACENAJE',
    invoice_serial_number: `F001-${Date.now().toString().slice(-6)}${invoiceSuffix}`,
    issue_date: new Date(Date.now() - 86_400_000).toISOString(),
    net_amount_pen: 200,
    igv_amount_pen: 36,
    total_amount_pen: 236,
    is_capitalizable: true,
    proration_method: 'VALOR_FOB',
  });

  /**
   * Deja un expediente listo para aprobar el costeo: arribo, DAM numerada,
   * acta de recepción conforme, gasto capitalizable y hoja calculada.
   */
  const prepareLandedCost = async (quantity = 10, fobUnit = 100) => {
    const shipmentNumber = nextShipmentNumber();

    const created = await http()
      .post(shipmentsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: shipmentNumber,
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
      })
      .expect(201);
    const shipmentId = created.body.id as string;

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'ARRIBO', event_timestamp: new Date().toISOString() })
      .expect(201);

    const dua = nextDua();
    const sku = nextSku();

    await http()
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        dua_number: dua,
        customs_agency_code: '118',
        regime_code: '10',
        numeration_date: new Date(Date.now() - 86_400_000).toISOString(),
        fob_value_usd: quantity * fobUnit,
        freight_value_usd: 100,
        insurance_value_usd: 20,
        exchange_rate: 3.8,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
        items: [
          {
            item_order: 1,
            product_code: sku,
            hs_code: '8471300000',
            commercial_description: 'Laptop industrial 14 pulgadas',
            quantity,
            unit_code: 'NIU',
            net_weight_kg: 10,
            gross_weight_kg: 12,
            fob_unit_usd: fobUnit,
          },
        ],
      })
      .expect(201);

    const declaration = await ctx.prisma.customsDeclaration.findFirstOrThrow({
      where: { company_id: companyId, dua_number: dua },
      include: { items: true },
    });
    expect(declaration.items).toHaveLength(1);

    // El wizard no permite vincular expedientes sin agente de aduanas asignado;
    // el vínculo DAM ↔ expediente se resuelve por persistencia directa.
    await ctx.prisma.customsDeclaration.update({
      where: { id: declaration.id },
      data: { shipment_id: shipmentId },
    });

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'LEVANTE', event_timestamp: new Date().toISOString() })
      .expect(201);

    await http()
      .post(receiptsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        receiptNumber: `REC-${year}-${runSuffix}${seq}`,
        declarationId: declaration.id,
        shipmentId,
        warehouseCode: 'ALM-01',
        responsibleName: 'Responsable Almacén CI-IMP-03',
        responsibleDni: '44556677',
        receptionType: 'TOTAL',
        observations: 'Recepción conforme para costeo',
        items: [
          {
            productCode: sku,
            commercialDescription: 'Laptop industrial 14 pulgadas',
            declaredQuantity: quantity,
            receivedQuantity: quantity,
            unitCode: 'NIU',
          },
        ],
      })
      .expect(201);

    await http()
      .post(`${landedCostUrl}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, String(seq)))
      .expect(201);

    await http()
      .post(`${landedCostUrl}/calculate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_id: shipmentId })
      .expect(200);

    return {
      shipmentId,
      shipmentNumber,
      dua,
      sku,
      declarationId: declaration.id,
      itemId: declaration.items[0].id,
      quantity,
    };
  };

  const approve = (shipmentId: string) =>
    http()
      .post(`${landedCostUrl}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipmentId,
        approvedByAccountant: true,
        notes: 'Costeo aprobado CI-IMP-03',
      });

  /** Movimientos de importación (Op. 18) de un SKU. */
  const importMovements = (sku: string) =>
    ctx.prisma.inventoryMovement.findMany({
      where: {
        company_id: companyId,
        operation_type_code: '18',
        product: { sku },
      },
      orderBy: { created_at: 'asc' },
    });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-imp-03');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-IMP-03-01 · aprobar la hoja publica el evento y el listener registra Op.18 / Tipo 50 en el Kardex', async () => {
    const fixture = await prepareLandedCost(10, 100);

    const approved = await approve(fixture.shipmentId).expect(200);
    expect(approved.body.sheet.status).toBe('DEFINITIVO');
    expect(approved.body.sheet.approved_by_accountant).toBe(true);
    expect(approved.body.costItemsCount).toBe(1);
    expect(String(approved.body.message)).toContain('Kardex');

    // El listener de inventario dejó el movimiento de importación.
    const movements = await importMovements(fixture.sku);
    expect(movements).toHaveLength(1);
    const movement = movements[0];

    expect(movement.operation_type_code).toBe('18'); // Importación (Tabla 12)
    expect(movement.document_type_code).toBe('50'); // DAM (Tabla 10)
    expect(movement.document_number).toBe(fixture.dua);
    expect(movement.direction).toBe('ENTRADA');
    expect(num(movement.quantity)).toBe(10);
    expect(movement.notes).toContain(fixture.dua);

    // El expediente se referencia por su número (clave de idempotencia real).
    expect(movement.source_reference_id).toBe(fixture.shipmentNumber);

    // Costo nacionalizado: el movimiento usa el costo unitario final del ítem.
    const item = await ctx.prisma.customsItem.findUniqueOrThrow({
      where: { id: fixture.itemId },
    });
    const unitCost = num(item.final_landed_cost_unit_pen);
    expect(unitCost).toBeGreaterThan(0);
    expect(num(movement.unit_cost)).toBeCloseTo(unitCost, 4);
    expect(num(movement.total_cost)).toBeCloseTo(
      Number((num(movement.quantity) * unitCost).toFixed(2)),
      2,
    );
    expect(num(movement.previous_stock)).toBe(0);
    expect(num(movement.resulting_stock)).toBe(10);

    // Saldo de inventario coherente con el movimiento (no duplicado).
    const product = await ctx.prisma.inventoryProduct.findFirstOrThrow({
      where: { company_id: companyId, sku: fixture.sku },
    });
    const balance = await ctx.prisma.inventoryBalance.findFirstOrThrow({
      where: {
        company_id: companyId,
        product_id: product.id,
        warehouse: { warehouse_code: 'ALM-01' },
      },
    });
    expect(num(balance.current_stock)).toBe(10);
    expect(num(balance.average_unit_cost)).toBeCloseTo(
      num(movement.resulting_unit_cost),
      4,
    );
    expect(num(balance.total_inventory_value)).toBeCloseTo(
      num(movement.resulting_total_value),
      2,
    );
    expect(await importMovements(fixture.sku)).toHaveLength(1);
  });

  it('CI-IMP-03-02 · IDEMPOTENCIA: reprocesar el mismo evento dos veces no duplica stock ni movimientos', async () => {
    const fixture = await prepareLandedCost(10, 100);
    await approve(fixture.shipmentId).expect(200);

    const movementsBefore = await importMovements(fixture.sku);
    expect(movementsBefore).toHaveLength(1);
    const movement = movementsBefore[0];

    const product = await ctx.prisma.inventoryProduct.findFirstOrThrow({
      where: { company_id: companyId, sku: fixture.sku },
    });
    const balanceBefore = await ctx.prisma.inventoryBalance.findFirstOrThrow({
      where: { company_id: companyId, product_id: product.id },
    });
    const layersBefore = await ctx.prisma.inventoryCostLayer.count({
      where: { company_id: companyId, product_id: product.id },
    });

    const command = {
      companyId,
      shipmentId: fixture.shipmentNumber,
      damNumber: fixture.dua,
      warehouseCode: 'ALM-01',
      items: [
        {
          sku: fixture.sku,
          description: 'Laptop industrial 14 pulgadas',
          receivedQuantity: num(movement.quantity),
          unitLandedCostPen: num(movement.unit_cost),
          destinationType: 'MERCADERIA' as const,
        },
      ],
    };

    // Reintento a nivel de caso de uso: detecta el movimiento ya registrado.
    const useCase = ctx.app.get(ProcessImportCostOrderUseCase);
    const firstRetry = await useCase.execute(command);
    expect(firstRetry.processedMovements).toBe(0);
    expect(firstRetry.alreadyProcessedCount).toBe(1);
    expect(firstRetry.itemsSummary).toHaveLength(1);
    expect(firstRetry.itemsSummary[0].resultingStock).toBe(
      num(movement.resulting_stock),
    );

    const secondRetry = await useCase.execute(command);
    expect(secondRetry.processedMovements).toBe(0);
    expect(secondRetry.alreadyProcessedCount).toBe(1);

    // Reentrega del MISMO evento de dominio por el publicador en proceso.
    const publisher = ctx.app.get<ICustomsEventPublisherPort>(
      CUSTOMS_EVENT_PUBLISHER_PORT,
    );
    const sheet = await ctx.prisma.landedCostSheet.findFirstOrThrow({
      where: { shipment_id: fixture.shipmentId },
    });
    const event = () =>
      new ImportCostApprovedEvent({
        companyId,
        landedCostSheetId: sheet.id,
        version: sheet.version,
        shipmentId: fixture.shipmentNumber,
        declarationId: fixture.declarationId,
        duaNumber: fixture.dua,
        warehouseCode: 'ALM-01',
        approvedAt: new Date(),
        totalCifPen: num(sheet.total_cif_pen),
        totalDutiesPen: num(sheet.total_duties_pen),
        totalLocalExpensesPen: num(sheet.total_local_expenses_pen),
        totalInventoryCostPen: num(sheet.total_inventory_cost_pen),
        costItems: [
          {
            productCode: fixture.sku,
            commercialDescription: 'Laptop industrial 14 pulgadas',
            quantity: num(movement.quantity),
            unitLandedCostPen: num(movement.unit_cost),
            totalLandedCostPen: num(movement.total_cost),
            destinationType: 'MERCADERIA',
          },
        ],
      });

    await publisher.publishCostApproved(event());
    await publisher.publishCostApproved(event());

    // Nada se duplicó: mismo movimiento, mismo saldo, misma capa de costo.
    const movementsAfter = await importMovements(fixture.sku);
    expect(movementsAfter).toHaveLength(1);
    expect(movementsAfter[0].id).toBe(movement.id);

    const balanceAfter = await ctx.prisma.inventoryBalance.findFirstOrThrow({
      where: { company_id: companyId, product_id: product.id },
    });
    expect(num(balanceAfter.current_stock)).toBe(num(balanceBefore.current_stock));
    expect(num(balanceAfter.total_inventory_value)).toBe(
      num(balanceBefore.total_inventory_value),
    );
    const layersAfter = await ctx.prisma.inventoryCostLayer.count({
      where: { company_id: companyId, product_id: product.id },
    });
    expect(layersAfter).toBe(layersBefore);
  });

  it('CI-IMP-03-03 · el ítem marcado ACTIVO_FIJO no ingresa al Kardex comercial al aprobar', async () => {
    const fixture = await prepareLandedCost(4, 250);

    // Clasificación contable del ítem antes de aprobar (NIC 16 vs NIC 2).
    await ctx.prisma.customsItem.update({
      where: { id: fixture.itemId },
      data: { destination_type: 'ACTIVO_FIJO' },
    });

    const approved = await approve(fixture.shipmentId).expect(200);
    expect(approved.body.sheet.status).toBe('DEFINITIVO');
    expect(approved.body.fixedAssetItemsCount).toBe(1);
    expect(approved.body.commercialItemsCount).toBe(0);

    // El listener descartó el activo fijo: sin movimiento ni saldo comercial.
    expect(await importMovements(fixture.sku)).toHaveLength(0);
    const product = await ctx.prisma.inventoryProduct.findFirst({
      where: { company_id: companyId, sku: fixture.sku },
    });
    expect(product).toBeNull();
  });
});
