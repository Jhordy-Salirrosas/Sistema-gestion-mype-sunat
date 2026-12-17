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
 * CI-CON-08 — Exportación del libro PLE desde los asientos persistidos.
 *
 * Costura verificada: `POST /ple/export` → `GetAccountingEntriesUseCase` (lee
 * asientos de PostgreSQL) → `ExportPleTxtUseCase` → trama de texto con el
 * nombre oficial del archivo.
 *
 * La prueba comprueba que la trama se construye con los datos persistidos —no
 * con datos en memoria— y que el número de registros coincide con los asientos
 * del período.
 */
describeWithDatabase('CI-CON-08 · Exportación PLE desde asientos persistidos', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let companyRuc: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const pleUrl = '/api/v1/accounting/ple/export';
  const PERIODO = '2026-10';
  const YEAR = 2026;
  const MONTH = 10;
  const BOOK = '050100';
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

  const nuevaGlosa = () => `CI-CON-08-${runSuffix}-${++seq}`;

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

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const exportar = (periodoAnio: number, periodoMes: number) =>
    http()
      .post(pleUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        companyId,
        companyRuc,
        year: periodoAnio,
        month: periodoMes,
        bookCode: BOOK,
      });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-08');
    companyId = company.id;
    // createTestCompany genera un RUC correlativo que no pasa la validación
    // módulo 11 que exige el PLE. Se usa un RUC válido de prueba.
    companyRuc = '20614142503';
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-08-01 · la trama trae un registro por asiento persistido y el nombre oficial del archivo', async () => {
    await postAsiento(asiento(nuevaGlosa(), 1180.0, 1000.0, 180.0)).expect(201);
    await postAsiento(asiento(nuevaGlosa(), 236.0, 200.0, 36.0)).expect(201);

    const response = await exportar(YEAR, MONTH).expect(200);

    const nombre = String(response.body.fileName ?? '');
    const contenido = String(response.body.content ?? '');

    // Nombre oficial PLE: RUC + libro + año + mes + correlativo.
    expect(nombre).toContain(companyRuc);
    expect(nombre).toContain(BOOK);
    expect(nombre).toContain(String(YEAR));
    expect(nombre).toContain(String(MONTH).padStart(2, '0'));

    // El Libro Diario PLE 5.1 genera un registro por LÍNEA de asiento, no por
    // asiento: dos asientos de tres líneas producen seis registros.
    expect(Number(response.body.recordsCount)).toBe(6);

    const lineasDeRegistro = contenido
      .split(/\r?\n/)
      .filter((linea) => linea.trim().length > 0);
    expect(lineasDeRegistro).toHaveLength(6);

    // El formato PLE usa el separador «|» y cierra cada registro con «|». El RUC
    // no se repite en el cuerpo: va en el nombre del archivo (verificado arriba).
    for (const linea of lineasDeRegistro) {
      expect(linea).toContain('|');
      expect(linea.endsWith('|')).toBe(true);
      // El período abre el registro: YYYYMM + correlativo del libro.
      expect(linea.startsWith('202610')).toBe(true);
    }

    // Las cuentas del asiento están en la trama.
    expect(contenido).toContain('12121');
    expect(contenido).toContain('70111');
    expect(contenido).toContain('401111');

    // Los importes de la trama coinciden con los asientos persistidos.
    const textoCompleto = lineasDeRegistro.join('|');
    expect(textoCompleto).toContain('1180.00');
    expect(textoCompleto).toContain('236.00');
  });

  it('CI-CON-08-02 · un período sin asientos devuelve la trama sin registros', async () => {
    const response = await exportar(YEAR, 2).expect(200);

    expect(Number(response.body.recordsCount)).toBe(0);
    const contenido = String(response.body.content ?? '');
    const registros = contenido.split(/\r?\n/).filter((linea) => linea.trim().length > 0);
    expect(registros).toHaveLength(0);

    // El nombre del archivo se genera igual, aunque no haya datos.
    expect(String(response.body.fileName ?? '')).toContain(companyRuc);
  });
});
