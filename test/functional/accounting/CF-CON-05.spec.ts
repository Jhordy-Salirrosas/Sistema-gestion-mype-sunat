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
 * CF-CON-05 — Gestionar períodos contables y su cierre (CU-CON-05).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-05 · Gestión de períodos y cierre contable', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const periodsUrl = '/api/v1/accounting/periods';
  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-10';
  const YEAR = 2026;
  const MES = 10;
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: 'Activo', nature: 'Deudora', level: 5 },
    { code: '70111', name: 'VENTAS', element: 'Ingresos', nature: 'Acreedora', level: 5 },
    { code: '401111', name: 'IGV - CUENTA PROPIA', element: 'Pasivo', nature: 'Acreedora', level: 6 },
  ];

  const sembrarCatalogo = async () => {
    for (const cuenta of cuentas) {
      await ctx.prisma.accountingAccount.upsert({
        where: { code: cuenta.code },
        update: { is_active: true },
        create: {
          code: cuenta.code,
          name: cuenta.name,
          element: cuenta.element,
          nature: cuenta.nature,
          parent_code: cuenta.code.slice(0, -1),
          level: cuenta.level,
          is_active: true,
        },
      });
    }
  };

  const nuevaGlosa = () => `CF-CON-05-${runSuffix}-${++seq}`;

  const asiento = (glosa: string) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-10`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: 118, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: 100 },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: 18 },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const listarPeriodos = () =>
    http().get(periodsUrl).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-05');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-05-01 · registra un asiento y abre el período automáticamente', async () => {
    await postAsiento(asiento(nuevaGlosa())).expect(201);

    const periodos = await listarPeriodos().expect(200);
    const periodo = (periodos.body as Array<{ period: string; status: string }>).find(
      (p) => p.period === PERIODO,
    );
    expect(periodo).toBeTruthy();
    expect(periodo!.status).toBe('ABIERTO');
  });

  it('CF-CON-05-02 · el cierre bloquea la escritura en el período', async () => {
    await http()
      .post(`${periodsUrl}/${PERIODO}/close`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const rechazo = await postAsiento(asiento(nuevaGlosa()));
    expect(rechazo.status).toBe(400);
    expect(String(rechazo.body.message ?? '')).toContain(PERIODO);
  });

  it('CF-CON-05-03 · la reapertura exige motivo y deja el período abierto', async () => {
    const sinMotivo = await http()
      .post(`${periodsUrl}/${PERIODO}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(sinMotivo.status).toBe(400);

    const conMotivo = await http()
      .post(`${periodsUrl}/${PERIODO}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .send({ motivo: `Reapertura funcional CF-CON-05 ${runSuffix}` })
      .expect(200);
    expect((conMotivo.body.period ?? conMotivo.body).status).toBe('ABIERTO');

    // Vuelve a admitir escritura.
    await postAsiento(asiento(nuevaGlosa())).expect(201);
  });

  it('CF-CON-05-04 · la vista previa del cierre anual responde con el resultado del ejercicio', async () => {
    const previa = await http()
      .get(`/api/v1/accounting/closing-preview/${YEAR}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(previa.body).toBeTruthy();
  });

  it('CF-CON-05-05 · la apertura de un período valida el rango de año y mes', async () => {
    const invalido = await http()
      .post(periodsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ year: 2026, month: 13 });
    expect(invalido.status).toBe(400);

    const valido = await http()
      .post(periodsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ year: YEAR, month: MES })
      .expect(201);
    expect(valido.body.period).toBe(PERIODO);
  });
});
