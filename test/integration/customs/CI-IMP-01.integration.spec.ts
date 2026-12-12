import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';
import { RegisterDuaWizardUseCase } from '../../../src/modules/customs/application/use-cases/registerDuaWizardUseCase';
import {
  CUSTOMS_SETTLEMENT_REPOSITORY_PORT,
  type ICustomsSettlementRepositoryPort,
} from '../../../src/modules/customs/domain/ports/customsSettlementRepositoryPort';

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
 * CI-IMP-01 — Numeración DAM + generación de cuotas CDA.
 *
 * Costura verificada: `RegisterDuaWizardUseCase` → transacción Prisma de la DAM
 * (cabecera + ítems) → creación de las cuotas CDA (0010 / 0026) → persistencia
 * real. Se recorre el wizard por HTTP (única costura de entrada que expone el
 * caso de uso) y se inspecciona el resultado con Prisma/SQL.
 */
describeWithDatabase('CI-IMP-01 · Numeración DAM y cuotas CDA', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const wizardUrl = '/api/v1/customs/declarations/wizard';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  /** Correlativo DAM de 6 dígitos, único por escenario. */
  const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;

  const payload = (dua: string, overrides: Record<string, unknown> = {}) => ({
    dua_number: dua,
    customs_agency_code: '118',
    regime_code: '10',
    numeration_date: new Date().toISOString(),
    fob_value_usd: 1000,
    freight_value_usd: 100,
    insurance_value_usd: 20,
    exchange_rate: 3.8,
    ad_valorem_rate: 6,
    perception_rate: 3.5,
    items: [
      {
        item_order: 1,
        product_code: `SKU-IMP-01-${runSuffix}-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 10,
        unit_code: 'NIU',
        fob_unit_usd: 100,
      },
    ],
    ...overrides,
  });

  const postWizard = (dua: string, overrides: Record<string, unknown> = {}) =>
    http()
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(payload(dua, overrides));

  const findDeclaration = (dua: string) =>
    ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: dua },
      include: { items: true, settlements: true },
    });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-imp-01');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-IMP-01-01 · numera la DAM con su correlativo y genera exactamente las cuotas TIPO_0010 y TIPO_0026', async () => {
    const dua = nextDua();
    const response = await postWizard(dua).expect(201);

    // La respuesta del caso de uso refleja la DAM y sus liquidaciones.
    expect(response.body.declaration).toBeTruthy();
    expect(response.body.settlements).toHaveLength(2);

    const declaration = await findDeclaration(dua);
    expect(declaration).not.toBeNull();
    expect(declaration!.dua_number).toBe(dua);
    expect(declaration!.company_id).toBe(companyId);
    expect(declaration!.status).toBe('LIQUIDADO');
    expect(declaration!.items).toHaveLength(1);

    // Las cuotas nacen con FK explícita a la DAM recién persistida.
    expect(declaration!.settlements).toHaveLength(2);
    expect(
      declaration!.settlements.every((s) => s.declaration_id === declaration!.id),
    ).toBe(true);

    const byType = new Map(
      declaration!.settlements.map((s) => [s.settlement_type, s] as const),
    );
    expect([...byType.keys()].sort()).toEqual([
      'TIPO_0010_DECLARACION',
      'TIPO_0026_MAYOR_VALOR',
    ]);

    // Correlativo DAM (6 dígitos) embebido en el número de DUA.
    const correlativo = dua.split('-')[3];
    expect(correlativo).toMatch(/^\d{6}$/);

    // CDA = Aduana(3) + Año(2) + Tipo(4) + Correlativo(5, últimos 5 dígitos).
    const yy = String(year).slice(-2);
    const cdaTail = correlativo.slice(-5);
    const cuota0010 = byType.get('TIPO_0010_DECLARACION')!;
    const cuota0026 = byType.get('TIPO_0026_MAYOR_VALOR')!;
    expect(cuota0010.cda_number).toBe(`118${yy}0010${cdaTail}`);
    expect(cuota0026.cda_number).toBe(`118${yy}0026${cdaTail}`);
    expect(cuota0010.settlement_number).toBe(cuota0010.cda_number);

    // Estados y vencimiento normativo (15 días calendario).
    expect(cuota0010.status).toBe('GENERADA');
    expect(cuota0026.status).toBe('GENERADA');
    const dueInDays = Math.round(
      (cuota0010.due_date.getTime() - Date.now()) / 86_400_000,
    );
    expect(dueInDays).toBeGreaterThanOrEqual(14);
    expect(dueInDays).toBeLessThanOrEqual(15);

    // Cuadre: 0010 = ad valorem + IGV/IPM; 0026 = percepción; suma = total DAM.
    const num = (value: unknown) => Number(value);
    expect(num(cuota0010.amount_pen)).toBeCloseTo(
      num(declaration!.ad_valorem_amount_pen) +
        num(declaration!.igv_ipm_amount_pen),
      2,
    );
    expect(num(cuota0026.amount_pen)).toBeCloseTo(
      num(declaration!.perception_amount_pen),
      2,
    );
    expect(
      num(cuota0010.amount_pen) + num(cuota0026.amount_pen),
    ).toBeCloseTo(num(declaration!.total_customs_taxes_pen), 2);
    expect(num(cuota0010.amount_pen)).toBeGreaterThan(0);
    expect(num(cuota0026.amount_pen)).toBeGreaterThan(0);

    // No hay cuotas huérfanas en la base de pruebas.
    const huerfanas = await ctx.prisma.$queryRawUnsafe<Array<{ total: number }>>(
      `select count(*)::int as total
         from customs_settlements s
         left join customs_declarations d on d.id = s.declaration_id
        where d.id is null`,
    );
    expect(huerfanas[0].total).toBe(0);
  });

  it('CI-IMP-01-02 · una DAM repetida no duplica cuotas: la transacción de la DAM revierte y conserva 2 cuotas', async () => {
    const dua = nextDua();
    await postWizard(dua).expect(201);

    const original = await findDeclaration(dua);
    expect(original!.settlements).toHaveLength(2);
    const itemSnapshot = original!.items.map((item) => ({
      id: item.id,
      quantity: Number(item.quantity),
      fob_total_usd: Number(item.fob_total_usd),
    }));

    // Segundo intento con el mismo DUA y contenido distinto: debe fallar y no
    // dejar ítems ni cuotas del intento.
    const duplicated = await postWizard(dua, {
      fob_value_usd: 5000,
      items: [
        {
          item_order: 1,
          product_code: `SKU-DUP-${runSuffix}`,
          hs_code: '8471300000',
          commercial_description: 'Intento duplicado',
          quantity: 50,
          unit_code: 'NIU',
          fob_unit_usd: 100,
        },
      ],
    });
    // Hallazgo: la violación de unicidad (company_id, dua_number) escapa como
    // P2002 y la API responde 500 en lugar de 400/409. Se fija el 500 real.
    expect(duplicated.status).toBe(500);

    const afterFailure = await findDeclaration(dua);
    expect(afterFailure).not.toBeNull();
    expect(afterFailure!.id).toBe(original!.id);
    expect(afterFailure!.items).toHaveLength(1);
    expect(
      afterFailure!.items.map((item) => ({
        id: item.id,
        quantity: Number(item.quantity),
        fob_total_usd: Number(item.fob_total_usd),
      })),
    ).toEqual(itemSnapshot);
    expect(afterFailure!.settlements).toHaveLength(2);
    expect(afterFailure!.settlements.map((s) => s.declaration_id)).toEqual([
      original!.id,
      original!.id,
    ]);

    // Tampoco quedaron cuotas de otro intento en la empresa.
    const totalSettlements = await ctx.prisma.customsSettlement.count({
      where: { declaration_id: original!.id },
    });
    expect(totalSettlements).toBe(2);

    const totalDeclarations = await ctx.prisma.customsDeclaration.count({
      where: { company_id: companyId, dua_number: dua },
    });
    expect(totalDeclarations).toBe(1);
  });

  it('CI-IMP-01-03 · un fallo al crear las cuotas no deja cuotas huérfanas (hallazgo: la DAM queda sin cuotas)', async () => {
    // Falla inducida en la costura de creación de cuotas: el repositorio de
    // liquidaciones es el mismo singleton que usa el caso de uso.
    const settlementRepository = ctx.app.get<ICustomsSettlementRepositoryPort>(
      CUSTOMS_SETTLEMENT_REPOSITORY_PORT,
    );
    const spy = jest
      .spyOn(settlementRepository, 'createSettlements')
      .mockRejectedValueOnce(
        new Error('fallo inducido al generar cuotas CDA'),
      );

    const dua = nextDua();
    const failed = await postWizard(dua);
    expect(failed.status).toBeGreaterThanOrEqual(500);
    spy.mockRestore();

    const declaration = await findDeclaration(dua);

    // Hallazgo: la DAM se persiste en su propia transacción y las cuotas se
    // crean después, fuera de ella. El fallo deja una DAM numerada sin cuotas
    // (no hay compensación ni reintento).
    expect(declaration).not.toBeNull();
    expect(declaration!.dua_number).toBe(dua);
    expect(declaration!.items).toHaveLength(1);
    expect(declaration!.settlements).toHaveLength(0);

    // Lo que sí se cumple: ninguna cuota queda apuntando a una DAM inexistente.
    const huerfanas = await ctx.prisma.$queryRawUnsafe<Array<{ total: number }>>(
      `select count(*)::int as total
         from customs_settlements s
         left join customs_declarations d on d.id = s.declaration_id
        where d.id is null`,
    );
    expect(huerfanas[0].total).toBe(0);

    // El caso de uso quedó inyectado y disponible: sólo falló la costura de cuotas.
    expect(ctx.app.get(RegisterDuaWizardUseCase)).toBeDefined();
  });
});
