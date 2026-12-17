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
 * CF-CON-04 — Reportes contables del período (CU-CON-04).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-04 · Reportes contables del período', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-11';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: 'Activo', nature: 'Deudora', level: 5 },
    { code: '70111', name: 'VENTAS', element: 'Ingresos', nature: 'Acreedora', level: 5 },
    { code: '401111', name: 'IGV - CUENTA PROPIA', element: 'Pasivo', nature: 'Acreedora', level: 6 },
    { code: '69111', name: 'COSTO DE VENTAS', element: 'Gastos', nature: 'Deudora', level: 5 },
    { code: '20111', name: 'MERCADERIAS', element: 'Activo', nature: 'Deudora', level: 5 },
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

  const nuevaGlosa = () => `CF-CON-04-${runSuffix}-${++seq}`;

  const venta = (glosa: string, base: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-20`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: base * 1.18, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: base },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: base * 0.18 },
    ],
  });

  const costoVentas = (glosa: string, importe: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-21`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '69111', accountName: 'Costo de ventas', debitAmount: importe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '20111', accountName: 'Mercaderias', debitAmount: 0, creditAmount: importe },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const getReporte = (ruta: string) =>
    http()
      .get(`/api/v1/accounting/${ruta}?period=${PERIODO}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-04');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();

    // Venta de 1000 (IGV 180) y costo de ventas de 400.
    await postAsiento(venta(nuevaGlosa(), 1000)).expect(201);
    await postAsiento(costoVentas(nuevaGlosa(), 400)).expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-04-01 · el balance de comprobación cuadra y refleja las cuentas con movimiento', async () => {
    const respuesta = await getReporte('trial-balance').expect(200);

    expect(Number(respuesta.body.totalDebit)).toBeCloseTo(1580, 2);
    expect(Number(respuesta.body.totalCredit)).toBeCloseTo(1580, 2);
    expect(String(respuesta.body.period)).toBe(PERIODO);

    const codigos = (respuesta.body.rows ?? []).map((fila: { accountCode: string }) => fila.accountCode);
    expect(codigos).toContain('12121');
    expect(codigos).toContain('70111');
    expect(codigos).toContain('69111');
  });

  it('CF-CON-04-02 · el estado de resultados separa ingreso y costo y calcula el resultado bruto', async () => {
    const respuesta = await getReporte('income-statement').expect(200);

    expect(Number(respuesta.body.resultadoBruto)).toBeCloseTo(600, 2);

    const grupos = respuesta.body.groups ?? respuesta.body.grupos ?? [];
    const ingresos = grupos.find((grupo: { key: string }) => grupo.key === 'ingresos');
    expect(ingresos).toBeTruthy();
    expect(Number(ingresos.total)).toBeCloseTo(1000, 2);

    const costo = grupos.find((grupo: { key: string }) => grupo.key === 'costoVentas');
    expect(costo).toBeTruthy();
    expect(Number(costo.total)).toBeCloseTo(400, 2);
  });

  it('CF-CON-04-03 · el balance general devuelve la estructura de activo, pasivo y patrimonio', async () => {
    const respuesta = await getReporte('balance-sheet').expect(200);

    expect(respuesta.body).toBeTruthy();
    // La respuesta expone las secciones del balance; al menos una debe tener filas
    // porque hay saldo en 12121 y 20111.
    const texto = JSON.stringify(respuesta.body);
    expect(texto).toContain('12121');
  });
});
