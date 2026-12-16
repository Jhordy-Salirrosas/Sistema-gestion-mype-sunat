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
 * CF-CON-02 — Registrar y consultar asientos del Libro Diario (CU-CON-02).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-02 · Libro Diario y asientos contables', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-11';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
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

  const nuevaGlosa = () => `CF-CON-02-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number, clave?: string) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-15`,
    glosa,
    sourceModule: 'MANUAL',
    ...(clave ? { idempotencyKey: clave } : {}),
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: debe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: ventas },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: igv },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const getEntries = (periodo = PERIODO) =>
    http()
      .get(`${entriesUrl}?period=${periodo}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-02');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-02-01 · registra un asiento cuadrado y lo devuelve en el Diario del período', async () => {
    const glosa = nuevaGlosa();
    const respuesta = await postAsiento(asiento(glosa, 1180.0, 1000.0, 180.0)).expect(201);

    expect(respuesta.body.id).toBeTruthy();
    expect(respuesta.body.entryNumber).toBeGreaterThan(0);
    expect(respuesta.body.period).toBe(PERIODO);

    const listado = await getEntries().expect(200);
    expect(Array.isArray(listado.body)).toBe(true);
    const encontrado = listado.body.find((a: { glosa: string }) => a.glosa === glosa);
    expect(encontrado).toBeTruthy();
    const lineas = encontrado.lines as Array<{ debitAmount: number; creditAmount: number }>;
    const totalDebe = lineas.reduce((suma, linea) => suma + Number(linea.debitAmount || 0), 0);
    expect(totalDebe).toBeCloseTo(1180, 2);
  });

  it('CF-CON-02-02 · un asiento descuadrado se rechaza con 400 y no aparece en el Diario', async () => {
    const glosa = nuevaGlosa();
    const respuesta = await postAsiento(asiento(glosa, 1180.55, 1000.47, 180.05));
    expect(respuesta.status).toBe(400);
    expect(String(respuesta.body.message ?? '')).toContain('Descuadre');

    const listado = await getEntries().expect(200);
    expect(listado.body.some((a: { glosa: string }) => a.glosa === glosa)).toBe(false);
  });

  it('CF-CON-02-03 · una cuenta que no existe en el catálogo se rechaza con 400', async () => {
    const glosa = nuevaGlosa();
    const respuesta = await postAsiento({
      ...asiento(glosa, 100, 84.75, 15.25),
      lines: [
        { lineOrder: 1, accountCode: '999999', accountName: 'Inexistente', debitAmount: 100, creditAmount: 0 },
        { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: 84.75 },
        { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: 15.25 },
      ],
    });
    expect(respuesta.status).toBe(400);
    expect(String(respuesta.body.message ?? '')).toContain('999999');
  });

  it('CF-CON-02-04 · el reintento con la misma clave de idempotencia devuelve el mismo asiento', async () => {
    const glosa = nuevaGlosa();
    const clave = `CF-CON-02-IDEM-${runSuffix}`;

    const primera = await postAsiento(asiento(glosa, 500.0, 423.73, 76.27, clave)).expect(201);
    const segunda = await postAsiento(asiento(glosa, 500.0, 423.73, 76.27, clave)).expect(201);

    expect(segunda.body.id).toBe(primera.body.id);
    expect(segunda.body.entryNumber).toBe(primera.body.entryNumber);
  });

  it('CF-CON-02-05 · el asiento manual exige subcuentas hoja, no cuentas de mayor', async () => {
    const glosa = nuevaGlosa();
    const respuesta = await postAsiento({
      ...asiento(glosa, 100, 84.75, 15.25),
      lines: [
        { lineOrder: 1, accountCode: '1212', accountName: 'Cuenta de mayor', debitAmount: 100, creditAmount: 0 },
        { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: 84.75 },
        { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: 15.25 },
      ],
    });
    expect(respuesta.status).toBe(400);
    expect(String(respuesta.body.message ?? '')).toContain('subcuenta');
  });
});
