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
 * CF-IMP-07 — Simular y Calcular Tributos Aduaneros (CU-IMP-07).
 *
 * Verifica sobre la API real:
 *  - POST /api/v1/customs/calculate (DTO snake_case, reglas CIF + tributos).
 *  - POST /api/v1/customs/declarations/simulate (DTO camelCase, motor de
 *    liquidación SUNAT, cuotas CDA y alertas VUCE).
 */
describeWithDatabase('CF-IMP-07 · Simular y Calcular Tributos Aduaneros', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const calculateUrl = '/api/v1/customs/calculate';
  const simulateUrl = '/api/v1/customs/declarations/simulate';

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'tributos');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-07-01 · calcula CIF y tributos aduaneros con el DTO de liquidación', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .post(calculateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        fob_value_usd: 10000,
        freight_value_usd: 1000,
        insurance_value_usd: 500,
        exchange_rate: 3.75,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
      })
      .expect(200);

    // CIF USD = 10 000 + 1 000 + 500; CIF PEN = 11 500 * 3.75
    expect(Number(response.body.cif_value_usd)).toBeCloseTo(11500, 2);
    expect(Number(response.body.cif_value_pen)).toBeCloseTo(43125, 2);

    // Ad-Valorem 6%, IGV+IPM 18%, Percepción 3.5%.
    expect(Number(response.body.ad_valorem_amount_pen)).toBeCloseTo(2587.5, 2);
    expect(Number(response.body.igv_ipm_amount_pen)).toBeCloseTo(8228.25, 2);
    expect(Number(response.body.perception_amount_pen)).toBeCloseTo(1887.93, 2);
    expect(Number(response.body.total_customs_taxes_pen)).toBeCloseTo(12703.68, 2);

    // El cálculo es una regla pura: no persiste declaraciones.
    expect(
      await ctx.prisma.customsDeclaration.count({ where: { company_id: companyId } }),
    ).toBe(0);
  });

  it('CF-IMP-07-02 · simula la DAM con ítems, alertas VUCE y cuotas CDA', async () => {
    const response = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        fobValueUsd: 10000,
        freightValueUsd: 1000,
        insuranceValueUsd: 500,
        exchangeRate: 3.75,
        adValoremRate: 6,
        perceptionRate: 3.5,
        items: [
          {
            hsCode: '8471300000',
            commercialDescription: 'Laptop industrial',
            quantity: 100,
            fobUnitUsd: 70,
            netWeightKg: 200,
            grossWeightKg: 220,
            adValoremRate: 6,
          },
          {
            hsCode: '8517300000',
            commercialDescription: 'Equipo de telecomunicaciones',
            quantity: 100,
            fobUnitUsd: 30,
            netWeightKg: 50,
            grossWeightKg: 60,
            adValoremRate: 6,
          },
        ],
      })
      .expect(200);

    const liquidation = response.body.liquidation;
    expect(liquidation).toBeDefined();
    expect(Number(liquidation.cifUsd)).toBeCloseTo(11500, 2);
    expect(Number(liquidation.cifPen)).toBeCloseTo(43125, 2);
    expect(Number(liquidation.adValoremPen)).toBeCloseTo(2587.5, 2);
    expect(Number(liquidation.igvPen)).toBeCloseTo(7314, 2);
    expect(Number(liquidation.ipmPen)).toBeCloseTo(914.25, 2);
    expect(Number(liquidation.perceptionPen)).toBeCloseTo(1887.93, 2);
    expect(Number(liquidation.totalPayableToSunatPen)).toBeCloseTo(12703.68, 2);

    // Dos cuotas de liquidación: 0010 (tributos) y 0026 (percepción).
    expect(Array.isArray(liquidation.settlements)).toBe(true);
    expect(liquidation.settlements).toHaveLength(2);
    const typeCodes = liquidation.settlements.map((s: any) => s.typeCode);
    expect(typeCodes).toEqual(expect.arrayContaining(['0010', '0026']));
    for (const settlement of liquidation.settlements) {
      expect(String(settlement.cdaNumber)).toMatch(/^\d{14}$/);
    }

    // La SPN 8517 exige homologación MTC: se reporta como mercancía restringida.
    expect(response.body.hasRestrictedGoods).toBe(true);
    expect(Array.isArray(response.body.vuceWarnings)).toBe(true);
    expect(response.body.vuceWarnings).toHaveLength(1);
    expect(response.body.vuceWarnings[0].hsCode).toBe('8517300000');
    expect(response.body.vuceWarnings[0].controllingEntity).toBe('MTC');
  });

  it('CF-IMP-07-03 · aplica seguro TPPS y rechaza montos y tasas fuera de rango', async () => {
    // Sin seguro contratado, el motor aplica el seguro teórico TPPS (cap. 84 = 0.75%).
    const tpps = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        fobValueUsd: 10000,
        freightValueUsd: 1000,
        exchangeRate: 3.75,
        adValoremRate: 6,
        items: [
          {
            hsCode: '8471300000',
            commercialDescription: 'Laptop industrial',
            quantity: 100,
            fobUnitUsd: 100,
          },
        ],
      })
      .expect(200);

    expect(tpps.body.liquidation.isInsuranceTppsApplied).toBe(true);
    expect(Number(tpps.body.liquidation.tppsInsuranceRateUsed)).toBe(0.75);
    expect(Number(tpps.body.liquidation.insuranceUsd)).toBeCloseTo(75, 2);
    expect(Number(tpps.body.liquidation.cifUsd)).toBeCloseTo(11075, 2);
    expect(tpps.body.hasRestrictedGoods).toBe(false);

    const base = {
      fobValueUsd: 10000,
      freightValueUsd: 1000,
      exchangeRate: 3.75,
      adValoremRate: 6,
    };

    const zeroFob = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...base, fobValueUsd: 0 });
    expect(zeroFob.status).toBe(400);

    const missingFreight = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ fobValueUsd: 10000, exchangeRate: 3.75, adValoremRate: 6 });
    expect(missingFreight.status).toBe(400);

    const badAdValorem = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...base, adValoremRate: 7 });
    expect(badAdValorem.status).toBe(400);

    const badPerception = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...base, perceptionRate: 4 });
    expect(badPerception.status).toBe(400);

    const zeroQuantity = await request(ctx.app.getHttpServer() as App)
      .post(simulateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...base,
        items: [
          {
            hsCode: '8471300000',
            commercialDescription: 'Laptop industrial',
            quantity: 0,
            fobUnitUsd: 100,
          },
        ],
      });
    expect(zeroQuantity.status).toBe(400);

    // Liquidación simple: también valida FOB positivo y campos obligatorios.
    const zeroFobCalculate = await request(ctx.app.getHttpServer() as App)
      .post(calculateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        fob_value_usd: 0,
        freight_value_usd: 1000,
        insurance_value_usd: 500,
        exchange_rate: 3.75,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
      });
    expect(zeroFobCalculate.status).toBe(400);

    const missingInsurance = await request(ctx.app.getHttpServer() as App)
      .post(calculateUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        fob_value_usd: 10000,
        freight_value_usd: 1000,
        exchange_rate: 3.75,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
      });
    expect(missingInsurance.status).toBe(400);

    const noToken = await request(ctx.app.getHttpServer() as App)
      .post(calculateUrl)
      .send({
        fob_value_usd: 10000,
        freight_value_usd: 1000,
        insurance_value_usd: 500,
        exchange_rate: 3.75,
        ad_valorem_rate: 6,
        perception_rate: 3.5,
      });
    expect(noToken.status).toBe(401);
  });
});
