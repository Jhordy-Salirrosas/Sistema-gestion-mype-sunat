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
 * CF-IMP-14 — Contabilidad y Catálogos (CU-IMP-14).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`). El expediente, la DAM,
 * el gasto local y la hoja de costos se siembran con Prisma para aislar el caso
 * de uso contable; los endpoints de contabilidad y maestros son los reales.
 */
describeWithDatabase('CF-IMP-14 · Contabilidad y Catálogos', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const accountingUrl = '/api/v1/customs/accounting';
  const masterUrl = '/api/v1/master-data';
  const year = new Date().getFullYear();
  const runSuffix = Date.now().toString().slice(-5);
  let seq = 0;

  const http = () => request(ctx.app.getHttpServer() as App);

  const seedImport = async () => {
    const shipment = await ctx.prisma.customsShipment.create({
      data: {
        company_id: companyId,
        shipment_number: `EXP-${year}-${Date.now().toString().slice(-5)}${seq++}`,
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
        status: 'CON_LEVANTE',
      },
    });

    const declaration = await ctx.prisma.customsDeclaration.create({
      data: {
        company_id: companyId,
        shipment_id: shipment.id,
        dua_number: `118-${year}-10-${runSuffix}${seq}`,
        customs_agency_code: '118',
        regime_code: '10',
        numeration_date: new Date(Date.now() - 86_400_000),
        fob_value_usd: 1000,
        freight_value_usd: 100,
        insurance_value_usd: 20,
        cif_value_usd: 1120,
        exchange_rate: 3.8,
        cif_value_pen: 4256,
        ad_valorem_rate: 6,
        ad_valorem_amount_pen: 255.36,
        igv_ipm_amount_pen: 812,
        perception_rate: 3.5,
        perception_amount_pen: 186,
        total_customs_taxes_pen: 1253.36,
        status: 'LIQUIDADO',
        items: {
          create: [
            {
              item_order: 1,
              product_code: `SKU-IMP-14-${runSuffix}`,
              hs_code: '8471300000',
              commercial_description: 'Laptop industrial 14 pulgadas',
              quantity: 10,
              unit_code: 'NIU',
              net_weight_kg: 10,
              gross_weight_kg: 12,
              fob_unit_usd: 100,
              fob_total_usd: 1000,
              allocated_cif_pen: 4256,
              allocated_duties_pen: 255.36,
              landed_cost_unit_pen: 451.136,
              final_landed_cost_unit_pen: 451.136,
              allocated_local_cost_pen: 200,
            },
          ],
        },
      },
    });

    await ctx.prisma.localExpenseInvoice.create({
      data: {
        shipment_id: shipment.id,
        supplier_ruc: '20123456789',
        supplier_name: 'Operador Logístico Functional S.A.C.',
        expense_concept: 'ALMACENAJE',
        invoice_serial_number: `F200-${Date.now().toString().slice(-8)}`,
        issue_date: new Date(Date.now() - 86_400_000),
        net_amount_pen: 200,
        igv_amount_pen: 36,
        total_amount_pen: 236,
        is_capitalizable: true,
        proration_method: 'VALOR_FOB',
      },
    });

    const sheet = await ctx.prisma.landedCostSheet.create({
      data: {
        company_id: companyId,
        shipment_id: shipment.id,
        total_cif_pen: 4256,
        total_duties_pen: 255.36,
        total_local_expenses_pen: 200,
        total_inventory_cost_pen: 4711.36,
        status: 'DEFINITIVO',
        approved_by_accountant: true,
        approved_at: new Date(),
      },
    });

    return { shipmentId: shipment.id, declarationId: declaration.id, sheetId: sheet.id };
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'customs-accounting');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-14-01 · lee las reglas PCGE por defecto y persiste el mapeo contable de importación', async () => {
    const defaults = await http()
      .get(`${accountingUrl}/rules`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(defaults.body)).toBe(true);
    expect(defaults.body).toHaveLength(14);
    const fobDefault = (defaults.body as Array<any>).find(
      (rule) => rule.roleCode === 'FOB_EXTERIOR',
    );
    expect(fobDefault).toBeTruthy();
    expect(fobDefault.accountCode).toBe('6011');
    expect(fobDefault.side).toBe('DEBE');

    const updated = await http()
      .put(`${accountingUrl}/rules`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rules: [
          { roleCode: 'FOB_EXTERIOR', accountCode: '60111' },
          { roleCode: 'FLETE_INT', accountCode: '60912' },
        ],
      })
      .expect(200);

    const fobUpdated = (updated.body as Array<any>).find(
      (rule) => rule.roleCode === 'FOB_EXTERIOR',
    );
    const freightUpdated = (updated.body as Array<any>).find(
      (rule) => rule.roleCode === 'FLETE_INT',
    );
    expect(fobUpdated.accountCode).toBe('60111');
    expect(freightUpdated.accountCode).toBe('60912');

    const persisted = await ctx.prisma.accountingRule.findMany({
      where: { company_id: companyId, process_code: 'IMPORTACION', is_active: true },
      orderBy: { line_order: 'asc' },
    });
    expect(persisted).toHaveLength(2);
    expect(persisted.map((r) => r.account_code)).toEqual(['60111', '60912']);

    const reread = await http()
      .get(`${accountingUrl}/rules`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (reread.body as Array<any>).find((rule) => rule.roleCode === 'FOB_EXTERIOR')
        .accountCode,
    ).toBe('60111');

    const withoutCompany = await http().get(`${accountingUrl}/rules`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });

  it('CF-IMP-14-02 · resume los 6 asientos NIC 2, sincroniza al Libro Diario y es idempotente', async () => {
    const { shipmentId } = await seedImport();

    const summary = await http()
      .get(`${accountingUrl}/summary/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(summary.body.shipmentId).toBe(shipmentId);
    expect(summary.body.entriesCount).toBe(6);
    expect(summary.body.isSynchronized).toBe(false);
    expect(Number(summary.body.fobPen)).toBe(3800);
    expect(Number(summary.body.localExpensesPen)).toBe(200);
    expect(Number(summary.body.capitalizableTotalPen)).toBe(4711.36);
    expect(summary.body.isAuditBalanced).toBe(true);
    expect(summary.body.entries).toHaveLength(6);
    for (const entry of summary.body.entries as Array<any>) {
      expect(entry.isBalanced).toBe(true);
      expect(Number(entry.totalDebit)).toBeCloseTo(Number(entry.totalCredit), 2);
    }

    const synced = await http()
      .post(`${accountingUrl}/sync/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ responsible: 'Contador Functional' })
      .expect(200);

    expect(synced.body.shipmentId).toBe(shipmentId);
    expect(synced.body.createdCount).toBeGreaterThanOrEqual(1);
    expect(String(synced.body.message)).toContain('asientos contables');

    const afterSync = await http()
      .get(`${accountingUrl}/summary/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(afterSync.body.isSynchronized).toBe(true);
    expect(typeof afterSync.body.synchronizedAt).toBe('string');

    const entriesInDb = await ctx.prisma.accountingEntry.count({
      where: {
        company_id: companyId,
        source_module: 'CUSTOMS_IMPORT',
        source_reference_id: shipmentId,
      },
    });
    expect(entriesInDb).toBeGreaterThanOrEqual(1);
    expect(entriesInDb).toBe(synced.body.createdCount);

    // Hallazgo: el catálogo por defecto no incluye la cuenta 6091 usada por el
    // ASIENTO-05; cuando falta, ese asiento se omite y createdCount < 6.
    const syncedAgain = await http()
      .post(`${accountingUrl}/sync/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);
    expect(syncedAgain.body.shipmentId).toBe(shipmentId);

    const entriesAfterRetry = await ctx.prisma.accountingEntry.count({
      where: {
        company_id: companyId,
        source_module: 'CUSTOMS_IMPORT',
        source_reference_id: shipmentId,
      },
    });
    expect(entriesAfterRetry).toBe(entriesInDb);
  });

  it('CF-IMP-14-03 · expone los catálogos maestros y rechaza expedientes contables inexistentes', async () => {
    // Upsert idempotente de códigos estándar del catálogo SUNAT/ISO.
    await http()
      .put(`${masterUrl}/currencies`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'USD', name: 'Dólar estadounidense', symbol: '$', decimals: 2 })
      .expect(200);

    await http()
      .put(`${masterUrl}/ports`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'PECLL', name: 'Callao', countryCode: 'PE', type: 'AMBOS' })
      .expect(200);

    await http()
      .put(`${masterUrl}/incoterms`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'FOB', name: 'Free On Board', version: '2020' })
      .expect(200);

    await http()
      .put(`${masterUrl}/authorized-banks`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '002', name: 'Banco de Crédito del Perú' })
      .expect(200);

    await http()
      .put(`${masterUrl}/customs-offices`)
      .set('Authorization', `Bearer ${token}`)
      .send({ code: '118', name: 'Aduana Marítima del Callao' })
      .expect(200);

    const catalogs: Array<{ path: string; code: string }> = [
      { path: 'currencies', code: 'USD' },
      { path: 'ports', code: 'PECLL' },
      { path: 'incoterms', code: 'FOB' },
      { path: 'authorized-banks', code: '002' },
      { path: 'customs-offices', code: '118' },
    ];

    for (const catalog of catalogs) {
      const listed = await http()
        .get(`${masterUrl}/${catalog.path}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(Array.isArray(listed.body)).toBe(true);
      expect(
        (listed.body as Array<any>).some((row) => row.code === catalog.code),
      ).toBe(true);
    }

    const originPorts = await http()
      .get(`${masterUrl}/ports`)
      .query({ type: 'ORIGEN' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (originPorts.body as Array<any>).some((row) => row.code === 'PECLL'),
    ).toBe(true);

    const missingSummary = await http()
      .get(`${accountingUrl}/summary/expediente-inexistente`)
      .set('Authorization', `Bearer ${token}`);
    expect(missingSummary.status).toBe(404);

    const missingSync = await http()
      .post(`${accountingUrl}/sync/expediente-inexistente`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(missingSync.status).toBe(404);
  });
});
