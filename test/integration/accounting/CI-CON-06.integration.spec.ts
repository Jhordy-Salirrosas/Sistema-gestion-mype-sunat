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
 * CI-CON-06 — Reportes contables desde datos persistidos.
 *
 * Costura verificada: asientos y líneas en PostgreSQL → `getTrialBalance`,
 * `getLedger`, `getIncomeStatement` → respuesta HTTP. No hay datos en memoria:
 * cada reporte se calcula consultando la base, de modo que un error en el
 * `WHERE company_id` o en el `JOIN` de líneas se ve aquí.
 *
 * Se siembran una venta y una compra para que haya ingreso, gasto y dos cuentas
 * con movimiento.
 */
describeWithDatabase('CI-CON-06 · Reportes contables desde datos persistidos', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-08';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: '1', nature: 'Deudora', level: 3 },
    { code: '1212', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: '1', nature: 'Deudora', level: 4 },
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: '1', nature: 'Deudora', level: 5 },
    { code: '70111', name: 'VENTAS', element: '7', nature: 'Acreedora', level: 5 },
    { code: '401111', name: 'IGV - CUENTA PROPIA', element: '4', nature: 'Acreedora', level: 6 },
    { code: '69111', name: 'COSTO DE VENTAS', element: '6', nature: 'Deudora', level: 5 },
    { code: '20111', name: 'MERCADERIAS', element: '2', nature: 'Deudora', level: 5 },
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

  const nuevaGlosa = () => `CI-CON-06-${runSuffix}-${++seq}`;

  const venta = (glosa: string, base: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-18`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: base * 1.18, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: base },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: base * 0.18 },
    ],
  });

  const compra = (glosa: string, importe: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-19`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '69111', accountName: 'Costo de ventas', debitAmount: importe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '20111', accountName: 'Mercaderias', debitAmount: 0, creditAmount: importe },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-06');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();

    // Venta de 1000 (IGV 180) y compra de 400.
    await postAsiento(venta(nuevaGlosa(), 1000)).expect(201);
    await postAsiento(compra(nuevaGlosa(), 400)).expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-06-01 · el balance de comprobación cuadra y refleja solo los asientos persistidos', async () => {
    const response = await http()
      .get(`/api/v1/accounting/trial-balance?period=${PERIODO}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // La suma del debe es igual a la del haber: los dos asientos están cuadrados.
    expect(Number(response.body.totalDebit)).toBeCloseTo(1580, 2);
    expect(Number(response.body.totalCredit)).toBeCloseTo(1580, 2);

    // Las cuentas con movimiento aparecen en el reporte.
    const codigos = (response.body.rows ?? []).map((fila: { accountCode?: string; code?: string }) =>
      String(fila.accountCode ?? fila.code ?? ''),
    );
    expect(codigos).toContain('12121');
    expect(codigos).toContain('70111');
    expect(codigos).toContain('69111');

    // El período del reporte es el solicitado, no el mes en curso.
    expect(String(response.body.period)).toBe(PERIODO);
  });

  it('CI-CON-06-02 · el mayor de la cuenta devuelve el movimiento y el saldo acumulado', async () => {
    const response = await http()
      .get(
        `/api/v1/accounting/ledger?period=${PERIODO}&accountCode=12121&soloDirectos=true`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Number(response.body.openingBalance)).toBe(0);
    expect(Array.isArray(response.body.movements)).toBe(true);
    expect(response.body.movements).toHaveLength(1);

    const movimiento = response.body.movements[0];
    expect(Number(movimiento.debit)).toBeCloseTo(1180, 2);
    expect(Number(movimiento.saldo)).toBeCloseTo(1180, 2);

    // Sin `soloDirectos`, la cuenta de mayor consolida su subcuenta y muestra lo
    // mismo: 121 no tiene otro movimiento.
    const consolidado = await http()
      .get(`/api/v1/accounting/ledger?period=${PERIODO}&accountCode=121`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(consolidado.body.movements).toHaveLength(1);
    expect(Number(consolidado.body.movements[0].debit)).toBeCloseTo(1180, 2);
  });

  it('CI-CON-06-03 · el estado de resultados separa ingreso y gasto y calcula el resultado bruto', async () => {
    const response = await http()
      .get(`/api/v1/accounting/income-statement?period=${PERIODO}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // Ingresos 1000 (70111) y costo de ventas 400 (69111).
    expect(Number(response.body.resultadoBruto)).toBeCloseTo(600, 2);

    const grupos = response.body.groups ?? response.body.grupos ?? [];
    const ingresos = grupos.find((grupo: { key?: string }) => grupo.key === 'ingresos');
    expect(ingresos).toBeTruthy();
    expect(Number(ingresos.total)).toBeCloseTo(1000, 2);

    const costoVentas = grupos.find((grupo: { key?: string }) => grupo.key === 'costoVentas');
    expect(costoVentas).toBeTruthy();
    expect(Number(costoVentas.total)).toBeCloseTo(400, 2);
  });
});
