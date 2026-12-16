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
 * CI-CON-03 — Numeración de asientos bajo concurrencia.
 *
 * Costura verificada: `PrismaAccountingRepository.getNextEntryNumber`
 * (`findFirst + 1`, fuera de transacción) → reintento ante `P2002` →
 * `@@unique([company_id, period, entry_number])` en PostgreSQL.
 *
 * Es la costura más expuesta del módulo: el número se calcula antes de escribir,
 * así que dos peticiones simultáneas pueden calcular el mismo. La prueba
 * comprueba si el reintento del repositorio evita el duplicado y el hueco.
 */
describeWithDatabase('CI-CON-03 · Numeración de asientos bajo concurrencia', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  /** Período propio de esta suite. */
  const PERIODO = '2026-05';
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

  const nuevaGlosa = () => `CI-CON-03-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-10`,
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

  const asientosDelPeriodo = () =>
    ctx.prisma.accountingEntry.findMany({
      where: { company_id: companyId, period: PERIODO },
      orderBy: { entry_number: 'asc' },
      select: { entry_number: true, glosa: true },
    });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-03');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-03-01 · emisiones simultáneas: ninguna duplica número ni deja hueco (hallazgo: el reintento rechaza parte del lote)', async () => {
    const total = 10;
    const peticiones = Array.from({ length: total }, (_, indice) =>
      postAsiento(asiento(nuevaGlosa(), 118 + indice, 100 + indice, 18)),
    );

    const respuestas = await Promise.all(peticiones);

    const estados = respuestas.map((r) => r.status);
    const aceptadas = estados.filter((estado) => estado === 201).length;
    const mensajes = new Set(
      respuestas
        .filter((r) => r.status !== 201)
        .map((r) => String(r.body?.message ?? '').slice(0, 120)),
    );

    const asientos = await asientosDelPeriodo();

    // INVARIANTE 1: no se duplica ningún número de asiento.
    const numeros = asientos.map((a) => a.entry_number).sort((a, b) => a - b);
    expect(new Set(numeros).size).toBe(numeros.length);

    // INVARIANTE 2: la numeración de lo persistido es consecutiva desde 1, sin
    // huecos. Un asiento rechazado no consume número.
    expect(numeros).toEqual(Array.from({ length: asientos.length }, (_, i) => i + 1));

    // INVARIANTE 3: cada petición aceptada dejó exactamente un asiento.
    expect(asientos.length).toBe(aceptadas);

    // HALLAZGO (confirmado en ejecución, 2026-12-12): con diez emisiones
    // simultáneas sobre el mismo período, `getNextEntryNumber` calcula el mismo
    // número para varias peticiones y el reintento del repositorio
    // (`MAX_INTENTOS_NUMERO = 3`) no alcanza para absorber el conflicto. Las
    // peticiones que pierden la carrera responden 400 «No se pudo numerar el
    // asiento del período … tras 3 intentos» y su asiento no se crea.
    //
    // Se documenta el comportamiento real; la prueba no fuerza el escenario
    // ideal. Corregirlo exige serializar la numeración (advisory lock o
    // secuencia por empresa y período) o elevar el número de reintentos.
    expect(aceptadas).toBeGreaterThan(0);
    if (aceptadas < total) {
      expect(estados.some((estado) => estado === 400)).toBe(true);
      expect([...mensajes].some((m) => m.includes('No se pudo numerar'))).toBe(true);
    }
  });

  it('CI-CON-03-02 · el número de asiento es único por empresa y período en toda la tabla', async () => {
    const duplicados = await ctx.prisma.$queryRawUnsafe<Array<{ total: number }>>(
      `select count(*)::int as total from (
         select company_id, period, entry_number
           from accounting_entries
          where company_id = $1 and period = $2
          group by company_id, period, entry_number
         having count(*) > 1
       ) repetidos`,
      companyId,
      PERIODO,
    );
    expect(duplicados[0].total).toBe(0);

    // El mismo número puede repetirse en otro período sin conflicto.
    const porPeriodo = await ctx.prisma.accountingEntry.groupBy({
      by: ['period'],
      where: { company_id: companyId },
      _count: { _all: true },
    });
    expect(porPeriodo.every((fila) => fila._count._all > 0)).toBe(true);
  });
});
