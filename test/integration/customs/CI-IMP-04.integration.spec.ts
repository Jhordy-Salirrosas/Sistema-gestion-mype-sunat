import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';
import { SendSettlementToPayablesUseCase } from '../../../src/modules/customs/application/use-cases/sendSettlementToPayablesUseCase';
import { PurchasesService } from '../../../src/modules/purchases/application/services/purchasesService';

// `test/setup.ts` (configuración principal) apunta DATABASE_URL a un mock para
// las suites unitarias. Estas pruebas son de integración y deben hablar con el
// PostgreSQL real de pruebas, así que recuperan la URL de TEST_DATABASE_URL.
const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  process.env.DATABASE_URL = testUrl;
  process.env.DIRECT_URL = testUrl;
  process.env.PGSSLMODE ??= 'disable';
}

/**
 * CI-IMP-04 — CDA → Cuentas por Pagar (costura Aduanas ↔ Compras ↔ Contabilidad).
 *
 * Ejercita el caso de uso real `SendSettlementToPayablesUseCase` y el servicio
 * real `PurchasesService` sobre PostgreSQL, sin dobles de Prisma. Verifica la
 * obligación creada (`national_purchases`), el asiento contable, el estado del
 * CDA (`GARANTIZADA` → `PAGADA` al pagar desde Compras) y la ausencia de
 * obligaciones duplicadas al reenviar o repagar.
 *
 * Hallazgo de atomicidad: `SendSettlementToPayablesUseCase` encadena la CxP, el
 * asiento y el cambio de estado del CDA sin `$transaction`; si el asiento falla,
 * la obligación ya quedó creada. Por eso aquí se comprueba la persistencia y la
 * idempotencia del reenvío, no una atomicidad que el código no implementa. El
 * pago en Compras sí usa `$transaction` (CxP + movimiento de tesorería).
 */
