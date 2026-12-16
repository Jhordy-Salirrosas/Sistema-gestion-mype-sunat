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
 * CI-CON-02 — Idempotencia del asiento.
 *
 * Costura verificada: `AccountingController.createEntry` → `GenerateAccountingEntryUseCase`
 * → `findByIdempotencyKey` → `@@unique([company_id, idempotency_key])` en PostgreSQL
 * → recuperación del asiento existente ante el conflicto `P2002`.
 *
 * El reintento de un envío no debe duplicar el asiento ni consumir un número de
 * asiento adicional. Se comprueba por HTTP y contra la base.
 */
describeWithDatabase('CI-CON-02 · Idempotencia del asiento', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  /** Período propio de esta suite, distinto al de CI-CON-01. */
  const PERIODO = '2026-04';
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

  const nuevaGlosa = () => `CI-CON-02-${runSuffix}-${++seq}`;

  const asiento = (
    glosa: string,
    idempotencyKey: string | undefined,
    debe: number,
    ventas: number,
    igv: number,
  ) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-20`,
    glosa,
    sourceModule: 'MANUAL',
    ...(idempotencyKey ? { idempotencyKey } : {}),
    lines: [
      { lineOrder: 1, accountCode: '12121', accountName: 'CxC', debitAmount: debe, creditAmount: 0 },
      { lineOrder: 2, accountCode: '70111', accountName: 'Ventas', debitAmount: 0, creditAmount: ventas },
      { lineOrder: 3, accountCode: '401111', accountName: 'IGV', debitAmount: 0, creditAmount: igv },
    ],
  });

  const postAsiento = (cuerpo: Record<string, unknown>) =>
    http().post(entriesUrl).set('Authorization', `Bearer ${token}`).send(cuerpo);

  const asientosDeLaEmpresa = () =>
    ctx.prisma.accountingEntry.findMany({
      where: { company_id: companyId },
      orderBy: { entry_number: 'asc' },
      select: { id: true, entry_number: true, glosa: true, idempotency_key: true },
    });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-02');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-02-01 · el mismo envío dos veces produce un solo asiento y devuelve el mismo id', async () => {
    const glosa = nuevaGlosa();
    const clave = `IDEM-${runSuffix}-01`;
    const cuerpo = asiento(glosa, clave, 1180.0, 1000.0, 180.0);

    const primera = await postAsiento(cuerpo).expect(201);
    const segunda = await postAsiento(cuerpo).expect(201);

    // La segunda respuesta es el mismo asiento, no una copia.
    expect(segunda.body.id).toBe(primera.body.id);
    expect(segunda.body.entryNumber).toBe(primera.body.entryNumber);

    const asientos = await asientosDeLaEmpresa();
    expect(asientos).toHaveLength(1);
    expect(asientos[0].idempotency_key).toBe(clave);

    // Un solo juego de líneas: el reintento no agregó líneas huérfanas.
    const lineas = await ctx.prisma.accountingLine.count({
      where: { entry: { company_id: companyId } },
    });
    expect(lineas).toBe(3);
  });

  it('CI-CON-02-02 · la misma clave con importes distintos devuelve el asiento original, no lo sobrescribe', async () => {
    const glosaOriginal = nuevaGlosa();
    const clave = `IDEM-${runSuffix}-02`;

    const primera = await postAsiento(
      asiento(glosaOriginal, clave, 500.0, 423.73, 76.27),
    ).expect(201);

    // Segundo envío con la misma clave y contenido distinto.
    const segunda = await postAsiento(
      asiento(nuevaGlosa(), clave, 999.0, 846.61, 152.39),
    ).expect(201);

    expect(segunda.body.id).toBe(primera.body.id);

    const asientos = await asientosDeLaEmpresa();
    const conLaClave = asientos.filter((a) => a.idempotency_key === clave);
    expect(conLaClave).toHaveLength(1);

    // El importe persistido sigue siendo el del primer envío.
    const entry = await ctx.prisma.accountingEntry.findUnique({
      where: { id: primera.body.id },
      include: { lines: true },
    });
    expect(entry!.total_debit.toString()).toBe('500');
    expect(entry!.total_credit.toString()).toBe('500');
    expect(Number(entry!.lines[0].debit_amount)).toBeCloseTo(500, 2);
  });

  it('CI-CON-02-03 · claves distintas producen asientos distintos con numeración consecutiva', async () => {
    const primera = await postAsiento(
      asiento(nuevaGlosa(), `IDEM-${runSuffix}-03A`, 118.0, 100.0, 18.0),
    ).expect(201);
    const segunda = await postAsiento(
      asiento(nuevaGlosa(), `IDEM-${runSuffix}-03B`, 236.0, 200.0, 36.0),
    ).expect(201);

    expect(segunda.body.id).not.toBe(primera.body.id);
    expect(segunda.body.entryNumber).toBe(Number(primera.body.entryNumber) + 1);

    const asientos = await asientosDeLaEmpresa();
    const numeros = asientos.map((a) => a.entry_number);
    expect(new Set(numeros).size).toBe(numeros.length);
  });
});
