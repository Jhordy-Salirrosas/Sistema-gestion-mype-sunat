import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';
import { RegisterInvoiceAccountingEntryUseCase } from '../../../src/modules/accounting/application/use-cases/registerInvoiceAccountingEntryUseCase';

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
 * CI-CON-07 — Asiento automático de un comprobante aceptado.
 *
 * Costura verificada: `RegisterInvoiceAccountingEntryUseCase` → `existsBySourceReference`
 * → `GenerateAccountingEntryUseCase` → `accounting_entries` con
 * `source_module = 'INVOICES'` y `source_reference_id = <id del comprobante>`.
 *
 * Se invoca el caso de uso desde el contenedor de Nest (no por HTTP) porque es
 * la costura que usa el módulo de facturación al aceptar un comprobante: la
 * prueba verifica la escritura contable y su idempotencia, no la firma XML ni el
 * envío a SUNAT.
 */
describeWithDatabase('CI-CON-07 · Asiento automático de facturación', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let registrar: RegisterInvoiceAccountingEntryUseCase;

  const PERIODO = '2026-09';
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const cuentas = [
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: '1', nature: 'Deudora', level: 5 },
    { code: '70121', name: 'VENTAS GRAVADAS', element: '7', nature: 'Acreedora', level: 5 },
    { code: '40111', name: 'IGV - CUENTA PROPIA', element: '4', nature: 'Acreedora', level: 5 },
    { code: '401119', name: 'OTROS TRIBUTOS POR PAGAR', element: '4', nature: 'Acreedora', level: 6 },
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

  const nuevoComprobante = () => {
    seq += 1;
    return {
      companyId,
      invoiceId: `INV-${runSuffix}-${seq}`,
      tipoComprobante: '01',
      serie: 'F001',
      correlativo: seq,
      fechaEmision: `${PERIODO}-22`,
      cliente: 'Cliente de prueba',
      base: 1000,
      igv: 180,
      total: 1180,
    };
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-con-07');
    companyId = company.id;
    await sembrarCatalogo();
    registrar = ctx.app.get(RegisterInvoiceAccountingEntryUseCase);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-CON-07-01 · un comprobante aceptado genera su asiento cuadrado y lo vincula al comprobante', async () => {
    const comprobante = nuevoComprobante();

    const entry = await registrar.execute(comprobante);
    expect(entry).not.toBeNull();

    const persistido = await ctx.prisma.accountingEntry.findFirst({
      where: { company_id: companyId, source_reference_id: comprobante.invoiceId },
      include: { lines: true },
    });

    expect(persistido).not.toBeNull();
    expect(persistido!.source_module).toBe('INVOICES');
    expect(persistido!.period).toBe(PERIODO);
    expect(persistido!.is_balanced).toBe(true);

    // Venta gravada: 1180 = 1000 + 180.
    expect(Number(persistido!.total_debit)).toBeCloseTo(1180, 2);
    expect(Number(persistido!.total_credit)).toBeCloseTo(1180, 2);
    expect(persistido!.lines).toHaveLength(3);

    const porCuenta = new Map(
      persistido!.lines.map((linea) => [linea.account_code, linea] as const),
    );
    expect(Number(porCuenta.get('12121')!.debit_amount)).toBeCloseTo(1180, 2);
    expect(Number(porCuenta.get('70121')!.credit_amount)).toBeCloseTo(1000, 2);
    expect(
      Number(porCuenta.get('40111')!.credit_amount) +
        Number(porCuenta.get('401119')?.credit_amount ?? 0),
    ).toBeCloseTo(180, 2);
  });

  it('CI-CON-07-02 · reprocesar el mismo comprobante no duplica el asiento', async () => {
    const comprobante = nuevoComprobante();

    const primera = await registrar.execute(comprobante);
    expect(primera).not.toBeNull();

    // Segundo procesamiento del mismo comprobante (reintento del módulo de
    // facturación): el caso de uso corta por `existsBySourceReference`.
    const segunda = await registrar.execute(comprobante);
    expect(segunda).toBeNull();

    const asientos = await ctx.prisma.accountingEntry.count({
      where: { company_id: companyId, source_reference_id: comprobante.invoiceId },
    });
    expect(asientos).toBe(1);

    const lineas = await ctx.prisma.accountingLine.count({
      where: {
        entry: { company_id: companyId, source_reference_id: comprobante.invoiceId },
      },
    });
    expect(lineas).toBe(3);
  });

  it('CI-CON-07-03 · una nota de crédito o un comprobante sin montos válidos no genera asiento', async () => {
    const notaCredito = { ...nuevoComprobante(), tipoComprobante: '07' };
    expect(await registrar.execute(notaCredito)).toBeNull();

    const sinMontos = { ...nuevoComprobante(), base: 0, igv: 0, total: 0 };
    expect(await registrar.execute(sinMontos)).toBeNull();

    const asientos = await ctx.prisma.accountingEntry.count({
      where: {
        company_id: companyId,
        source_reference_id: { in: [notaCredito.invoiceId, sinMontos.invoiceId] },
      },
    });
    expect(asientos).toBe(0);
  });
});
