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
 * CF-IMP-08 — Registrar y Numerar DAM (CU-IMP-08).
 *
 * Cubre el registro de la Declaración Aduanera de Mercancías por dos vías:
 *  - POST /api/v1/customs/declarations/wizard (asistente, opcionalmente ligado
 *    a un expediente de embarque ya arribado).
 *  - POST /api/v1/customs/declarations (registro directo).
 * Y su consulta con GET /api/v1/customs/declarations.
 */
describeWithDatabase('CF-IMP-08 · Registrar y Numerar DAM', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;
  let brokerId: string;

  const wizardUrl = '/api/v1/customs/declarations/wizard';
  const declarationsUrl = '/api/v1/customs/declarations';
  const shipmentsUrl = '/api/v1/customs/shipments';
  const year = new Date().getFullYear();
  let shipmentSequence = 8200;

  const isoDaysAgo = (days: number): string =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  /** El wizard devuelve la entidad de dominio (props internos) serializada. */
  const declarationProps = (body: any): any =>
    body?.declaration?.props ?? body?.declaration ?? {};

  const wizardPayload = (duaNumber: string, overrides: Record<string, unknown> = {}) => ({
    dua_number: duaNumber,
    customs_agency_code: '118',
    regime_code: '10',
    dispatch_mode: '10',
    numeration_date: isoDaysAgo(4),
    fob_value_usd: 10000,
    freight_value_usd: 1000,
    insurance_value_usd: 500,
    exchange_rate: 3.75,
    ad_valorem_rate: 6,
    perception_rate: 3.5,
    channel: 'PENDIENTE',
    items: [
      {
        item_order: 1,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial',
        quantity: 10,
        unit_code: 'NIU',
        net_weight_kg: 20,
        gross_weight_kg: 22,
        fob_unit_usd: 600,
      },
      {
        item_order: 2,
        hs_code: '8528590000',
        commercial_description: 'Monitor industrial',
        quantity: 400,
        unit_code: 'NIU',
        net_weight_kg: 80,
        gross_weight_kg: 90,
        fob_unit_usd: 10,
      },
    ],
    ...overrides,
  });

  const registerDuaPayload = (duaNumber: string, overrides: Record<string, unknown> = {}) => ({
    dua_number: duaNumber,
    customs_agency_code: '118',
    regime_code: '10',
    numeration_date: isoDaysAgo(4),
    fob_value_usd: 5000,
    freight_value_usd: 500,
    insurance_value_usd: 250,
    exchange_rate: 3.75,
    ad_valorem_rate: 6,
    perception_rate: 3.5,
    items: [
      {
        item_order: 1,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial',
        quantity: 100,
        unit_code: 'NIU',
        fob_unit_usd: 50,
      },
    ],
    ...overrides,
  });

  const createShipment = (overrides: Record<string, unknown> = {}) =>
    request(ctx.app.getHttpServer() as App)
      .post(shipmentsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: `EXP-${year}-${shipmentSequence++}`,
        incoterm: 'FOB',
        transport_mode: 'MARITIMO',
        destination_customs: '118',
        customs_broker_id: brokerId,
        etd_date: isoDaysAgo(30),
        eta_date: isoDaysAgo(5),
        ...overrides,
      });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'dam');
    companyId = company.id;
    token = ctx.tokenFor(companyId);

    // El catálogo de agentes de aduana está vacío en la base de pruebas: se
    // siembra el mínimo indispensable para poder vincular un expediente a la
    // DAM. Es un catálogo global (sin company_id), por eso se usa upsert.
    const broker = await ctx.prisma.customsBroker.upsert({
      where: { broker_code: 'CFIMP08' },
      update: {
        business_name: 'Agente Funcional CF-IMP-08 S.A.C.',
        jurisdiction: 'MARITIMA / AEREA DEL CALLAO',
        mandate_active: true,
      },
      create: {
        broker_code: 'CFIMP08',
        business_name: 'Agente Funcional CF-IMP-08 S.A.C.',
        jurisdiction: 'MARITIMA / AEREA DEL CALLAO',
        mandate_active: true,
      },
    });
    brokerId = broker.id;
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-08-01 · numera la DAM con el wizard y la expone en el listado', async () => {
    const duaNumber = `118-${year}-10-080101`;

    const created = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(duaNumber))
      .expect(201);

    const props = declarationProps(created.body);
    expect(props.duaNumber).toBe(duaNumber);
    expect(props.customsAgencyCode).toBe('118');
    expect(props.regimeCode).toBe('10');
    expect(props.status).toBe('LIQUIDADO');
    expect(Number(props.cifValueUsd)).toBeCloseTo(11500, 2);
    expect(Number(props.cifValuePen)).toBeCloseTo(43125, 2);
    expect(Number(props.totalCustomsTaxesPen)).toBeCloseTo(12703.68, 2);
    expect(Array.isArray(props.items)).toBe(true);
    expect(props.items).toHaveLength(2);

    // Desglose tributario y cuotas CDA generadas por el motor SUNAT.
    expect(created.body.taxBreakdown).toBeDefined();
    expect(Number(created.body.taxBreakdown.cifUsd)).toBeCloseTo(11500, 2);
    expect(Number(created.body.taxBreakdown.adValoremPen)).toBeCloseTo(2587.5, 2);
    expect(Number(created.body.taxBreakdown.totalPayableToSunatPen)).toBeCloseTo(12703.68, 2);
    expect(created.body.settlements).toHaveLength(2);
    const settlementAmounts = created.body.settlements.map((s: any) => Number(s.amount_pen));
    expect(settlementAmounts.reduce((a: number, b: number) => a + b, 0)).toBeCloseTo(12703.68, 2);
    expect(
      created.body.settlements.map((s: any) => String(s.settlement_type)),
    ).toEqual(expect.arrayContaining(['TIPO_0010_DECLARACION', 'TIPO_0026_MAYOR_VALOR']));

    // Persistencia real.
    const stored = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber },
      include: { items: true, settlements: true },
    });
    expect(stored).not.toBeNull();
    expect(stored?.items).toHaveLength(2);
    expect(stored?.settlements).toHaveLength(2);

    // Listado institucional de declaraciones.
    const listed = await request(ctx.app.getHttpServer() as App)
      .get(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const rows = Array.isArray(listed.body) ? listed.body : (listed.body.items ?? listed.body.data ?? []);
    const summary = rows.find((r: any) => r.duaNumber === duaNumber);
    expect(summary).toBeDefined();
    expect(summary.itemsCount).toBe(2);
    expect(Number(summary.totalCustomsTaxesPen)).toBeCloseTo(12703.68, 2);
    expect(summary.status).toBe('LIQUIDADO');

    // Hallazgo: un DUA duplicado no se traduce a 409, el error de unicidad de
    // Prisma escapa como 5xx. Se documenta sin forzar el producto.
    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(duaNumber));
    expect(duplicated.status).toBeGreaterThanOrEqual(400);
  });

  it('CF-IMP-08-02 · vincula la DAM a un expediente arribado y actualiza su estado', async () => {
    const shipment = await createShipment();
    expect(shipment.status).toBe(201);
    const shipmentId = shipment.body.id as string;

    // El arribo habilita la numeración de la DAM; exige documento de transporte.
    await request(ctx.app.getHttpServer() as App)
      .post(`${shipmentsUrl}/${shipmentId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        document_type: 'TRA',
        document_number: 'COSU9876543210',
        issue_date: isoDaysAgo(31),
        issuer_name: 'Maersk Line',
        storage_url: 'https://storage.test/functional/bl.pdf',
      })
      .expect(201);

    await request(ctx.app.getHttpServer() as App)
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: isoDaysAgo(5),
        event_value: 'Arribo de nave al puerto del Callao conforme',
        reference_code: 'MAN-2026-4582',
      })
      .expect(201);

    const duaNumber = `118-${year}-10-080102`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(duaNumber, { shipment_id: shipmentId, channel: 'VERDE' }))
      .expect(201);

    const props = declarationProps(created.body);
    expect(props.duaNumber).toBe(duaNumber);
    expect(props.shipmentId).toBe(shipmentId);
    expect(props.channel).toBe('VERDE');
    expect(created.body.settlements).toHaveLength(2);

    // El expediente queda en despacho y guarda la DAM numerada.
    const shipmentDetail = await request(ctx.app.getHttpServer() as App)
      .get(`${shipmentsUrl}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(shipmentDetail.body.status).toBe('EN_DESPACHO');
    expect(shipmentDetail.body.declarations).toHaveLength(1);
    expect(shipmentDetail.body.declarations[0].dua_number).toBe(duaNumber);
    const eventTypes = (shipmentDetail.body.events ?? []).map((e: any) =>
      String(e.event_type).toUpperCase(),
    );
    expect(eventTypes).toContain('NUMERACION');

    // Un expediente ya numerado no admite una segunda DAM.
    const secondDam = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(`118-${year}-10-080103`, { shipment_id: shipmentId }));
    expect(secondDam.status).toBe(400);

    // Un expediente en BORRADOR (sin arribo) no es elegible para numerar.
    const draft = await createShipment({
      shipment_number: `EXP-${year}-${shipmentSequence++}`,
      etd_date: null,
      eta_date: null,
    });
    expect(draft.status).toBe(201);
    const draftDam = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(`118-${year}-10-080104`, { shipment_id: draft.body.id }));
    expect(draftDam.status).toBe(400);
    expect(JSON.stringify(draftDam.body)).toContain('arribo');
  });

  it('CF-IMP-08-03 · registra la DAM por la vía directa y valida SPN, DUA y cuadre FOB', async () => {
    const duaNumber = `118-${year}-10-080201`;

    const created = await request(ctx.app.getHttpServer() as App)
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(registerDuaPayload(duaNumber))
      .expect(201);

    expect(created.body.dua_number).toBe(duaNumber);
    expect(created.body.customs_agency_code).toBe('118');
    expect(created.body.regime_code).toBe('10');
    expect(created.body.status).toBe('LIQUIDADO');
    expect(created.body.items_count).toBe(1);
    expect(Number(created.body.cif_value_usd)).toBeCloseTo(5750, 2);
    expect(Number(created.body.cif_value_pen)).toBeCloseTo(21562.5, 2);
    expect(Number(created.body.total_customs_taxes_pen)).toBeGreaterThan(0);

    const stored = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber },
      include: { items: true },
    });
    expect(stored).not.toBeNull();
    expect(stored?.items).toHaveLength(1);

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const rows = Array.isArray(listed.body) ? listed.body : (listed.body.items ?? listed.body.data ?? []);
    expect(rows.some((r: any) => r.duaNumber === duaNumber)).toBe(true);

    // Cuadre de FOB: la cabecera debe coincidir con la suma de los ítems.
    const unbalanced = await request(ctx.app.getHttpServer() as App)
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(registerDuaPayload(`118-${year}-10-080202`, { fob_value_usd: 9000 }));
    expect(unbalanced.status).toBe(400);
    expect(JSON.stringify(unbalanced.body)).toContain('FOB');

    // SPN inválida (no tiene 10 dígitos).
    const badSpn = await request(ctx.app.getHttpServer() as App)
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(
        registerDuaPayload(`118-${year}-10-080203`, {
          items: [
            {
              item_order: 1,
              hs_code: '8471',
              commercial_description: 'Laptop industrial',
              quantity: 100,
              unit_code: 'NIU',
              fob_unit_usd: 50,
            },
          ],
        }),
      );
    expect(badSpn.status).toBe(400);

    // Formato de número de DAM inválido.
    const badDua = await request(ctx.app.getHttpServer() as App)
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(registerDuaPayload('DAM-INVALIDA-01'));
    expect(badDua.status).toBe(400);

    // Tipo de cambio del wizard fuera del rango SBS permitido.
    const badExchange = await request(ctx.app.getHttpServer() as App)
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(`118-${year}-10-080204`, { exchange_rate: 0.5 }));
    expect(badExchange.status).toBe(400);

    // Sin empresa en el token no se puede listar declaraciones.
    const noCompany = await request(ctx.app.getHttpServer() as App)
      .get(declarationsUrl)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(noCompany.status).toBeGreaterThanOrEqual(400);
  });
});
