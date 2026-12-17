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
 * CF-CON-06 — Reglas de contabilización, mapeos y cuentas de tesorería (CU-CON-06).
 *
 * Base real: PostgreSQL de pruebas (TEST_DATABASE_URL), sin dobles de Prisma.
 */
describeWithDatabase('CF-CON-06 · Reglas de contabilización y mapeos', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const rulesUrl = '/api/v1/accounting/rules';
  const mappingsUrl = '/api/v1/accounting/mappings';
  const treasuryUrl = '/api/v1/accounting/treasury-accounts';
  const runSuffix = Date.now().toString().slice(-5);

  const http = () => request(ctx.app.getHttpServer() as App);

  const cuentas = [
    { code: '12121', name: 'CUENTAS POR COBRAR COMERCIALES - TERCEROS', element: 'Activo', nature: 'Deudora', level: 5 },
    { code: '1041', name: 'CUENTAS CORRIENTES EN INSTITUCIONES FINANCIERAS', element: 'Activo', nature: 'Deudora', level: 4 },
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

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-con-06');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    await sembrarCatalogo();
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-CON-06-01 · las reglas se listan por proceso y se guarda una nueva', async () => {
    const proceso = `CF_CON_${runSuffix}`;

    const inicial = await http()
      .get(rulesUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Array.isArray(inicial.body)).toBe(true);

    const guardada = await http()
      .put(rulesUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        processCode: proceso,
        documentType: '01',
        lineOrder: 1,
        accountCode: '12121',
        side: 'DEBE',
        baseCalculation: 'TOTAL',
        description: 'Regla funcional CF-CON-06',
      })
      .expect(200);
    expect(guardada.body.process_code).toBe(proceso);
    expect(guardada.body.account_code).toBe('12121');

    const listado = await http()
      .get(rulesUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const encontrada = (listado.body as Array<{ process_code: string; line_order: number }>).find(
      (regla) => regla.process_code === proceso && regla.line_order === 1,
    );
    expect(encontrada).toBeTruthy();
  });

  it('CF-CON-06-02 · una regla sin proceso o con lado inválido se rechaza con 400', async () => {
    const sinProceso = await http()
      .put(rulesUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ lineOrder: 1, accountCode: '12121', side: 'DEBE', baseCalculation: 'TOTAL' });
    expect(sinProceso.status).toBe(400);

    const ladoInvalido = await http()
      .put(rulesUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        processCode: 'CF_CON_INVALIDO',
        lineOrder: 1,
        accountCode: '12121',
        side: 'LADO',
        baseCalculation: 'TOTAL',
      });
    expect(ladoInvalido.status).toBe(400);
  });

  it('CF-CON-06-03 · los mapeos devuelven la configuración por defecto y permiten personalizarla', async () => {
    const mapeos = await http()
      .get(mappingsUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(mapeos.body)).toBe(true);
    expect(mapeos.body.length).toBeGreaterThan(10);

    const venta = (mapeos.body as Array<{ process_code: string; role_code: string }>).find(
      (m) => m.process_code === 'VENTA' && m.role_code === 'CXC',
    );
    expect(venta).toBeTruthy();

    const guardado = await http()
      .put(mappingsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ process_code: 'VENTA', role_code: 'CXC', account_code: '1041' })
      .expect(200);
    expect(guardado.body.account_code).toBe('1041');

    const despues = await http()
      .get(mappingsUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const personalizado = (despues.body as Array<{ process_code: string; role_code: string; account_code: string; is_custom: boolean }>).find(
      (m) => m.process_code === 'VENTA' && m.role_code === 'CXC',
    );
    expect(personalizado!.account_code).toBe('1041');
    expect(personalizado!.is_custom).toBe(true);
  });

  it('CF-CON-06-04 · las cuentas de tesorería se crean y se listan para la empresa', async () => {
    const alta = await http()
      .post(treasuryUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '1041', name: `BCP funcional ${runSuffix}`, kind: 'BANCO' })
      .expect(201);

    expect(alta.body.code).toBe('1041');

    const listado = await http()
      .get(treasuryUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const encontrada = (listado.body as Array<{ code: string }>).find((t) => t.code === '1041');
    expect(encontrada).toBeTruthy();
  });
});
