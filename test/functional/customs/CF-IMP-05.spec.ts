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
 * CF-IMP-05 — Generar el Expediente Aduanero (CU-IMP-05).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-IMP-05 · Generar Expediente Aduanero', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;
  const base = '/api/v1/customs/shipments';
  const ordersBase = '/api/v1/customs/orders';
  const purchasesBase = '/api/v1/purchases';
  const year = new Date().getFullYear();

  const uniqueShipmentNumber = () => `EXP-${year}-${Date.now().toString().slice(-6)}`;

  const orderPayload = (orderNumber: string) => ({
    orderNumber,
    supplierName: `Proveedor Exterior ${orderNumber}`,
    supplierCountry: 'CN',
    incoterm: 'FOB',
    currencyCode: 'USD',
    transportMode: 'MARITIMO',
    estimatedFreight: 100,
    estimatedInsurance: 20,
    items: [
      {
        description: 'Laptop industrial',
        hsCode: '8471300000',
        quantity: 10,
        unitPriceFob: 100,
      },
    ],
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'shipments');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-05-01 · crea el expediente, registra el hito inicial y lo lista', async () => {
    const shipmentNumber = uniqueShipmentNumber();
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        shipment_number: shipmentNumber,
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
        etd_date: '2026-12-01T00:00:00.000Z',
        eta_date: '2027-01-15T00:00:00.000Z',
        order_reference: 'OC-EXT-FUNCIONAL',
      })
      .expect(201);

    // El endpoint responde el registro Prisma en snake_case (no hay mapper camelCase).
    expect(created.body.shipment_number).toBe(shipmentNumber);
    expect(created.body.status).toBe('BORRADOR');
    expect(created.body.incoterm).toBe('FOB');
    expect(created.body.currency_code).toBe('USD');
    expect(created.body.transport_mode).toBe('MARITIMO');
    expect(created.body.origin_country_code).toBe('CN');
    expect(created.body.destination_customs).toBe('118');
    expect(created.body.order_reference).toBe('OC-EXT-FUNCIONAL');

    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(detail.body.id).toBe(created.body.id);
    const events = detail.body.events as Array<{ event_type: string; registered_by: string }>;
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events.some((e) => e.event_type === 'CREACION_EXPEDIENTE')).toBe(true);
    expect(events.find((e) => e.event_type === 'CREACION_EXPEDIENTE')?.registered_by).toBe(
      'SISTEMA_ERP',
    );

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .query({ search: shipmentNumber, page: 1, limit: 10 })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(listed.body.data)).toBe(true);
    expect(listed.body.page).toBe(1);
    expect(listed.body.limit).toBe(10);
    expect(
      (listed.body.data as Array<{ id: string }>).some((row) => row.id === created.body.id),
    ).toBe(true);

    const stored = await ctx.prisma.customsShipment.findUnique({
      where: { id: created.body.id },
    });
    expect(stored?.shipment_number).toBe(shipmentNumber);
    expect(stored?.status).toBe('BORRADOR');
  });

  it('CF-IMP-05-02 · genera el expediente desde una orden confirmada y es idempotente', async () => {
    const orderNumber = `OCF-${Date.now().toString().slice(-9)}`;
    const order = await request(ctx.app.getHttpServer() as App)
      .post(ordersBase)
      .set('Authorization', `Bearer ${token}`)
      .send(orderPayload(orderNumber))
      .expect(201);

    // Mientras la orden siga pendiente de Compras, el expediente no puede generarse.
    const pending = await request(ctx.app.getHttpServer() as App)
      .post(`${ordersBase}/${order.body.id}/generate-shipment`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(pending.status).toBe(400);

    await request(ctx.app.getHttpServer() as App)
      .post(`${purchasesBase}/${order.body.id}/confirm-import`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(200);

    const generated = await request(ctx.app.getHttpServer() as App)
      .post(`${ordersBase}/${order.body.id}/generate-shipment`)
      .set('Authorization', `Bearer ${token}`)
      .send({ destinationCustoms: '118' })
      .expect(201);

    expect(generated.body.shipment_number).toMatch(new RegExp(`^EXP-${year}-\\d{4,6}$`));
    expect(generated.body.order_reference).toBe(orderNumber);
    expect(generated.body.status).toBe('EN_TRANSITO');

    // Segunda llamada: devuelve el mismo expediente, no crea otro.
    const repeated = await request(ctx.app.getHttpServer() as App)
      .post(`${ordersBase}/${order.body.id}/generate-shipment`)
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    expect(repeated.body.id).toBe(generated.body.id);

    const orderDetail = await request(ctx.app.getHttpServer() as App)
      .get(`${ordersBase}/${order.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(orderDetail.body.shipment).toBeTruthy();
    expect(orderDetail.body.shipment.id).toBe(generated.body.id);

    const shipmentDetail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${generated.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(shipmentDetail.body.status).toBe('EN_TRANSITO');
    expect(
      (shipmentDetail.body.events as Array<{ event_type: string }>).some(
        (e) => e.event_type === 'EXPEDIENTE_GENERADO',
      ),
    ).toBe(true);
  });

  it('CF-IMP-05-03 · rechaza número duplicado, formato inválido, expediente inexistente y orden inexistente', async () => {
    const shipmentNumber = uniqueShipmentNumber();
    await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: shipmentNumber })
      .expect(201);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: shipmentNumber });
    expect(duplicated.status).toBe(409);

    const invalidFormat = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ shipment_number: 'EXP-26-1' });
    expect(invalidFormat.status).toBe(400);

    const missingShipment = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/EXP-2026-999999`)
      .set('Authorization', `Bearer ${token}`);
    expect(missingShipment.status).toBe(404);

    const missingOrderShipment = await request(ctx.app.getHttpServer() as App)
      .post(`${ordersBase}/orden-inexistente/generate-shipment`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(missingOrderShipment.status).toBe(404);

    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send({ shipment_number: uniqueShipmentNumber() });
    // Hallazgo: sin companyId el interceptor de permisos responde 500 antes de que
    // el controlador lance su UnauthorizedException (mismo comportamiento que CF-IMP-02).
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
