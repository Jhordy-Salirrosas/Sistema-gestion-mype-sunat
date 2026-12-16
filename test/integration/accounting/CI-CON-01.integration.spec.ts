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
 * `test/setup.ts` (configuración principal de Jest) fija `DATABASE_URL` a una
 * URL simulada; esta suite de integración necesita el PostgreSQL real de
 * pruebas. Se re-apunta dentro del propio spec para no tocar el helper.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-CON-01 — Asiento manual: cuadre Decimal y atomicidad.
 *
 * Costura verificada: `AccountingController.createEntry` → `GenerateAccountingEntryUseCase`
 * → `DoubleEntryRule` → `PrismaAccountingRepository.saveEntry` → PostgreSQL
 * (`accounting_entries` + `accounting_lines` en un único `create` anidado).
 *
 * Se recorre por HTTP (la única entrada que expone el caso de uso) y se
 * inspecciona el resultado con Prisma. Los importes llevan centavos a propósito:
 * el objetivo es comprobar que la columna `numeric(14,2)` no pierde precisión y
 * que un asiento rechazado no deja cabecera ni líneas huérfanas.
 */
describeWithDatabase('CI-CON-01 · Asiento manual: cuadre Decimal y atomicidad', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const entriesUrl = '/api/v1/accounting/entries';
  /** Período fijo por corrida: no depende del mes en curso del servidor. */
  const PERIODO = '2026-03';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  /**
   * El catálogo PCGE es global y lo siembra `prisma/seed`. La suite no depende
   * de que el seed se haya ejecutado en la base de pruebas: hace `upsert` de las
   * tres cuentas que usa, de modo que puede correr sobre una base recién
   * migrada.
   */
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

  /** Glosa única por escenario: es la clave con la que se busca el asiento en BD. */
  const nuevaGlosa = () => `CI-CON-01-${runSuffix}-${++seq}`;

  const asiento = (glosa: string, debe: number, ventas: number, igv: number) => ({
    period: PERIODO,
    entryDate: `${PERIODO}-15`,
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

  const buscarPorGlosa = (glosa: string) =>
    ctx.prisma.accountingEntry.findFirst({
      where: { company_id: companyId, glosa },
      include: { lines: true },
    });

  const contar = async () => ({
    asientos: await ctx.prisma.accountingEntry.count({ where: { company_id: companyId } }),
    lineas: await ctx.prisma.accountingLine.count({
      where: { entry: { company_id: companyId } },
    }),
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-01');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-01-01 · persiste cabecera y líneas con los totales exactos, sin perder centavos', async () => {
    const glosa = nuevaGlosa();
    // 1180,55 = 1000,47 + 180,08: importes con centavos para forzar Decimal.
    const response = await postAsiento(asiento(glosa, 1180.55, 1000.47, 180.08)).expect(201);

    // La respuesta del caso de uso es el asiento persistido.
    expect(response.body.id).toBeTruthy();
    expect(response.body.entryNumber).toBeGreaterThan(0);

    const entry = await buscarPorGlosa(glosa);
    expect(entry).not.toBeNull();
    expect(entry!.company_id).toBe(companyId);
    expect(entry!.period).toBe(PERIODO);
    expect(entry!.source_module).toBe('MANUAL');
    expect(entry!.status).toBe('ASENTADO');

    // Cuadre exacto contra columnas numeric(14,2).
    expect(entry!.total_debit.toString()).toBe('1180.55');
    expect(entry!.total_credit.toString()).toBe('1180.55');
    expect(entry!.is_balanced).toBe(true);

    // Las tres líneas quedaron enlazadas a la misma cabecera.
    expect(entry!.lines).toHaveLength(3);
    expect(entry!.lines.every((linea) => linea.entry_id === entry!.id)).toBe(true);

    const sumaDebe = entry!.lines.reduce((total, linea) => total + Number(linea.debit_amount), 0);
    const sumaHaber = entry!.lines.reduce((total, linea) => total + Number(linea.credit_amount), 0);
    expect(sumaDebe).toBeCloseTo(1180.55, 2);
    expect(sumaHaber).toBeCloseTo(1180.55, 2);

    // Cada línea conserva su cuenta y su importe con centavos.
    const porCuenta = new Map(entry!.lines.map((linea) => [linea.account_code, linea] as const));
    expect(Number(porCuenta.get('12121')!.debit_amount)).toBeCloseTo(1180.55, 2);
    expect(Number(porCuenta.get('70111')!.credit_amount)).toBeCloseTo(1000.47, 2);
    expect(Number(porCuenta.get('401111')!.credit_amount)).toBeCloseTo(180.08, 2);

    // No hay líneas huérfanas en toda la base de pruebas.
    const huerfanas = await ctx.prisma.$queryRawUnsafe<Array<{ total: number }>>(
      `select count(*)::int as total
         from accounting_lines l
         left join accounting_entries e on e.id = l.entry_id
        where e.id is null`,
    );
    expect(huerfanas[0].total).toBe(0);
  });

  it('CI-CON-01-02 · un asiento descuadrado responde 400 y no deja cabecera ni líneas', async () => {
    const antes = await contar();
    const glosa = nuevaGlosa();

    // Descuadre de 0,05: supera la tolerancia centesimal de la regla de dominio.
    const response = await postAsiento(asiento(glosa, 1180.55, 1000.47, 180.03));
    expect(response.status).toBe(400);
    expect(String(response.body.message ?? '')).toContain('Descuadre');

    const despues = await contar();
    expect(despues.asientos).toBe(antes.asientos);
    expect(despues.lineas).toBe(antes.lineas);

    const entry = await buscarPorGlosa(glosa);
    expect(entry).toBeNull();
  });

  it('CI-CON-01-03 · un descuadre de exactamente 0,01 entra en la tolerancia (hallazgo: se persiste con is_balanced en false)', async () => {
    const glosa = nuevaGlosa();

    // Hallazgo confirmado en ejecución (2026-12-12): `DoubleEntryRule` rechaza
    // solo cuando la diferencia es MAYOR que 0,01, así que un descuadre de un
    // céntimo pasa la validación de dominio. `saveEntry` calcula `is_balanced`
    // con un umbral más estricto (< 0,001), de modo que el asiento se persiste
    // marcado como no balanceado. El cierre del período tampoco lo detecta.
    await postAsiento(asiento(glosa, 1180.55, 1000.47, 180.07)).expect(201);

    const entry = await buscarPorGlosa(glosa);
    expect(entry).not.toBeNull();
    expect(entry!.is_balanced).toBe(false);
    expect(entry!.total_debit.toString()).toBe('1180.55');
    expect(entry!.total_credit.toString()).toBe('1180.54');
    // Diferencia real de un céntimo, persistida.
    expect(Number(entry!.total_debit) - Number(entry!.total_credit)).toBeCloseTo(0.01, 2);

    // El cierre del período tampoco lo bloquea: su umbral también es 0,01
    // (rechaza solo si la diferencia es mayor). Se documenta el comportamiento
    // real sin corregirlo en la prueba.
    const cierre = await http()
      .post(`/api/v1/accounting/periods/${PERIODO}/close`)
      .set('Authorization', `Bearer ${token}`);
    expect(cierre.status).toBe(200);

    const periodo = await ctx.prisma.accountingPeriod.findFirst({
      where: { company_id: companyId, period: PERIODO },
    });
    expect(periodo!.status).toBe('CERRADO');
  });
});
