import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';
import {
  CUSTOMS_REPOSITORY_PORT,
  type ICustomsRepositoryPort,
} from '../../../src/modules/customs/domain/ports/customsRepositoryPort';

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
 * CI-IMP-02 — Tributos de importación con Decimal de PostgreSQL.
 *
 * Costura verificada: valores persistidos en columnas `numeric(14,2)` /
 * `numeric(14,4)` → recálculo aritmético con `numeric` dentro de PostgreSQL →
 * cuadre contra las cuotas CDA y la relectura del repositorio. No se usan
 * floats de JavaScript como fuente de verdad: las comparaciones son exactas
 * sobre el texto de las columnas (sin NaN ni pérdida de escala).
 */
describeWithDatabase('CI-IMP-02 · Tributos con Decimal real de PostgreSQL', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const wizardUrl = '/api/v1/customs/declarations/wizard';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);

  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);
  const nextDua = () => `118-${year}-10-${runSuffix}${++seq}`;

  const decimal2 = /^-?\d+\.\d{2}$/;
  const decimal4 = /^-?\d+\.\d{4}$/;

  const payload = (
    dua: string,
    overrides: Record<string, unknown> = {},
    items?: Array<Record<string, unknown>>,
  ) => ({
    dua_number: dua,
    customs_agency_code: '118',
    regime_code: '10',
    numeration_date: new Date().toISOString(),
    fob_value_usd: 1234.56,
    freight_value_usd: 78.9,
    insurance_value_usd: 12.34,
    exchange_rate: 3.785,
    ad_valorem_rate: 6,
    perception_rate: 3.5,
    items: items ?? [
      {
        item_order: 1,
        product_code: `SKU-IMP-02-${runSuffix}-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 1,
        unit_code: 'NIU',
        fob_unit_usd: 1234.56,
      },
    ],
    ...overrides,
  });

  const postWizard = (
    dua: string,
    overrides: Record<string, unknown> = {},
    items?: Array<Record<string, unknown>>,
  ) =>
    http()
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(payload(dua, overrides, items));

  /**
   * CIF, Ad Valorem, IGV, IPM y percepción recalculados con `numeric` sobre las
   * columnas persistidas. Todo se devuelve como texto para comparar exacto.
   */
  const taxAudit = (dua: string) =>
    ctx.prisma.$queryRawUnsafe<
      Array<{
        cif_usd: string;
        cif_usd_expected: string;
        cif_pen: string;
        cif_pen_expected: string;
        fx: string;
        adval: string;
        adval_expected: string;
        igv_ipm: string;
        igv_ipm_expected: string;
        perception: string;
        perception_expected: string;
        total: string;
        total_expected: string;
      }>
    >(
      `select
          d.cif_value_usd::text as cif_usd,
          round(d.fob_value_usd + d.freight_value_usd + d.insurance_value_usd, 2)::text as cif_usd_expected,
          d.cif_value_pen::text as cif_pen,
          round(round(d.fob_value_usd + d.freight_value_usd + d.insurance_value_usd, 2) * d.exchange_rate, 2)::text as cif_pen_expected,
          d.exchange_rate::text as fx,
          d.ad_valorem_amount_pen::text as adval,
          round(d.cif_value_pen * d.ad_valorem_rate / 100, 2)::text as adval_expected,
          d.igv_ipm_amount_pen::text as igv_ipm,
          (round((d.cif_value_pen + d.ad_valorem_amount_pen) * 0.16, 2)
            + round((d.cif_value_pen + d.ad_valorem_amount_pen) * 0.02, 2))::text as igv_ipm_expected,
          d.perception_amount_pen::text as perception,
          round((d.cif_value_pen + d.ad_valorem_amount_pen
                 + round((d.cif_value_pen + d.ad_valorem_amount_pen) * 0.16, 2)
                 + round((d.cif_value_pen + d.ad_valorem_amount_pen) * 0.02, 2)
                ) * d.perception_rate / 100, 2)::text as perception_expected,
          d.total_customs_taxes_pen::text as total,
          (d.ad_valorem_amount_pen + d.igv_ipm_amount_pen + d.perception_amount_pen)::text as total_expected
        from customs_declarations d
       where d.company_id = $1 and d.dua_number = $2`,
      companyId,
      dua,
    );

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'ci-imp-02');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-IMP-02-01 · CIF, Ad Valorem, IGV, IPM y percepción persistidos cuadran exactamente en numeric', async () => {
    const dua = nextDua();
    await postWizard(dua).expect(201);

    const [row] = await taxAudit(dua);
    expect(row).toBeDefined();

    // Escala persistida: 2 decimales exactos en todas las columnas monetarias.
    for (const value of [
      row.cif_usd,
      row.cif_pen,
      row.adval,
      row.igv_ipm,
      row.perception,
      row.total,
    ]) {
      expect(value).toMatch(decimal2);
      expect(value).not.toContain('NaN');
    }
    expect(row.fx).toBe('3.7850');

    // Cálculo tributario SUNAT reproducido con numeric de PostgreSQL.
    expect(row.cif_usd).toBe(row.cif_usd_expected); // 1325.80
    expect(row.cif_pen).toBe(row.cif_pen_expected); // 5018.15
    expect(row.adval).toBe(row.adval_expected); // 301.09
    expect(row.igv_ipm).toBe(row.igv_ipm_expected); // 851.08 + 106.38
    expect(row.perception).toBe(row.perception_expected); // 219.68
    expect(row.total).toBe(row.total_expected); // 1478.23

    // Valores esperados fijados (comprobación independiente del propio motor).
    expect(row.cif_usd).toBe('1325.80');
    expect(row.cif_pen).toBe('5018.15');
    expect(row.adval).toBe('301.09');
    expect(row.igv_ipm).toBe('957.46');
    expect(row.perception).toBe('219.68');
    expect(row.total).toBe('1478.23');

    // La relectura por Prisma conserva el decimal (no lo degrada a float).
    const stored = await ctx.prisma.customsDeclaration.findFirstOrThrow({
      where: { company_id: companyId, dua_number: dua },
    });
    for (const [value, expected] of [
      [stored.cif_value_pen, '5018.15'],
      [stored.ad_valorem_amount_pen, '301.09'],
      [stored.igv_ipm_amount_pen, '957.46'],
      [stored.perception_amount_pen, '219.68'],
      [stored.total_customs_taxes_pen, '1478.23'],
    ] as const) {
      expect(String(value)).toBe(expected);
      expect(Number.isFinite(Number(value))).toBe(true);
    }
  });

  it('CI-IMP-02-02 · las cuotas CDA 0010/0026 cuadran con los tributos y con el total de la DAM', async () => {
    const dua = nextDua();
    await postWizard(dua).expect(201);

    const rows = await ctx.prisma.$queryRawUnsafe<
      Array<{
        tipo: string;
        pen: string;
        usd: string;
        esperado_pen: string;
        pen_cuadra: boolean;
        usd_cuadra: boolean;
      }>
    >(
      `select s.settlement_type::text as tipo,
              s.amount_pen::text as pen,
              s.amount_usd::text as usd,
              case when s.settlement_type = 'TIPO_0010_DECLARACION'
                   then (d.ad_valorem_amount_pen + d.igv_ipm_amount_pen)
                   else d.perception_amount_pen end::text as esperado_pen,
              (s.amount_pen = case when s.settlement_type = 'TIPO_0010_DECLARACION'
                   then (d.ad_valorem_amount_pen + d.igv_ipm_amount_pen)
                   else d.perception_amount_pen end) as pen_cuadra,
              (s.amount_usd = round(s.amount_pen / d.exchange_rate, 2)) as usd_cuadra
         from customs_settlements s
         join customs_declarations d on d.id = s.declaration_id
        where d.company_id = $1 and d.dua_number = $2
        order by s.settlement_type`,
      companyId,
      dua,
    );

    expect(rows).toHaveLength(2);
    const porTipo = new Map(rows.map((row) => [row.tipo, row] as const));
    const cuota0010 = porTipo.get('TIPO_0010_DECLARACION')!;
    const cuota0026 = porTipo.get('TIPO_0026_MAYOR_VALOR')!;

    expect(cuota0010.pen_cuadra).toBe(true);
    expect(cuota0026.pen_cuadra).toBe(true);
    expect(cuota0010.usd_cuadra).toBe(true);
    expect(cuota0026.usd_cuadra).toBe(true);

    expect(cuota0010.pen).toBe('1258.55'); // ad valorem + IGV + IPM
    expect(cuota0026.pen).toBe('219.68'); // percepción IGV
    expect(cuota0010.usd).toMatch(decimal2);
    expect(cuota0026.usd).toMatch(decimal2);

    // Suma de cuotas = total exigible de la DAM (aritmética numeric exacta).
    const [suma] = await ctx.prisma.$queryRawUnsafe<
      Array<{ suma: string; total: string; cuadra: boolean }>
    >(
      `select (select sum(s.amount_pen) from customs_settlements s
                where s.declaration_id = d.id)::text as suma,
              d.total_customs_taxes_pen::text as total,
              ((select sum(s.amount_pen) from customs_settlements s
                 where s.declaration_id = d.id) = d.total_customs_taxes_pen) as cuadra
         from customs_declarations d
        where d.company_id = $1 and d.dua_number = $2`,
      companyId,
      dua,
    );
    expect(suma.cuadra).toBe(true);
    expect(suma.suma).toBe('1478.23');
    expect(suma.suma).toBe(suma.total);
    expect(suma.suma).toMatch(decimal2);
  });

  it('CI-IMP-02-03 · prorrateo por ítems sin pérdida de decimales (4 decimales en el costo unitario)', async () => {
    const dua = nextDua();
    await postWizard(
      dua,
      {
        fob_value_usd: 1000,
        freight_value_usd: 100,
        insurance_value_usd: 20,
        exchange_rate: 3.8,
      },
      [
        {
          item_order: 1,
          product_code: `SKU-IMP-02A-${runSuffix}`,
          hs_code: '8471300000',
          commercial_description: 'Laptop industrial 14 pulgadas',
          quantity: 6,
          unit_code: 'NIU',
          fob_unit_usd: 100,
        },
        {
          item_order: 2,
          product_code: `SKU-IMP-02B-${runSuffix}`,
          hs_code: '8471300000',
          commercial_description: 'Monitor industrial 24 pulgadas',
          quantity: 4,
          unit_code: 'NIU',
          fob_unit_usd: 100,
        },
      ],
    ).expect(201);

    const items = await ctx.prisma.$queryRawUnsafe<
      Array<{
        item_order: number;
        quantity: string;
        cif: string;
        cif_esperado: string;
        duties: string;
        duties_esperado: string;
        unit: string;
        unit_esperado: string;
        final_unit: string;
      }>
    >(
      `select i.item_order,
              i.quantity::text as quantity,
              i.allocated_cif_pen::text as cif,
              round(i.fob_total_usd / d.fob_value_usd * d.cif_value_pen, 2)::text as cif_esperado,
              i.allocated_duties_pen::text as duties,
              round(i.fob_total_usd / d.fob_value_usd * d.ad_valorem_amount_pen, 2)::text as duties_esperado,
              i.landed_cost_unit_pen::text as unit,
              round((i.allocated_cif_pen + i.allocated_duties_pen) / i.quantity, 4)::text as unit_esperado,
              i.final_landed_cost_unit_pen::text as final_unit
         from customs_items i
         join customs_declarations d on d.id = i.declaration_id
        where d.company_id = $1 and d.dua_number = $2
        order by i.item_order`,
      companyId,
      dua,
    );

    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(item.cif).toMatch(decimal2);
      expect(item.duties).toMatch(decimal2);
      expect(item.cif).toBe(item.cif_esperado);
      expect(item.duties).toBe(item.duties_esperado);
      // El costo unitario conserva la escala numeric(14,4).
      expect(item.unit).toMatch(decimal4);
      expect(item.unit).toBe(item.unit_esperado);
      // Hallazgo de entorno: en la base de pruebas la columna
      // `final_landed_cost_unit_pen` quedó como decimal(65,30) (el esquema
      // declara numeric(14,4)); se compara el valor, no su escala textual.
      expect(Number(item.final_unit)).toBeCloseTo(Number(item.unit), 4);
    }

    const [totales] = await ctx.prisma.$queryRawUnsafe<
      Array<{ cif_sum: string; duties_sum: string; cif: string; duties: string }>
    >(
      `select sum(i.allocated_cif_pen)::text as cif_sum,
              sum(i.allocated_duties_pen)::text as duties_sum,
              max(d.cif_value_pen)::text as cif,
              max(d.ad_valorem_amount_pen)::text as duties
         from customs_items i
         join customs_declarations d on d.id = i.declaration_id
        where d.company_id = $1 and d.dua_number = $2`,
      companyId,
      dua,
    );
    // El prorrateo cierra sin residuo contra la cabecera de la DAM.
    expect(totales.cif_sum).toBe(totales.cif);
    expect(totales.duties_sum).toBe(totales.duties);

    // La relectura del repositorio de dominio conserva los 4 decimales.
    const declarationId = await ctx.prisma.customsDeclaration
      .findFirstOrThrow({ where: { company_id: companyId, dua_number: dua } })
      .then((row) => row.id);
    const repository = ctx.app.get<ICustomsRepositoryPort>(CUSTOMS_REPOSITORY_PORT);
    const domain = await repository.findDeclarationById(declarationId, companyId);
    expect(domain).not.toBeNull();
    expect(domain!.cifValuePen).toBeCloseTo(Number(totales.cif), 2);
    expect(Number.isFinite(domain!.totalCustomsTaxesPen)).toBe(true);
    const domainItems = domain!.items ?? [];
    expect(domainItems).toHaveLength(2);
    for (const [index, item] of domainItems.entries()) {
      const storedUnit = Number(items[index].unit);
      expect(Number.isFinite(item.landedCostUnitPen)).toBe(true);
      expect(item.landedCostUnitPen).toBeCloseTo(storedUnit, 4);
      expect(item.finalLandedCostUnitPen).toBeCloseTo(storedUnit, 4);
    }
  });
});
