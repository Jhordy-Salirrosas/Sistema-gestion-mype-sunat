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
 * CF-IMP-06 — Expediente en Tránsito y Arribo (CU-IMP-06).
 *
 * Cubre el ciclo logístico del expediente de importación sobre la API real y
 * PostgreSQL de pruebas: creación con número EXP-YYYY-NNNN, actualización de
 * datos de travesía (B/L y naviera), bitácora de hitos (EMBARQUE, LLEGADA y
 * TÉRMINO DE DESCARGA) y adjunto de documentos de sustento.
 */
describeWithDatabase('CF-IMP-06 · Expediente en Tránsito y Arribo', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/customs/shipments';
  const year = new Date().getFullYear();
  let sequence = 6100;

  const nextNumber = (): string => `EXP-${year}-${sequence++}`;
  const daysAgo = (days: number): Date =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const iso = (days: number): string => daysAgo(days).toISOString();

  const createShipment = (overrides: Record<string, unknown> = {}) =>
    request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: nextNumber(),
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
        etd_date: iso(30),
        eta_date: iso(5),
        order_reference: `OC-FUNC-${Date.now()}`,
        ...overrides,
      });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'transito');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-06-01 · crea el expediente, registra el embarque y adjunta documentos', async () => {
    const created = await createShipment();
    expect(created.status).toBe(201);
    expect(created.body.shipment_number).toMatch(/^EXP-\d{4}-\d{4,6}$/);
    expect(created.body.status).toBe('BORRADOR');
    expect(created.body.transport_mode).toBe('MARITIMO');

    const shipmentId = created.body.id as string;

    // El embarque es el primer hito logístico y pasa el expediente a tránsito.
    const embark = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'EMBARQUE',
        event_timestamp: iso(30),
        event_value: 'Zarpe confirmado desde Shanghái',
        reference_code: 'EMB-2026-01',
        registered_by: 'OPERADOR_ADUANERO',
      })
      .expect(201);

    expect(String(embark.body.event_type).toUpperCase()).toBe('EMBARQUE');
    expect(embark.body.reference_code).toBe('EMB-2026-01');

    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(detail.body.status).toBe('EN_TRANSITO');
    const events = detail.body.events ?? [];
    expect(events.some((e: any) => e.event_type === 'CREACION_EXPEDIENTE')).toBe(true);
    expect(events.some((e: any) => e.event_type === 'EMBARQUE')).toBe(true);

    // Documento comercial de sustento.
    const document = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${shipmentId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        document_type: 'FAC',
        document_number: 'F001-12345',
        issue_date: iso(31),
        issuer_name: 'Shenzhen Functional Co. Ltd',
        storage_url: 'https://storage.test/functional/fac.pdf',
      })
      .expect(201);

    expect(document.body.document_type).toBe('FAC');
    expect(document.body.document_number).toBe('F001-12345');

    const afterDocument = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (afterDocument.body.documents ?? []).some(
        (d: any) => d.document_type === 'FAC' && d.document_number === 'F001-12345',
      ),
    ).toBe(true);

    // El mismo documento no puede adjuntarse dos veces.
    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${shipmentId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        document_type: 'FAC',
        document_number: 'F001-12345',
        issue_date: iso(31),
        issuer_name: 'Shenzhen Functional Co. Ltd',
        storage_url: 'https://storage.test/functional/fac.pdf',
      });
    expect(duplicated.status).toBe(400);

    // Persistencia real de los hitos y documentos.
    expect(
      await ctx.prisma.customsEvent.count({ where: { shipment_id: shipmentId } }),
    ).toBeGreaterThanOrEqual(2);
    expect(
      await ctx.prisma.customsDocument.count({ where: { shipment_id: shipmentId } }),
    ).toBe(1);
  });

  it('CF-IMP-06-02 · actualiza datos de travesía y registra llegada y término de descarga', async () => {
    const created = await createShipment();
    expect(created.status).toBe(201);
    const shipmentId = created.body.id as string;

    // Actualización logística: B/L y naviera emisora (crea el documento TRA).
    const updated = await request(ctx.app.getHttpServer() as App)
      .patch(`${base}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        bl_number: 'COSU6349123450',
        issuer_name: 'Maersk Line',
        destination_customs: '118',
      })
      .expect(200);

    expect(updated.body.transport_doc_number).toBe('COSU6349123450');
    expect(updated.body.status).toBe('BORRADOR');

    // La llegada exige el documento de transporte ya registrado.
    const arrival = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: iso(5),
        event_value: 'Arribo de nave al puerto del Callao conforme',
        reference_code: 'MAN-2026-4581',
        registered_by: 'OPERADOR_ADUANERO',
      })
      .expect(201);

    expect(String(arrival.body.event_type).toUpperCase()).toBe('LLEGADA_MEDIO_TRANSPORTE');

    const arrived = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(arrived.body.status).toBe('ARRIBADO');

    // Término de descarga posterior al arribo.
    const discharge = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${shipmentId}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'TERMINO_DESCARGA',
        event_timestamp: iso(4),
        event_value: 'Descarga de contenedores finalizada sin incidencias',
        reference_code: 'TAR-2026-7788',
        registered_by: 'OPERADOR_ADUANERO',
      })
      .expect(201);

    expect(String(discharge.body.event_type).toUpperCase()).toBe('TERMINO_DESCARGA');

    const finalDetail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${shipmentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const eventTypes = (finalDetail.body.events ?? []).map((e: any) =>
      String(e.event_type).toUpperCase(),
    );
    expect(eventTypes).toContain('LLEGADA_MEDIO_TRANSPORTE');
    expect(eventTypes).toContain('TERMINO_DESCARGA');
    expect(finalDetail.body.status).toBe('ARRIBADO');
  });

  it('CF-IMP-06-03 · rechaza número inválido o duplicado, hitos fuera de secuencia y expediente ajeno', async () => {
    // Formato de expediente inválido.
    const invalid = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: 'EXP-26-1' });
    expect(invalid.status).toBe(400);

    const number = nextNumber();
    await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: number })
      .expect(201);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: number });
    expect(duplicated.status).toBe(409);

    // Hito sobre un expediente inexistente.
    const missing = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/expediente-inexistente/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({ event_type: 'EMBARQUE', event_timestamp: iso(1) });
    expect(missing.status).toBe(404);

    // Arribo sin B/L ni Guía Aérea registrada.
    const withoutBl = await createShipment();
    expect(withoutBl.status).toBe(201);
    const arrivalWithoutBl = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${withoutBl.body.id}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
        event_timestamp: iso(1),
        event_value: 'Intento de arribo sin documento de transporte',
        reference_code: 'MAN-2026-0001',
      });
    expect(arrivalWithoutBl.status).toBe(400);
    expect(JSON.stringify(arrivalWithoutBl.body)).toContain('B/L');

    // Fecha futura del hito.
    const future = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${withoutBl.body.id}/events`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        event_type: 'EMBARQUE',
        event_timestamp: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
      });
    expect(future.status).toBe(400);

    // Actualización sin datos de travesía y expediente inexistente.
    const emptyUpdate = await request(ctx.app.getHttpServer() as App)
      .patch(`${base}/${withoutBl.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyUpdate.status).toBe(400);

    const missingUpdate = await request(ctx.app.getHttpServer() as App)
      .patch(`${base}/expediente-inexistente`)
      .set('Authorization', `Bearer ${token}`)
      .send({ destination_customs: '118' });
    expect(missingUpdate.status).toBe(404);

    // Aislamiento multiempresa: otra empresa no ve el expediente.
    const otherCompany = await createTestCompany(ctx.prisma, 'transito-otra');
    try {
      const foreign = await request(ctx.app.getHttpServer() as App)
        .get(`${base}/${withoutBl.body.id}`)
        .set('Authorization', `Bearer ${ctx.tokenFor(otherCompany.id)}`);
      expect(foreign.status).toBe(404);
    } finally {
      await cleanupCompany(ctx.prisma, otherCompany.id);
    }

    // Petición autenticada sin empresa en el token.
    const noCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(noCompany.status).toBeGreaterThanOrEqual(400);
  });
});
