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
 * `test/setup.ts` fija `DATABASE_URL` a una URL simulada; esta suite necesita el
 * PostgreSQL real de pruebas. Se re-apunta dentro del propio spec.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-CON-05 — Aislamiento multiempresa (anti-IDOR).
 *
 * Costura verificada: `@CurrentCompany()` lee la empresa del token →
 * `empresaDelToken` la exige → los repositorios filtran por `company_id` →
 * PostgreSQL devuelve solo las filas de esa empresa.
 *
 * Se trabaja con dos empresas reales en la misma base: el objetivo es demostrar
 * que la empresa A no puede leer ni escribir datos de la B, ni enviando un
 * `companyId` ajeno en el cuerpo.
 */
describeWithDatabase('CI-CON-05 · Aislamiento multiempresa', () => {
  let ctx: IntegrationContext;
  let empresaA: string;
  let empresaB: string;
  let tokenA: string;
  let tokenB: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-07';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: '1', nature: 'Deudora', level: 5 },
    { code: '70111', name: 'VENTAS', element: '7', nature: 'Acreedora', level: 5 },
    { code: '401111', name: 'IGV - CUENTA PROPIA', element: '4', nature: 'Acreedora', level: 6 },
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

  const nuevaGlosa = () => `CI-CON-05-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-08`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: debe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: ventas },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: igv },
    ],
  });

  const postAsiento = (token: string, cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const getEntries = (token: string, periodo = PERIODO) =>
    http().get(`${entriesUrl}?period=${periodo}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const a = await createTestCompany(ctx.prisma, 'ci-con-05-a');
    const b = await createTestCompany(ctx.prisma, 'ci-con-05-b');
    empresaA = a.id;
    empresaB = b.id;
    tokenA = ctx.tokenFor(empresaA);
    tokenB = ctx.tokenFor(empresaB);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (empresaA) await cleanupCompany(ctx.prisma, empresaA);
    if (empresaB) await cleanupCompany(ctx.prisma, empresaB);
    await ctx?.app?.close();
  });

  it('CI-CON-05-01 · los asientos de una empresa no aparecen en la otra', async () => {
    const glosaA = nuevaGlosa();
    await postAsiento(tokenA, asiento(glosaA, 1180.0, 1000.0, 180.0)).expect(201);

    const listaA = await getEntries(tokenA).expect(200);
    const listaB = await getEntries(tokenB).expect(200);

    expect(Array.isArray(listaA.body)).toBe(true);
    expect(listaA.body).toHaveLength(1);
    expect(listaA.body[0].glosa).toBe(glosaA);

    // La empresa B no ve nada de A.
    expect(Array.isArray(listaB.body)).toBe(true);
    expect(listaB.body).toHaveLength(0);

    // Y en la base cada asiento pertenece a su empresa.
    const enBaseA = await ctx.prisma.accountingEntry.count({ where: { company_id: empresaA } });
    const enBaseB = await ctx.prisma.accountingEntry.count({ where: { company_id: empresaB } });
    expect(enBaseA).toBe(1);
    expect(enBaseB).toBe(0);
  });

  it('CI-CON-05-02 · el balance de comprobación de la empresa B no incluye los saldos de A', async () => {
    const balanceA = await http()
      .get(`/api/v1/accounting/trial-balance?period=${PERIODO}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(200);
    const balanceB = await http()
      .get(`/api/v1/accounting/trial-balance?period=${PERIODO}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .expect(200);

    const totalDebeA = Number(
      (balanceA.body.totals ?? {}).debit ?? balanceA.body.totalDebit ?? 0,
    );
    const totalDebeB = Number(
      (balanceB.body.totals ?? {}).debit ?? balanceB.body.totalDebit ?? 0,
    );

    expect(totalDebeA).toBeGreaterThan(0);
    expect(totalDebeB).toBe(0);
  });

  it('CI-CON-05-03 · un companyId ajeno en el cuerpo se ignora: el asiento queda en la empresa del token', async () => {
    const glosa = nuevaGlosa();

    // La empresa A envía el id de B: el controlador sobrescribe con el del token.
    await postAsiento(tokenA, {
      ...asiento(glosa, 59.0, 50.0, 9.0),
      companyId: empresaB,
    }).expect(201);

    const entry = await ctx.prisma.accountingEntry.findFirst({ where: { glosa } });
    expect(entry).not.toBeNull();
    expect(entry!.company_id).toBe(empresaA);
    expect(entry!.company_id).not.toBe(empresaB);

    // La empresa B sigue sin asientos.
    expect(
      await ctx.prisma.accountingEntry.count({ where: { company_id: empresaB } }),
    ).toBe(0);
  });
});
