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
 * CF-IMP-12 — Costeo Landed Cost NIC 2 (CU-IMP-12).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`). El expediente, la DAM,
 * el acta de recepción y los gastos locales se crean con la propia API; solo se
 * usa Prisma para vincular la DAM al expediente (el wizard no exige vínculo).
 */
describeWithDatabase('CF-IMP-12 · Costeo Landed Cost NIC 2', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/customs/landed-cost';
  const shipmentsUrl = '/api/v1/customs/shipments';
  const declarationsUrl = '/api/v1/customs/declarations/wizard';
  const receiptsUrl = '/api/v1/customs/goods-receipt';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;
  const nextShipmentNumber = () =>
    `EXP-${year}-${Date.now().toString().slice(-5)}${seq % 10}`;

  const createShipment = async (): Promise<string> => {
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

    const shipmentId = created.body.id as string;

    // El arribo es el hito que habilita el levante y deja el expediente elegible.
    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'ARRIBO', event_timestamp: new Date().toISOString() })
      .expect(201);

    return shipmentId;
  };

  /**
   * Numera la DAM con el wizard y la vincula al expediente por Prisma.
   * Se evita enviar `shipment_id` al wizard porque exige un agente de aduanas
   * asignado, dato que no aporta al caso de costeo.
   */
  const createDeclaration = async (
    shipmentId: string,
    quantity = 10,
    fobUnit = 100,
  ): Promise<{ declarationId: string; productCode: string }> => {
    const duaNumber = nextDua();
    const productCode = `SKU-IMP-12-${runSuffix}-${seq}`;

    await http()
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        dua_number: duaNumber,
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
            product_code: productCode,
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

    const declaration = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber },
    });
    expect(declaration).not.toBeNull();

    await ctx.prisma.customsDeclaration.update({
      where: { id: declaration!.id },
      data: { shipment_id: shipmentId },
    });

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'LEVANTE', event_timestamp: new Date().toISOString() })
      .expect(201);

    return { declarationId: declaration!.id, productCode };
  };

  const createReceipt = async (
    shipmentId: string,
    declarationId: string,
    productCode: string,
    quantity = 10,
  ): Promise<void> => {
    await http()
      .post(receiptsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        receiptNumber: `REC-IMP12-${Date.now().toString().slice(-9)}`,
        declarationId,
        shipmentId,
        warehouseCode: 'ALM-01',
        responsibleName: 'Responsable Almacén Functional',
        responsibleDni: '44556677',
        receptionType: 'TOTAL',
        observations: 'Recepción conforme para costeo',
        items: [
          {
            productCode,
            commercialDescription: 'Laptop industrial 14 pulgadas',
            declaredQuantity: quantity,
            receivedQuantity: quantity,
            unitCode: 'NIU',
          },
        ],
      })
      .expect(201);
  };

  const expensePayload = (shipmentId: string, overrides: Record<string, unknown> = {}) => ({
    shipment_id: shipmentId,
    supplier_ruc: '20123456789',
    supplier_name: 'Operador Logístico Functional S.A.C.',
    expense_concept: 'ALMACENAJE',
    invoice_serial_number: `F001-${Date.now().toString().slice(-8)}`,
    issue_date: new Date(Date.now() - 86_400_000).toISOString(),
    net_amount_pen: 200,
    igv_amount_pen: 36,
    total_amount_pen: 236,
    is_capitalizable: true,
    proration_method: 'VALOR_FOB',
    ...overrides,
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'landed-cost');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-12-01 · registra gastos, prorratea el costo NIC 2, aprueba la hoja e ingresa al Kardex', async () => {
    const shipmentId = await createShipment();
    const { declarationId, productCode } = await createDeclaration(shipmentId);
    await createReceipt(shipmentId, declarationId, productCode);

    const capitalizable = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, { expense_concept: 'ALMACENAJE' }))
      .expect(201);

    expect(capitalizable.body.expense_concept).toBe('ALMACENAJE');
    expect(capitalizable.body.is_capitalizable).toBe(true);
    expect(Number(capitalizable.body.net_amount_pen)).toBe(200);
    expect(Number(capitalizable.body.total_amount_pen)).toBe(236);

    // Gastos no capitalizables no deben entrar al costo de inventario (NIC 2).
    await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(
        expensePayload(shipmentId, {
          expense_concept: 'SERVICIO_ADMINISTRATIVO',
          invoice_serial_number: `F002-${Date.now().toString().slice(-8)}`,
          net_amount_pen: 100,
          igv_amount_pen: 18,
          total_amount_pen: 118,
          is_capitalizable: false,
        }),
      )
      .expect(201);

    const expenses = await http()
      .get(`${base}/expenses/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(expenses.body).toHaveLength(2);

    const calculated = await http()
      .post(`${base}/calculate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_id: shipmentId })
      .expect(200);

    expect(calculated.body.status).toBe('PROVISIONAL');
    expect(calculated.body.approved_by_accountant).toBe(false);
    expect(Number(calculated.body.total_local_expenses_pen)).toBe(200);
    expect(calculated.body.series_breakdown).toHaveLength(1);
    expect(Number(calculated.body.total_inventory_cost_pen)).toBeCloseTo(
      Number(calculated.body.total_cif_pen) +
        Number(calculated.body.total_duties_pen) +
        200,
      2,
    );
    expect(
      Number(calculated.body.series_breakdown[0].final_landed_cost_unit_pen),
    ).toBeGreaterThan(0);

    const sheet = await http()
      .get(`${base}/sheet/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(sheet.body.id).toBe(calculated.body.id);
    expect(sheet.body.series_breakdown).toHaveLength(1);

    const approved = await http()
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipmentId,
        approvedByAccountant: true,
        notes: 'Costeo aprobado por Contabilidad Functional',
      })
      .expect(200);

    expect(String(approved.body.message)).toContain('Kardex');
    expect(approved.body.sheet.status).toBe('DEFINITIVO');
    expect(approved.body.sheet.approved_by_accountant).toBe(true);
    expect(approved.body.costItemsCount).toBe(1);
    expect(approved.body.warehouseCode).toBe('ALM-01');

    const storedShipment = await ctx.prisma.customsShipment.findUnique({
      where: { id: shipmentId },
    });
    expect(storedShipment?.status).toBe('COSTEADO');

    const storedItem = await ctx.prisma.customsItem.findFirst({
      where: { declaration_id: declarationId },
    });
    expect(Number(storedItem?.final_landed_cost_unit_pen)).toBeGreaterThan(0);
    expect(Number(storedItem?.allocated_local_cost_pen)).toBe(200);

    const eligible = await http()
      .get(`${base}/eligible-shipments`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const eligibleRow = (eligible.body as Array<any>).find(
      (row) => row.id === shipmentId,
    );
    expect(eligibleRow).toBeTruthy();
    expect(eligibleRow.status).toBe('COSTEADO');
    expect(eligibleRow.landed_cost_sheet.status).toBe('DEFINITIVO');
  });

  it('CF-IMP-12-02 · valida el expediente, el RUC, el IGV y la factura duplicada antes de costear', async () => {
    const shipmentId = await createShipment();

    // Sin DAM no hay ítems que prorratear.
    const withoutDeclaration = await http()
      .post(`${base}/calculate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_id: shipmentId });
    expect(withoutDeclaration.status).toBe(400);

    const unknownShipment = await http()
      .post(`${base}/calculate`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_id: 'expediente-inexistente' });
    expect(unknownShipment.status).toBe(404);

    const invalidRuc = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, { supplier_ruc: '123' }));
    expect(invalidRuc.status).toBe(400);

    const futureInvoice = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(
        expensePayload(shipmentId, {
          issue_date: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        }),
      );
    expect(futureInvoice.status).toBe(400);

    const excessiveIgv = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, { net_amount_pen: 100, igv_amount_pen: 50 }));
    expect(excessiveIgv.status).toBe(400);

    const unknownShipmentExpense = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload('expediente-inexistente'));
    expect(unknownShipmentExpense.status).toBe(404);

    const { declarationId, productCode } = await createDeclaration(shipmentId);
    await createReceipt(shipmentId, declarationId, productCode);

    const serial = `F010-${Date.now().toString().slice(-8)}`;
    await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, { invoice_serial_number: serial }))
      .expect(201);

    const duplicated = await http()
      .post(`${base}/expenses`)
      .set('Authorization', `Bearer ${token}`)
      .send(expensePayload(shipmentId, { invoice_serial_number: serial }));
    expect(duplicated.status).toBe(400);

    const expensesWithoutShipment = await http()
      .get(`${base}/expenses/expediente-inexistente`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(expensesWithoutShipment.body).toHaveLength(0);
  });

  it('CF-IMP-12-03 · exige el acta de recepción antes de aprobar y bloquea la doble aprobación', async () => {
    const shipmentId = await createShipment();
    const { declarationId, productCode } = await createDeclaration(shipmentId);

    // Sin acta de recepción el costeo puede calcularse, pero no aprobarse.
    const withoutReceipt = await http()
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId, approvedByAccountant: true });
    expect(withoutReceipt.status).toBe(400);
    expect(String(withoutReceipt.body.message)).toContain('Acta de Recepción');

    const pendingShipment = await ctx.prisma.customsShipment.findUnique({
      where: { id: shipmentId },
    });
    expect(pendingShipment?.status).not.toBe('COSTEADO');

    await createReceipt(shipmentId, declarationId, productCode);

    const approved = await http()
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId, approvedByAccountant: true })
      .expect(200);
    expect(approved.body.sheet.status).toBe('DEFINITIVO');

    const approvedAgain = await http()
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId, approvedByAccountant: true });
    expect(approvedAgain.status).toBe(400);

    const unknownShipment = await http()
      .post(`${base}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId: 'expediente-inexistente' });
    expect(unknownShipment.status).toBe(404);

    const noCompany = await http()
      .get(`${base}/eligible-shipments`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(noCompany.status).toBeGreaterThanOrEqual(400);
  });
});
