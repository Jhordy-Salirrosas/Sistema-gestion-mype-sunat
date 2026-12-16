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
 * CF-CON-03 — Consultar el Libro Mayor por cuenta (CU-CON-03).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-03 · Libro Mayor por cuenta', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const ledgerUrl = '/api/v1/accounting/ledger';
  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-11';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: 'Activo', nature: 'Deudora', level: 3 },
    { code: '1212', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: 'Activo', nature: 'Deudora', level: 4 },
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

  const nuevaGlosa = () => `CF-CON-03-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-18`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: debe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: ventas },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: igv },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const getLedger = (query: string) =>
    http().get(`${ledgerUrl}?${query}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-03');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();

    // Dos asientos de venta para tener saldo acumulado en la cuenta 12121.
    await postAsiento(asiento(nuevaGlosa(), 1180.0, 1000.0, 180.0)).expect(201);
    await postAsiento(asiento(nuevaGlosa(), 590.0, 500.0, 90.0)).expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-03-01 · devuelve los movimientos y el saldo acumulado de la cuenta', async () => {
    const respuesta = await getLedger(`period=${PERIODO}&accountCode=12121&soloDirectos=true`).expect(200);

    expect(Array.isArray(respuesta.body.movements)).toBe(true);
    expect(respuesta.body.movements).toHaveLength(2);
    expect(Number(respuesta.body.openingBalance)).toBe(0);

    // Saldo final: 1180 + 590 = 1770.
    const ultimo = respuesta.body.movements[respuesta.body.movements.length - 1];
    expect(Number(ultimo.saldo)).toBeCloseTo(1770, 2);
  });

  it('CF-CON-03-02 · el consolidado de la cuenta de mayor incluye sus subcuentas', async () => {
    const consolidado = await getLedger(`period=${PERIODO}&accountCode=121`).expect(200);

    expect(consolidado.body.movements).toHaveLength(2);
    const ultimo = consolidado.body.movements[consolidado.body.movements.length - 1];
    expect(Number(ultimo.saldo)).toBeCloseTo(1770, 2);
  });

  it('CF-CON-03-03 · una cuenta sin movimientos devuelve el mayor vacío con saldo cero', async () => {
    const vacia = await getLedger(`period=${PERIODO}&accountCode=1041`).expect(200);

    expect(Array.isArray(vacia.body.movements)).toBe(true);
    expect(vacia.body.movements).toHaveLength(0);
    expect(Number(vacia.body.openingBalance)).toBe(0);
  });
});
