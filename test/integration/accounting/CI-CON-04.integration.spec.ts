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
 * CI-CON-04 — Período contable: cierre, bloqueo de escritura y reapertura.
 *
 * Costuras verificadas:
 * - `GenerateAccountingEntryUseCase` consulta `findPeriod` antes de escribir y
 *   rechaza el período `CERRADO`.
 * - `CloseAccountingPeriodUseCase` recorre los asientos persistidos y rechaza el
 *   cierre si alguno está descuadrado o tiene menos de dos líneas.
 * - `ReopenAccountingPeriodUseCase` exige motivo, deja traza de quién reabrió y
 *   por qué, y persiste el nuevo estado.
 */
describeWithDatabase('CI-CON-04 · Período contable: cierre, bloqueo y reapertura', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  const PERIODO = '2026-06';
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

  const nuevaGlosa = () => `CI-CON-04-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-12`,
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

  const cerrarPeriodo = () =>
    http()
      .post(`/api/v1/accounting/periods/${PERIODO}/close`)
      .set('Authorization', `Bearer ${token}`);

  const reabrirPeriodo = (cuerpo: Record<string, unknown>) =>
    http()
      .post(`/api/v1/accounting/periods/${PERIODO}/reopen`)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);

  const periodoEnBase = () =>
    ctx.prisma.accountingPeriod.findFirst({
      where: { company_id: companyId, period: PERIODO },
    });

  const asientosDelPeriodo = () =>
    ctx.prisma.accountingEntry.count({
      where: { company_id: companyId, period: PERIODO },
    });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-04');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();

    // Un asiento válido para que el período exista antes de cerrarlo.
    await postAsiento(asiento(nuevaGlosa(), 1180.0, 1000.0, 180.0)).expect(201);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-04-01 · cerrar el período bloquea nuevas escrituras sin perder los asientos existentes', async () => {
    const antes = await asientosDelPeriodo();

    const cierre = await cerrarPeriodo().expect(200);
    expect(cierre.body.status ?? cierre.body.period?.status).toBe('CERRADO');

    const periodo = await periodoEnBase();
    expect(periodo!.status).toBe('CERRADO');
    expect(periodo!.closed_at).not.toBeNull();

    // La escritura se rechaza con 400 y no deja rastro en la base.
    const rechazo = await postAsiento(asiento(nuevaGlosa(), 59.0, 50.0, 9.0));
    expect(rechazo.status).toBe(400);
    expect(String(rechazo.body.message ?? '')).toContain(PERIODO);

    expect(await asientosDelPeriodo()).toBe(antes);
  });

  it('CI-CON-04-02 · reabrir exige un motivo de al menos diez caracteres y deja traza auditada', async () => {
    // Sin motivo: rechazo.
    const sinMotivo = await reabrirPeriodo({});
    expect(sinMotivo.status).toBe(400);
    expect(String(sinMotivo.body.message ?? '')).toContain('motivo');

    // Motivo demasiado corto: también se rechaza.
    const corto = await reabrirPeriodo({ motivo: 'error' });
    expect(corto.status).toBe(400);

    // Con motivo válido: el período vuelve a ABIERTO y queda registrado.
    const motivo = `Reapertura CI-CON-04 ${runSuffix}`;
    const ok = await reabrirPeriodo({ motivo }).expect(200);
    const cuerpo = ok.body.period ?? ok.body;
    expect(cuerpo.status).toBe('ABIERTO');

    const periodo = await periodoEnBase();
    expect(periodo!.status).toBe('ABIERTO');
    expect(periodo!.reopen_reason).toBe(motivo);
    expect(periodo!.reopened_at).not.toBeNull();

    // Y vuelve a admitir escritura.
    await postAsiento(asiento(nuevaGlosa(), 236.0, 200.0, 36.0)).expect(201);
  });

  it('CI-CON-04-03 · un asiento descuadrado en el período impide el cierre y lo identifica', async () => {
    // Se inserta directamente por Prisma (saltando la validación del caso de
    // uso) para reproducir el descuadre que el cierre debe detectar.
    const descuadrado = await ctx.prisma.accountingEntry.create({
      data: {
        company_id: companyId,
        period: PERIODO,
        entry_number: 900,
        entry_date: new Date(`${PERIODO}-20`),
        glosa: `DESCUADRADO-${runSuffix}`,
        source_module: 'MANUAL',
        journal_code: 'OPV',
        total_debit: 100,
        total_credit: 90,
        is_balanced: false,
        status: 'ASENTADO',
        lines: {
          create: [
            { line_order: 1, account_code: '12121', account_name: 'CxC', debit_amount: 100, credit_amount: 0 },
            { line_order: 2, account_code: '70111', account_name: 'Ventas', debit_amount: 0, credit_amount: 90 },
          ],
        },
      },
    });

    const cierre = await cerrarPeriodo();
    expect(cierre.status).toBe(400);
    const mensaje = String(cierre.body.message ?? '');
    expect(mensaje).toContain('No se puede cerrar');
    // El mensaje identifica el asiento concreto para corregirlo.
    expect(mensaje).toContain(String(descuadrado.entry_number));

    // El período no quedó cerrado a medias.
    const periodo = await periodoEnBase();
    expect(periodo!.status).toBe('ABIERTO');

    // Limpieza del asiento inducido para no contaminar otros escenarios.
    await ctx.prisma.accountingEntry.delete({ where: { id: descuadrado.id } });
  });
});
