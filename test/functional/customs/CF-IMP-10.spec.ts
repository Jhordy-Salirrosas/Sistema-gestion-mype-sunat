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
 * CF-IMP-10 — Liquidar y Pagar Tributos Aduaneros con CDA (CU-IMP-10).
 *
 * Las liquidaciones CDA nacen al numerar la DAM con el wizard
 * (`POST /customs/declarations/wizard`), que genera las cuotas 0010 y 0026.
 */
describeWithDatabase('CF-IMP-10 · Liquidar y Pagar Tributos CDA', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const wizardUrl = '/api/v1/customs/declarations/wizard';
  const base = '/api/v1/customs/settlements';

  const runSuffix = Date.now().toString().slice(-5);
  const duaNumber = (seq: number) => `118-${new Date().getFullYear()}-10-${runSuffix}${seq}`;

  const http = () => request(ctx.app.getHttpServer() as App);

  const wizardPayload = (seq: number) => ({
    dua_number: duaNumber(seq),
    customs_agency_code: '118',
    regime_code: '10',
    numeration_date: new Date().toISOString(),
    fob_value_usd: 1000,
    freight_value_usd: 100,
    insurance_value_usd: 20,
    exchange_rate: 3.8,
    ad_valorem_rate: 6,
    perception_rate: 3.5,
    items: [
      {
        item_order: 1,
        product_code: `SKU-IMP-10-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 10,
        unit_code: 'NIU',
        fob_unit_usd: 100,
      },
    ],
  });

  /** Numera la DAM con el wizard y devuelve el registro real de la declaración. */
  const createDeclaration = async (seq: number) => {
    await http()
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(seq))
      .expect(201);

    const declaration = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber(seq) },
    });
    expect(declaration).not.toBeNull();
    return declaration!;
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'settlements');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-10-01 · lista las liquidaciones CDA generadas, pendientes y por DAM', async () => {
    const declaration = await createDeclaration(1);

    const all = await http()
      .get(base)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Array.isArray(all.body)).toBe(true);
    expect(all.body.length).toBeGreaterThanOrEqual(2);
    expect(all.body.every((row: any) => row.declaration_id === declaration.id)).toBe(true);

    const first = all.body[0];
    expect(first.status).toBe('GENERADA');
    expect(Number(first.amount_pen)).toBeGreaterThan(0);
    expect(typeof first.cda_number).toBe('string');
    expect(first.declaration.dua_number).toBe(duaNumber(1));

    // Cuotas normativas 0010 (tributos) y 0026 (percepción IGV).
    const types = all.body.map((row: any) => row.settlement_type);
    expect(types).toEqual(['TIPO_0010_DECLARACION', 'TIPO_0026_MAYOR_VALOR']);

    const pending = await http()
      .get(`${base}/pending`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(pending.body).toHaveLength(2);
    expect(pending.body.every((row: any) => row.status === 'GENERADA')).toBe(true);

    const byDeclaration = await http()
      .get(`${base}/declaration/${declaration.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(byDeclaration.body).toHaveLength(2);
    expect(byDeclaration.body.map((row: any) => row.cda_number)).toEqual(
      all.body.map((row: any) => row.cda_number),
    );

    // Una DAM ajena no expone liquidaciones.
    const foreign = await http()
      .get(`${base}/declaration/dam-inexistente`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(foreign.body).toHaveLength(0);
  });

  it('CF-IMP-10-02 · paga una liquidación, sale de pendientes y rechaza el doble pago', async () => {
    const declaration = await createDeclaration(2);
    const settlements = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declaration.id },
      orderBy: { settlement_type: 'asc' },
    });
    expect(settlements).toHaveLength(2);
    const target = settlements[0];

    const paid = await http()
      .post(`${base}/${target.id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        bank_code: '002',
        bank_operation_number: `OP-${runSuffix}-0001`,
        paid_at: new Date().toISOString(),
        voucher_storage_url: 'https://storage.functional.test/voucher-cda.pdf',
      })
      .expect(200);

    expect(paid.body.id).toBe(target.id);
    expect(paid.body.status).toBe('PAGADA');
    expect(paid.body.bank_code).toBe('002');

    const inDatabase = await ctx.prisma.customsSettlement.findUnique({ where: { id: target.id } });
    expect(inDatabase?.status).toBe('PAGADA');
    expect(inDatabase?.bank_operation_number).toBe(`OP-${runSuffix}-0001`);
    expect(inDatabase?.paid_at).not.toBeNull();

    const pending = await http()
      .get(`${base}/pending`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(pending.body.some((row: any) => row.id === target.id)).toBe(false);

    const paidAgain = await http()
      .post(`${base}/${target.id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ bank_code: '002', bank_operation_number: 'OP-DUP-0002' });
    expect(paidAgain.status).toBe(400);

    const withoutBankCode = await http()
      .post(`${base}/${settlements[1].id}/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ bank_operation_number: 'OP-SIN-BANCO' });
    expect(withoutBankCode.status).toBe(400);

    const unknown = await http()
      .post(`${base}/liquidacion-inexistente/pay`)
      .set('Authorization', `Bearer ${token}`)
      .send({ bank_code: '002', bank_operation_number: 'OP-UNK-0003' });
    expect(unknown.status).toBe(404);
  });

  it('CF-IMP-10-03 · envía la liquidación a Cuentas por Pagar y bloquea el reenvío', async () => {
    const declaration = await createDeclaration(3);
    const settlements = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declaration.id },
      orderBy: { settlement_type: 'asc' },
    });
    const target = settlements[0];

    // Catálogo mínimo para que la regla contable GASTO (líneas 1 y 3) exista:
    // el caso de uso exige cuentas PCGE reales antes de generar el asiento.
    const accounts = [
      { code: '63111', name: 'Gastos de servicios', element: '6', nature: 'Deudora', level: 5 },
      {
        code: '42121',
        name: 'Cuentas por pagar comerciales',
        element: '4',
        nature: 'Acreedora',
        level: 5,
      },
    ];
    for (const account of accounts) {
      const existing = await ctx.prisma.accountingAccount.findUnique({
        where: { code: account.code },
      });
      if (!existing) {
        await ctx.prisma.accountingAccount.create({ data: account });
      }
    }
    await ctx.prisma.accountingRule.createMany({
      data: [
        {
          company_id: companyId,
          process_code: 'GASTO',
          document_type: '*',
          line_order: 1,
          account_code: '63111',
          side: 'DEBE',
          base_calculation: 'BASE',
          description: 'Gastos de servicios',
        },
        {
          company_id: companyId,
          process_code: 'GASTO',
          document_type: '*',
          line_order: 2,
          account_code: '40111',
          side: 'DEBE',
          base_calculation: 'IGV',
          description: 'IGV crédito fiscal',
        },
        {
          company_id: companyId,
          process_code: 'GASTO',
          document_type: '*',
          line_order: 3,
          account_code: '42121',
          side: 'HABER',
          base_calculation: 'TOTAL',
          description: 'Cuentas por pagar',
        },
      ],
    });

    const sent = await http()
      .post(`${base}/${target.id}/send-to-payables`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(sent.body.status).toBe('GARANTIZADA');
    expect(sent.body.payable_number).toMatch(/^CXP-CDA-\d{8}$/);
    expect(sent.body.settlement.id).toBe(target.id);
    expect(sent.body.settlement.status).toBe('GARANTIZADA');
    expect(String(sent.body.settlement.voucher_storage_url)).toBe(
      `payable:${sent.body.payable_id}`,
    );

    const inDatabase = await ctx.prisma.customsSettlement.findUnique({ where: { id: target.id } });
    expect(inDatabase?.status).toBe('GARANTIZADA');
    expect(inDatabase?.bank_code).toBe('CXP');

    const payable = await ctx.prisma.nationalPurchase.findFirst({
      where: { company_id: companyId, purchase_number: sent.body.payable_number },
    });
    expect(payable).not.toBeNull();
    expect(payable?.notes).toContain(`CDA-SETTLEMENT:${target.id}`);
    expect(Number(payable?.total_amount)).toBe(Number(target.amount_pen));

    const resent = await http()
      .post(`${base}/${target.id}/send-to-payables`)
      .set('Authorization', `Bearer ${token}`);
    expect(resent.status).toBe(400);

    const unknown = await http()
      .post(`${base}/liquidacion-inexistente/send-to-payables`)
      .set('Authorization', `Bearer ${token}`);
    expect(unknown.status).toBe(404);
  });
});
