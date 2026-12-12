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
 * CF-IMP-13 — Ajustar Costo Tardío (CU-IMP-13).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`). El expediente se crea
 * con la API; la hoja de costos previa se siembra con Prisma porque el caso de
 * uso solo necesita que exista (el flujo completo de costeo está en CF-IMP-12).
 */
describeWithDatabase('CF-IMP-13 · Ajustar Costo Tardío', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/customs/landed-cost';
  const shipmentsUrl = '/api/v1/customs/shipments';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);
  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const createShipment = async (): Promise<string> => {
    const created = await http()
      .post(shipmentsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: `EXP-${year}-${Date.now().toString().slice(-5)}${seq++}`,
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
      })
      .expect(201);
    return created.body.id as string;
  };

  const seedSheet = async (shipmentId: string) => {
    return ctx.prisma.landedCostSheet.create({
      data: {
        company_id: companyId,
        shipment_id: shipmentId,
        total_cif_pen: 4256,
        total_duties_pen: 255.36,
        total_local_expenses_pen: 200,
        total_inventory_cost_pen: 4711.36,
        status: 'DEFINITIVO',
        approved_by_accountant: true,
        approved_at: new Date(),
      },
    });
  };

  const lateCostPayload = (
    shipmentId: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    shipmentId,
    supplierRuc: '20556677889',
    supplierName: 'Naviera Functional S.A.C.',
    expenseConcept: 'DEMURRAGE',
    invoiceSerialNumber: `F100-${Date.now().toString().slice(-8)}`,
    issueDate: new Date(Date.now() - 86_400_000).toISOString(),
    netAmountPen: 350,
    igvAmountPen: 63,
    totalAmountPen: 413,
    isCapitalizable: true,
    prorationMethod: 'VALOR_FOB',
    adjustmentJustification: 'Factura de sobreestadía recibida después del cierre del costeo',
    ...overrides,
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'late-cost');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-13-01 · registra el gasto extemporáneo y marca la hoja existente para recálculo', async () => {
    const shipmentId = await createShipment();
    const sheet = await seedSheet(shipmentId);

    const adjusted = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send(lateCostPayload(shipmentId))
      .expect(201);

    expect(adjusted.body.requiresRecalculation).toBe(true);
    expect(String(adjusted.body.message)).toContain('extemporáneo');
    expect(adjusted.body.expense.expense_concept).toBe('DEMURRAGE');
    expect(adjusted.body.expense.supplier_ruc).toBe('20556677889');
    expect(adjusted.body.expense.is_capitalizable).toBe(true);
    expect(Number(adjusted.body.expense.net_amount_pen)).toBe(350);
    expect(Number(adjusted.body.expense.total_amount_pen)).toBe(413);

    const storedExpense = await ctx.prisma.localExpenseInvoice.findFirst({
      where: { shipment_id: shipmentId },
    });
    expect(storedExpense?.expense_concept).toBe('DEMURRAGE');
    expect(Number(storedExpense?.net_amount_pen)).toBe(350);

    const updatedSheet = await ctx.prisma.landedCostSheet.findUnique({
      where: { id: sheet.id },
    });
    expect(updatedSheet?.status).toBe('A_RECALCULAR');
    expect(updatedSheet?.approved_by_accountant).toBe(false);
    expect(updatedSheet?.approved_at).toBeNull();
    expect(Number(updatedSheet?.total_local_expenses_pen)).toBe(550);
    expect(Number(updatedSheet?.total_inventory_cost_pen)).toBe(5061.36);

    const listed = await http()
      .get(`${base}/expenses/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].expense_concept).toBe('DEMURRAGE');
  });

  it('CF-IMP-13-02 · registra el gasto sin hoja previa, respeta no capitalizable y el método de prorrateo', async () => {
    const shipmentId = await createShipment();

    const adjusted = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send(
        lateCostPayload(shipmentId, {
          expenseConcept: 'ALMACENAJE_TARDIO',
          netAmountPen: 120,
          igvAmountPen: 21.6,
          totalAmountPen: 141.6,
          isCapitalizable: false,
          prorationMethod: 'PESO_BRUTO',
        }),
      )
      .expect(201);

    expect(adjusted.body.requiresRecalculation).toBe(true);
    expect(adjusted.body.expense.expense_concept).toBe('ALMACENAJE_TARDIO');
    expect(adjusted.body.expense.is_capitalizable).toBe(false);
    expect(adjusted.body.expense.proration_method).toBe('PESO_BRUTO');
    expect(Number(adjusted.body.expense.net_amount_pen)).toBe(120);

    const storedSheet = await ctx.prisma.landedCostSheet.findUnique({
      where: { shipment_id: shipmentId },
    });
    expect(storedSheet).toBeNull();

    const storedExpense = await ctx.prisma.localExpenseInvoice.findFirst({
      where: { shipment_id: shipmentId },
    });
    expect(storedExpense?.is_capitalizable).toBe(false);
    expect(storedExpense?.proration_method).toBe('PESO_BRUTO');
  });

  it('CF-IMP-13-03 · rechaza expediente inexistente, importes negativos y petición sin empresa', async () => {
    const unknown = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send(lateCostPayload('expediente-inexistente'));
    expect(unknown.status).toBe(404);

    const shipmentId = await createShipment();

    const missingFields = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipmentId });
    expect(missingFields.status).toBe(400);

    const negativeAmount = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${token}`)
      .send(lateCostPayload(shipmentId, { netAmountPen: -10 }));
    expect(negativeAmount.status).toBe(400);

    const withoutCompany = await http()
      .post(`${base}/late-cost`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send(lateCostPayload(shipmentId));
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
