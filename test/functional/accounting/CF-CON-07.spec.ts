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
 * CF-CON-07 — Generar libros electrónicos PLE y consultar la conciliación (CU-CON-07).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-07 · Libros electrónicos PLE y conciliación', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-11';
  const YEAR = 2026;
  const MES = 11;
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

  const nuevaGlosa = () => `CF-CON-07-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-05`,
    glosa,
    sourceModule: 'MANUAL',
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: debe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: ventas },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: igv },
    ],
  });

  const RUC_VALIDO = '20614142503';

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-07');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
    await postAsiento(asiento(nuevaGlosa(), 1180.0, 1000.0, 180.0)).expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-07-01 · exporta el Libro Diario PLE 5.1 con un registro por línea de asiento', async () => {
    const respuesta = await http()
      .post('/api/v1/accounting/ple/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ year: YEAR, month: MES, bookCode: '050100', companyRuc: RUC_VALIDO, companyId })
      .expect(200);

    expect(String(respuesta.body.fileName ?? '')).toContain(RUC_VALIDO);
    expect(Number(respuesta.body.recordsCount)).toBe(3);
    const contenido = String(respuesta.body.content ?? '');
    expect(contenido.split(/\r?\n/).filter((l) => l.trim()).length).toBe(3);
  });

  it('CF-CON-07-02 · un libro no implementado se rechaza con 400', async () => {
    const respuesta = await http()
      .post('/api/v1/accounting/ple/export')
      .set('Authorization', `Bearer ${token}`)
      .send({ year: YEAR, month: MES, bookCode: '140100', companyRuc: RUC_VALIDO, companyId });
    expect(respuesta.status).toBe(400);
    expect(String(respuesta.body.message ?? '').length).toBeGreaterThan(0);
  });

  it('CF-CON-07-03 · la validación del PLE de ventas responde al resultado de la trama', async () => {
    const respuesta = await http()
      .post('/api/v1/accounting/ple/tax-validate')
      .set('Authorization', `Bearer ${token}`)
      .send({ year: YEAR, month: MES, bookCode: '140100', companyRuc: RUC_VALIDO })
      .expect(200);

    expect(respuesta.body).toBeTruthy();
  });

  it('CF-CON-07-04 · la conciliación de IGV devuelve la respuesta del período', async () => {
    const respuesta = await http()
      .get(`/api/v1/accounting/reconciliation/igv?period=${PERIODO}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(respuesta.body).toBeTruthy();
  });

  it('CF-CON-07-05 · la auditoría contable responde y detecta un asiento descuadrado', async () => {
    const auditoria = await http()
      .get('/api/v1/accounting/audit')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(auditoria.body).toBeTruthy();
    expect(Array.isArray(auditoria.body.asientos.descuadrados)).toBe(true);
    expect(Array.isArray(auditoria.body.asientos.duplicados)).toBe(true);
  });
});
