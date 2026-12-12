import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';

// Ver nota de CI-IMP-04: la configuración principal carga `test/setup.ts`, que
// apunta DATABASE_URL a un mock; aquí devolvemos la app a la base de pruebas.
const testUrl = process.env.TEST_DATABASE_URL;
if (testUrl) {
  process.env.DATABASE_URL = testUrl;
  process.env.DIRECT_URL = testUrl;
  process.env.PGSSLMODE ??= 'disable';
}

/**
 * CI-IMP-06 — Sincronización etapa OC ↔ expediente (costura Aduanas).
 *
 * Registra el arribo (`LLEGADA_MEDIO_TRANSPORTE`) sobre un expediente generado
 * desde una orden confirmada y verifica contra PostgreSQL que la orden avanza de
 * etapa y el expediente cambia de estado de forma consistente. Repetir el hito
 * no duplica eventos/documentos ni retrocede etapas.
 */
describeWithDatabase('CI-IMP-06 · Sincronización OC ↔ expediente (integración)', () => {
  let ctx: IntegrationContext;
  let companyId: string;
  let token: string;

  const year = new Date().getFullYear();
  const runTag = Date.now().toString().slice(-6);
  let sequence = 1;

  const daysAgo = (days: number): Date =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const iso = (days: number): string => daysAgo(days).toISOString();

  const http = () => request(ctx.app.getHttpServer() as App);
  const auth = () => ({ Authorization: `Bearer ${token}` });

  type LinkedExpediente = {
    orderId: string;
    orderNumber: string;
    shipmentId: string;
    shipmentNumber: string;
  };

  /**
   * Crea la orden, la confirma en Compras, genera el expediente y registra el
   * B/L (requisito del arribo). Deja la orden en etapa 1 y el expediente
   * EN_TRANSITO, que es el punto de partida de la costura bajo prueba.
   */
  const createLinkedExpediente = async (): Promise<LinkedExpediente> => {
    const seq = sequence++;
    const orderNumber = `OC-CI6-${runTag}-${seq}`;

    const order = await http()
      .post('/api/v1/customs/orders')
      .set(auth())
      .send({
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
      })
      .expect(201);

    await http()
      .post(`/api/v1/purchases/${order.body.id}/confirm-import`)
      .set(auth())
      .send({})
      .expect(200);

    const shipment = await http()
      .post(`/api/v1/customs/orders/${order.body.id}/generate-shipment`)
      .set(auth())
      .send({
        destinationCustoms: '118',
        etdDate: iso(30),
        etaDate: iso(2),
      })
      .expect(201);

    await http()
      .patch(`/api/v1/customs/shipments/${shipment.body.id}`)
      .set(auth())
      .send({
        bl_number: `COSU63491234${String(seq).padStart(2, '0')}`,
        issuer_name: 'Maersk Line',
        destination_customs: '118',
      })
      .expect(200);

    return {
      orderId: order.body.id,
      orderNumber,
      shipmentId: shipment.body.id,
      shipmentNumber: shipment.body.shipment_number,
    };
  };

  const arrivalPayload = (reference: string) => ({
    event_type: 'LLEGADA_MEDIO_TRANSPORTE',
    event_timestamp: iso(2),
    event_value: 'Arribo de nave al puerto del Callao conforme',
    reference_code: reference,
    registered_by: 'OPERADOR_ADUANERO',
  });

  const getOrder = async (orderId: string) =>
    (
      await http()
        .get(`/api/v1/customs/orders/${orderId}`)
        .set(auth())
        .expect(200)
    ).body;

  const getShipment = async (shipmentId: string) =>
    (
      await http()
        .get(`/api/v1/customs/shipments/${shipmentId}`)
        .set(auth())
        .expect(200)
    ).body;

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'stage-sync');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CI-IMP-06-01 · el arribo avanza la orden a Arribo y deja el expediente ARRIBADO', async () => {
    const linked = await createLinkedExpediente();

    // Punto de partida: la orden fue confirmada y, al registrar el B/L, el
    // propio expediente ya la había llevado a la etapa 3 (Embarque).
    const beforeOrder = await getOrder(linked.orderId);
    expect(beforeOrder.currentStageIndex).toBe(3);
    expect(beforeOrder.currentStage).toBe('Embarque');
    expect(beforeOrder.status).toBe('EN_TRANSITO');
    expect(beforeOrder.shipment?.id).toBe(linked.shipmentId);
    const beforeShipment = await getShipment(linked.shipmentId);
    expect(beforeShipment.status).toBe('EN_TRANSITO');

    await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send(arrivalPayload(`MAN-${runTag}1`))
      .expect(201);

    // La orden vinculada avanza de etapa y estado.
    const order = await getOrder(linked.orderId);
    expect(order.currentStageIndex).toBe(5);
    expect(order.currentStage).toBe('Arribo');
    expect(order.status).toBe('ARRIBADA');

    // El expediente cambia de estado de forma consistente.
    const shipment = await getShipment(linked.shipmentId);
    expect(shipment.status).toBe('ARRIBADO');
    expect(shipment.transport_doc_number).toContain('COSU63491234');

    // El hito queda persistido y se adjunta el aviso de llegada a la orden.
    const arrivalEvents = await ctx.prisma.customsEvent.count({
      where: {
        shipment_id: linked.shipmentId,
        event_type: 'LLEGADA_MEDIO_TRANSPORTE',
      },
    });
    expect(arrivalEvents).toBe(1);

    const orderDoc = await ctx.prisma.importOrderDocument.findFirst({
      where: { order_id: linked.orderId, document_type: 'AVISO_LLEGADA' },
    });
    expect(orderDoc).not.toBeNull();
    expect(orderDoc?.document_number).toBe(`MAN-${runTag}1`);
    expect(orderDoc?.stage_index).toBe(5);
    expect(orderDoc?.file_name).toContain(linked.shipmentNumber);
  });

  it('CI-IMP-06-02 · repetir el arribo no duplica el hito ni retrocede la etapa', async () => {
    const linked = await createLinkedExpediente();

    await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send(arrivalPayload(`MAN-${runTag}2`))
      .expect(201);

    const afterFirst = await getOrder(linked.orderId);
    expect(afterFirst.currentStageIndex).toBe(5);
    expect(afterFirst.status).toBe('ARRIBADA');

    // Segundo arribo: rechazado como duplicado.
    const repeated = await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send(arrivalPayload(`MAN-${runTag}2`));
    expect(repeated.status).toBe(400);
    expect(JSON.stringify(repeated.body)).toContain('ya fue registrado');

    // Sin duplicados ni retroceso.
    expect(
      await ctx.prisma.customsEvent.count({
        where: { shipment_id: linked.shipmentId, event_type: 'LLEGADA_MEDIO_TRANSPORTE' },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.importOrderDocument.count({
        where: { order_id: linked.orderId, document_type: 'AVISO_LLEGADA' },
      }),
    ).toBe(1);

    const orderAfterRepeat = await getOrder(linked.orderId);
    expect(orderAfterRepeat.currentStageIndex).toBe(5);
    expect(orderAfterRepeat.currentStage).toBe('Arribo');
    expect(orderAfterRepeat.status).toBe('ARRIBADA');
    expect((await getShipment(linked.shipmentId)).status).toBe('ARRIBADO');

    // Un hito anterior (EMBARQUE) registrado después del arribo tampoco
    // retrocede la etapa, porque la sincronización solo avanza.
    await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send({
        event_type: 'EMBARQUE',
        event_timestamp: iso(31),
        event_value: 'Zarpe confirmado desde Shanghái',
        reference_code: `EMB-${runTag}2`,
      })
      .expect(201);

    const orderAfterOlderEvent = await getOrder(linked.orderId);
    expect(orderAfterOlderEvent.currentStageIndex).toBe(5);
    expect(orderAfterOlderEvent.currentStage).toBe('Arribo');
    expect(orderAfterOlderEvent.status).toBe('ARRIBADA');
    expect((await getShipment(linked.shipmentId)).status).toBe('ARRIBADO');
  });

  it('CI-IMP-06-03 · el término de descarga avanza a Almacén Aduanero sin desmarcar el arribo', async () => {
    const linked = await createLinkedExpediente();

    await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send(arrivalPayload(`MAN-${runTag}3`))
      .expect(201);

    await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send({
        event_type: 'TERMINO_DESCARGA',
        event_timestamp: iso(1),
        event_value: 'Descarga de contenedores finalizada sin incidencias',
        reference_code: `TAR-${runTag}3`,
        registered_by: 'OPERADOR_ADUANERO',
      })
      .expect(201);

    const order = await getOrder(linked.orderId);
    expect(order.currentStageIndex).toBe(6);
    expect(order.currentStage).toBe('Almacén Aduanero');
    expect(order.status).toBe('ARRIBADA');

    // El expediente no pierde el arribo alcanzado.
    expect((await getShipment(linked.shipmentId)).status).toBe('ARRIBADO');

    const dischargeDoc = await ctx.prisma.importOrderDocument.findFirst({
      where: { order_id: linked.orderId, document_type: 'OTRO' },
    });
    expect(dischargeDoc).not.toBeNull();
    expect(dischargeDoc?.stage_index).toBe(6);

    // Repetir el término de descarga: rechazado y sin retroceso de etapa.
    const repeated = await http()
      .post(`/api/v1/customs/shipments/${linked.shipmentId}/events`)
      .set(auth())
      .send({
        event_type: 'TERMINO_DESCARGA',
        event_timestamp: iso(0),
        event_value: 'Segundo intento de término de descarga',
        reference_code: `TAR-${runTag}4`,
      });
    expect(repeated.status).toBe(400);

    const orderAfterRepeat = await getOrder(linked.orderId);
    expect(orderAfterRepeat.currentStageIndex).toBe(6);
    expect(orderAfterRepeat.status).toBe('ARRIBADA');
    expect(
      await ctx.prisma.customsEvent.count({
        where: { shipment_id: linked.shipmentId, event_type: 'TERMINO_DESCARGA' },
      }),
    ).toBe(1);
    expect((await getShipment(linked.shipmentId)).status).toBe('ARRIBADO');
  });
});