describeWithDatabase('CI-IMP-04 · CDA → Cuentas por Pagar (integración)', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;
  let sendToPayables: SendSettlementToPayablesUseCase;
  let purchases: PurchasesService;

  const settlementBase = '/api/v1/customs/settlements';
  const wizardUrl = '/api/v1/customs/declarations/wizard';

  const runSuffix = Date.now().toString().slice(-5);
  const duaNumber = (seq: number) =>
    `118-${new Date().getFullYear()}-10-${runSuffix}${seq}`;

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
        product_code: `SKU-CI-IMP-04-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 10,
        unit_code: 'NIU',
        fob_unit_usd: 100,
      },
    ],
  });

  /** Numera la DAM vía wizard y devuelve la declaración persistida. */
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

  /** Liquidación CDA 0010 (tributos) de la declaración. */
  const firstSettlement = async (declarationId: string) => {
    const rows = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declarationId },
      orderBy: { settlement_type: 'asc' },
    });
    expect(rows.length).toBe(2);
    return rows[0];
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cda-payables');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    sendToPayables = ctx.app.get(SendSettlementToPayablesUseCase);
    purchases = ctx.app.get(PurchasesService);

    // Catálogo PCGE mínimo (idempotente: el catálogo es global en la base).
    for (const account of [
      { code: '63111', name: 'Gastos de servicios', element: '6', nature: 'Deudora', level: 5 },
      {
        code: '42121',
        name: 'Cuentas por pagar comerciales',
        element: '4',
        nature: 'Acreedora',
        level: 5,
      },
      {
        code: '1041',
        name: 'Cuentas corrientes operativas',
        element: '1',
        nature: 'Deudora',
        level: 4,
      },
    ]) {
      const existing = await ctx.prisma.accountingAccount.findUnique({
        where: { code: account.code },
      });
      if (!existing) await ctx.prisma.accountingAccount.create({ data: account });
    }

    // Reglas GASTO (usadas al enviar el CDA) y PAGO (usadas al pagar la CxP).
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
          description: 'Tributos / gastos de importación',
        },
        {
          company_id: companyId,
          process_code: 'GASTO',
          document_type: '*',
          line_order: 3,
          account_code: '42121',
          side: 'HABER',
          base_calculation: 'TOTAL',
          description: 'Cuentas por pagar SUNAT',
        },
        {
          company_id: companyId,
          process_code: 'PAGO',
          document_type: '*',
          line_order: 1,
          account_code: '42121',
          side: 'DEBE',
          base_calculation: 'TOTAL',
          description: 'Cuentas por pagar comerciales',
        },
        {
          company_id: companyId,
          process_code: 'PAGO',
          document_type: '*',
          line_order: 2,
          account_code: '1041',
          side: 'HABER',
          base_calculation: 'TOTAL',
          description: 'Cuenta corriente',
        },
      ],
    });
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-IMP-04-01 · enviar el CDA a CxP crea la obligación y su asiento, y lo deja GARANTIZADA', async () => {
    const declaration = await createDeclaration(1);
    const settlement = await firstSettlement(declaration.id);
    const amount = Number(settlement.amount_pen);
    expect(amount).toBeGreaterThan(0);

    const sent = await sendToPayables.execute(settlement.id, companyId);

    expect(sent.status).toBe('GARANTIZADA');
    expect(sent.payable_number).toMatch(/^CXP-CDA-\d{8}$/);
    expect(sent.settlement.status).toBe('GARANTIZADA');

    // Persistencia del CDA: GARANTIZADA y enlazado a la obligación por voucher.
    const storedSettlement = await ctx.prisma.customsSettlement.findUnique({
      where: { id: settlement.id },
    });
    expect(storedSettlement?.status).toBe('GARANTIZADA');
    expect(storedSettlement?.bank_code).toBe('CXP');
    expect(storedSettlement?.bank_operation_number).toBe(sent.payable_number);
    expect(storedSettlement?.voucher_storage_url).toBe(`payable:${sent.payable_id}`);

    // Obligación real en Compras.
    const payable = await ctx.prisma.nationalPurchase.findFirst({
      where: { id: sent.payable_id, company_id: companyId },
    });
    expect(payable).not.toBeNull();
    expect(payable?.purchase_number).toBe(sent.payable_number);
    expect(payable?.notes).toContain(`CDA-SETTLEMENT:${settlement.id}`);
    expect(payable?.notes).toContain(declaration.dua_number);
    expect(payable?.status).toBe('REGISTRADA');
    expect(payable?.currency_code).toBe('PEN');
    expect(Number(payable?.total_amount)).toBeCloseTo(amount, 2);
    expect(Number(payable?.net_amount)).toBeCloseTo(amount, 2);

    // Asiento contable del gasto: dos líneas cuadradas y referencia a la CxP.
    const entry = await ctx.prisma.accountingEntry.findFirst({
      where: {
        company_id: companyId,
        source_module: 'MANUAL_PAYABLE',
        source_reference_id: payable!.id,
      },
      include: { lines: { orderBy: { line_order: 'asc' } } },
    });
    expect(entry).not.toBeNull();
    expect(entry?.journal_code).toBe('GAS');
    expect(entry?.is_balanced).toBe(true);
    expect(Number(entry?.total_debit)).toBeCloseTo(amount, 2);
    expect(Number(entry?.total_credit)).toBeCloseTo(amount, 2);
    expect(entry?.lines).toHaveLength(2);
    expect(entry?.lines[0].account_code).toBe('63111');
    expect(entry?.lines[1].account_code).toBe('42121');

    // El listado de liquidaciones refleja el estado persistido.
    const listed = await http()
      .get(settlementBase)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const row = (listed.body as Array<{ id: string; status: string }>).find(
      (item) => item.id === settlement.id,
    );
    expect(row?.status).toBe('GARANTIZADA');
  });

  it('CI-IMP-04-02 · pagar la CxP en Compras pasa el CDA a PAGADA sin duplicar la obligación', async () => {
    const declaration = await createDeclaration(2);
    const settlement = await firstSettlement(declaration.id);
    const sent = await sendToPayables.execute(settlement.id, companyId);

    const payment = await purchases.payPurchase(companyId, sent.payable_id, {
      paymentMethod: 'TRANSFERENCIA',
      bankName: 'BCP',
      referenceNumber: `OP-CXP-${runSuffix}2`,
      paymentDate: new Date().toISOString(),
    });

    expect(payment.status).toBe('PAGADA');
    expect(payment.customsSync?.syncedCount).toBe(1);

    // El CDA pasó a PAGADA por el pago de la CxP (no por el endpoint de aduanas).
    const storedSettlement = await ctx.prisma.customsSettlement.findUnique({
      where: { id: settlement.id },
    });
    expect(storedSettlement?.status).toBe('PAGADA');
    expect(storedSettlement?.paid_at).not.toBeNull();
    expect(storedSettlement?.voucher_storage_url).toBe(`payable:${sent.payable_id}`);

    const payable = await ctx.prisma.nationalPurchase.findUnique({
      where: { id: sent.payable_id },
    });
    expect(payable?.status).toBe('PAGADA');
    expect(Number(payable?.paid_amount)).toBeCloseTo(Number(payable?.total_amount), 2);

    // Un único movimiento de tesorería y un único asiento de pago.
    const movements = await ctx.prisma.treasuryMovement.findMany({
      where: { company_id: companyId, source_reference_id: payable!.purchase_number },
    });
    expect(movements).toHaveLength(1);
    expect(movements[0].direction).toBe('EGRESO');
    const paymentEntry = await ctx.prisma.accountingEntry.findFirst({
      where: {
        company_id: companyId,
        glosa: { contains: payable!.purchase_number },
        journal_code: 'CAJ',
      },
    });
    expect(paymentEntry).not.toBeNull();
    expect(paymentEntry?.is_balanced).toBe(true);

    // Sin obligaciones nuevas ni doble pago.
    const obligationCount = await ctx.prisma.nationalPurchase.count({
      where: { company_id: companyId, notes: { contains: `CDA-SETTLEMENT:${settlement.id}` } },
    });
    expect(obligationCount).toBe(1);

    await expect(
      purchases.payPurchase(companyId, sent.payable_id, { paymentMethod: 'TRANSFERENCIA' }),
    ).rejects.toThrow(/ya está pagada/i);

    expect(
      await ctx.prisma.nationalPurchase.count({
        where: { company_id: companyId, notes: { contains: `CDA-SETTLEMENT:${settlement.id}` } },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.treasuryMovement.count({
        where: { company_id: companyId, source_reference_id: payable!.purchase_number },
      }),
    ).toBe(1);
  });

  it('CI-IMP-04-03 · reenviar el CDA no duplica obligaciones y cada cuota crea la suya', async () => {
    const declaration = await createDeclaration(3);
    const settlements = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declaration.id },
      orderBy: { settlement_type: 'asc' },
    });
    const [cuota0010, cuota0026] = settlements;
    const before = await ctx.prisma.nationalPurchase.count({ where: { company_id: companyId } });

    const first = await sendToPayables.execute(cuota0010.id, companyId);
    const afterFirst = await ctx.prisma.nationalPurchase.count({ where: { company_id: companyId } });
    expect(afterFirst).toBe(before + 1);

    // Reenvío del mismo CDA: rechazado y sin obligación adicional.
    await expect(sendToPayables.execute(cuota0010.id, companyId)).rejects.toThrow(
      /ya fue enviada a Cuentas por Pagar/i,
    );
    expect(await ctx.prisma.nationalPurchase.count({ where: { company_id: companyId } })).toBe(
      afterFirst,
    );

    // La cuota 0026 genera su propia obligación (no reutiliza la de 0010).
    const second = await sendToPayables.execute(cuota0026.id, companyId);
    expect(second.payable_id).not.toBe(first.payable_id);

    const obligations = await ctx.prisma.nationalPurchase.findMany({
      where: { company_id: companyId, notes: { contains: `CDA-SETTLEMENT:${cuota0026.id}` } },
    });
    expect(obligations).toHaveLength(1);
    expect(obligations[0].notes).toContain('Cuota 0026');
    expect(
      await ctx.prisma.customsSettlement.count({ where: { declaration_id: declaration.id } }),
    ).toBe(2);

    // Cada liquidación apunta a exactamente una obligación.
    const linked = await ctx.prisma.customsSettlement.findUnique({
      where: { id: cuota0010.id },
    });
    expect(linked?.voucher_storage_url).toBe(`payable:${first.payable_id}`);
    expect(linked?.status).toBe('GARANTIZADA');

    // Identificador inexistente: 404, sin crear nada.
    await expect(
      sendToPayables.execute('liquidacion-inexistente', companyId),
    ).rejects.toMatchObject({ status: 404 });
    expect(await ctx.prisma.nationalPurchase.count({ where: { company_id: companyId } })).toBe(
      afterFirst + 1,
    );
  });
});
