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
 * CF-IMP-09 — Control de Canal SUNAT y Levante (CU-IMP-09).
 *
 * El Levante exige una DAM numerada con expediente de embarque vinculado y las
 * liquidaciones CDA canceladas; por eso el escenario completo usa la API real
 * de expedientes (alta, documento de transporte, arribo) y el wizard de la DAM.
 */
describeWithDatabase('CF-IMP-09 · Control de Canal SUNAT y Levante', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const wizardUrl = '/api/v1/customs/declarations/wizard';
  const shipmentsUrl = '/api/v1/customs/shipments';
  const declarationsUrl = '/api/v1/customs/declarations';
  const settlementsUrl = '/api/v1/customs/settlements';

  const runSuffix = Date.now().toString().slice(-5);
  const duaNumber = (seq: number) => `118-${new Date().getFullYear()}-10-${runSuffix}${seq}`;

  const http = () => request(ctx.app.getHttpServer() as App);
  const isoDaysAgo = (days: number) =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const wizardPayload = (seq: number, shipmentId?: string) => ({
    ...(shipmentId ? { shipment_id: shipmentId } : {}),
    dua_number: duaNumber(seq),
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
        product_code: `SKU-IMP-09-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 10,
        unit_code: 'NIU',
        fob_unit_usd: 100,
      },
    ],
  });

  /** Numera la DAM (con o sin expediente) y devuelve el registro persistido. */
  const createDeclaration = async (seq: number, shipmentId?: string) => {
    await http()
      .post(wizardUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(wizardPayload(seq, shipmentId))
      .expect(201);

    const declaration = await ctx.prisma.customsDeclaration.findFirst({
      where: { company_id: companyId, dua_number: duaNumber(seq) },
    });
    expect(declaration).not.toBeNull();
    return declaration!;
  };

  /**
   * Deja un expediente ARRIBADO (apto para numerar la DAM): alta, documento de
   * transporte y hito de llegada. Devuelve el ID del expediente.
   */
  const createArrivedShipment = async (seq: number): Promise<string> => {
    const broker = await ctx.prisma.customsBroker.create({
      data: {
        broker_code: `BRK-${Date.now().toString().slice(-9)}-${seq}`,
        business_name: 'Agente de Aduanas Functional S.A.C.',
        jurisdiction: 'CALLAO',
        mandate_active: true,
      },
    });

    const created = await http()
      .post(shipmentsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: `EXP-${new Date().getFullYear()}-${runSuffix}${seq}`,
        customs_broker_id: broker.id,
        incoterm: 'FOB',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
        etd_date: isoDaysAgo(3),
        eta_date: isoDaysAgo(1),
      })
      .expect(201);

    const shipmentId = created.body.id as string;

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        document_type: 'TRA',
        document_number: 'COSU6349123450',
        issue_date: isoDaysAgo(3),
        issuer_name: 'Maersk Line',
        storage_url: 'https://storage.functional.test/bl-functional.pdf',
      })
      .expect(201);

    await http()
      .post(`${shipmentsUrl}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: isoDaysAgo(1),
        event_value: 'Arribo de la mercancía al puerto del Callao',
        reference_code: 'MAN-2026-4581',
        registered_by: 'OPERADOR_ADUANERO',
      })
      .expect(201);

    return shipmentId;
  };

  const payDeclarationSettlements = async (declarationId: string) => {
    const pending = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declarationId },
      orderBy: { settlement_type: 'asc' },
    });
    expect(pending.length).toBeGreaterThanOrEqual(2);

    for (const settlement of pending) {
      await http()
        .post(`${settlementsUrl}/${settlement.id}/pay`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          bank_code: '002',
          bank_operation_number: `OP-CDA-${settlement.id.slice(-6)}`,
          paid_at: new Date().toISOString(),
        })
        .expect(200);
    }
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'customs-channel');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-09-01 · asigna Canal VERDE a la DAM y lo persiste sin otorgar levante', async () => {
    const declaration = await createDeclaration(1);

    const assigned = await http()
      .post(`${declarationsUrl}/${declaration.id}/channel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ channel: 'VERDE', notes: 'Control documentario conforme' })
      .expect(200);

    expect(assigned.body.id).toBe(declaration.id);
    expect(assigned.body.dua_number).toBe(duaNumber(1));
    expect(assigned.body.channel).toBe('VERDE');
    // Sin expediente vinculado y con CDA pendientes no se otorga levante.
    expect(assigned.body.levante_granted).toBe(false);

    const detail = await http()
      .get(`${declarationsUrl}/${declaration.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(detail.body.channel).toBe('VERDE');

    const inDatabase = await ctx.prisma.customsDeclaration.findUnique({
      where: { id: declaration.id },
    });
    expect(inDatabase?.channel).toBe('VERDE');
  });

  it('CF-IMP-09-02 · exige canal y CDA pagados, y otorga el levante con expediente vinculado', async () => {
    const shipmentId = await createArrivedShipment(2);
    const declaration = await createDeclaration(2, shipmentId);

    // 1. Sin canal asignado no hay levante.
    const withoutChannel = await http()
      .post(`${declarationsUrl}/${declaration.id}/release`)
      .set('Authorization', `Bearer ${token}`)
      .send({ inspection_notes: 'Revisión documentaria' });
    expect(withoutChannel.status).toBe(400);

    // 2. Canal ROJO (revisión física): la asignación no otorga levante.
    const assigned = await http()
      .post(`${declarationsUrl}/${declaration.id}/channel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ channel: 'ROJO' })
      .expect(200);
    expect(assigned.body.channel).toBe('ROJO');
    expect(assigned.body.levante_granted).toBe(false);

    // 3. Con CDA pendientes el levante se bloquea.
    const withPendingCda = await http()
      .post(`${declarationsUrl}/${declaration.id}/release`)
      .set('Authorization', `Bearer ${token}`)
      .send({ inspection_notes: 'Reconocimiento físico conforme' });
    expect(withPendingCda.status).toBe(400);
    expect(String(withPendingCda.body.message)).toMatch(/CDA/);

    // 4. Cancelados los tributos, el levante se autoriza.
    await payDeclarationSettlements(declaration.id);

    const released = await http()
      .post(`${declarationsUrl}/${declaration.id}/release`)
      .set('Authorization', `Bearer ${token}`)
      .send({ inspection_notes: 'Reconocimiento físico conforme' })
      .expect(200);

    expect(released.body.id).toBe(declaration.id);
    expect(released.body.dua_number).toBe(duaNumber(2));
    expect(released.body.shipment_id).toBe(shipmentId);
    expect(released.body.shipment_status).toBe('CON_LEVANTE');
    expect(released.body.levante_granted).toBe(true);

    const shipment = await ctx.prisma.customsShipment.findUnique({ where: { id: shipmentId } });
    expect(shipment?.status).toBe('CON_LEVANTE');

    const channelEvent = await ctx.prisma.customsEvent.count({
      where: { shipment_id: shipmentId, event_type: 'ASIGNACION_CANAL' },
    });
    expect(channelEvent).toBe(1);
    const releaseEvent = await ctx.prisma.customsEvent.count({
      where: { shipment_id: shipmentId, event_type: 'LEVANTE' },
    });
    expect(releaseEvent).toBe(1);

    // 5. Un segundo levante sobre el mismo expediente ya no procede.
    const again = await http()
      .post(`${declarationsUrl}/${declaration.id}/release`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(again.status).toBe(400);
  });

  it('CF-IMP-09-03 · rechaza canal inválido, DAM inexistente, DAM ajena y petición sin empresa', async () => {
    const declaration = await createDeclaration(3);

    const invalid = await http()
      .post(`${declarationsUrl}/${declaration.id}/channel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ channel: 'AZUL' });
    expect(invalid.status).toBe(400);

    const unknown = await http()
      .post(`${declarationsUrl}/dam-inexistente/channel`)
      .set('Authorization', `Bearer ${token}`)
      .send({ channel: 'VERDE' });
    expect(unknown.status).toBe(404);

    const unknownRelease = await http()
      .post(`${declarationsUrl}/dam-inexistente/release`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(unknownRelease.status).toBe(404);

    // Otra empresa no puede operar la DAM.
    const otherCompany = await createTestCompany(ctx.prisma, 'customs-channel-other');
    try {
      const otherToken = ctx.tokenFor(otherCompany.id);
      const foreign = await http()
        .post(`${declarationsUrl}/${declaration.id}/channel`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ channel: 'VERDE' });
      expect(foreign.status).toBe(404);

      const foreignRelease = await http()
        .post(`${declarationsUrl}/${declaration.id}/release`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({});
      expect(foreignRelease.status).toBe(404);
    } finally {
      await cleanupCompany(ctx.prisma, otherCompany.id);
    }

    const noCompany = await http()
      .post(`${declarationsUrl}/${declaration.id}/channel`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send({ channel: 'VERDE' });
    expect(noCompany.status).toBeGreaterThanOrEqual(400);
  });
});
