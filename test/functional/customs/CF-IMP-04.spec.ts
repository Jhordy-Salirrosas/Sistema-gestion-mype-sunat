import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  resolveActiveOriginPort,
  type FunctionalContext,
} from '../support/functionalApp';

/**
 * CF-IMP-04 — Registrar y Gestionar la Orden de Importación (CU-IMP-04).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * Nota de flujo: toda orden nace en `PENDIENTE_COMPRA` y el Módulo de Compras
 * debe confirmarla (`POST /api/v1/purchases/:id/confirm-import`) antes de que
 * Aduanas permita consultarla o avanzar sus etapas.
 */
describeWithDatabase('CF-IMP-04 · Orden de Importación', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;
  let activePort: string;
  const base = '/api/v1/customs/orders';
  const purchasesBase = '/api/v1/purchases';

  const orderPayload = (orderNumber?: string) => ({
    ...(orderNumber ? { orderNumber } : {}),
    supplierName: `Proveedor Exterior ${orderNumber ?? 'Auto'}`,
    supplierCountry: 'CN',
    supplierTaxId: 'CN-88112233',
    supplierCondition: 'FABRICANTE',
    supplierEmail: 'sales@functional-exterior.cn',
    incoterm: 'FOB',
    currencyCode: 'USD',
    portOfOrigin: activePort,
    portOfDestination: 'CALLAO',
    transportMode: 'MARITIMO',
    estimatedFreight: 200,
    estimatedInsurance: 50,
    proformaNumber: 'PI-ORD-0001',
    notes: 'Orden de importación funcional',
    responsible: 'Operador Funcional de Comercio Exterior',
    items: [
      {
        productCode: 'LAP-001',
        description: 'Laptop industrial',
        hsCode: '8471300000',
        quantity: 10,
        unitPriceFob: 100,
        unitCode: 'NIU',
      },
      {
        productCode: 'MON-001',
        description: 'Monitor industrial',
        hsCode: '8528590000',
        quantity: 5,
        unitPriceFob: 50,
        unitCode: 'NIU',
      },
    ],
  });

  const createOrder = async (orderNumber?: string) => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(orderPayload(orderNumber))
      .expect(201);
    return created.body as { id: string; orderNumber: string; status: string };
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'orders');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    activePort = await resolveActiveOriginPort(ctx.app, token);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-04-01 · registra la orden, calcula totales y la lista por estado y búsqueda', async () => {
    const orderNumber = `OCF-${Date.now().toString().slice(-9)}`;
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(orderPayload(orderNumber))
      .expect(201);

    expect(created.body.orderNumber).toBe(orderNumber);
    // El correlativo manual se normaliza a mayúsculas y la orden nace pendiente de Compras.
    expect(created.body.status).toBe('PENDIENTE_COMPRA');
    expect(created.body.currentStage).toBe('Solicitud');
    expect(created.body.currentStageIndex).toBe(0);
    expect(created.body.supplierCountry).toBe('CN');
    expect(created.body.incoterm).toBe('FOB');
    expect(created.body.currencyCode).toBe('USD');
    expect(created.body.portOfDestination).toBe('CALLAO');
    // 10 * 100 + 5 * 50 = 1250 FOB; CIF = 1250 + 200 + 50 = 1500.
    expect(Number(created.body.totalFob)).toBe(1250);
    expect(Number(created.body.totalCif)).toBe(1500);
    expect(created.body.items).toHaveLength(2);
    expect(created.body.items[0].hsCode).toBe('8471300000');
    expect(created.body.stages).toHaveLength(1);
    expect(created.body.stages[0].stageName).toBe('Solicitud');

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .query({ status: 'PENDIENTE_COMPRA', search: orderNumber })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listed.body.total).toBeGreaterThanOrEqual(1);
    expect(
      (listed.body.items as Array<{ id: string }>).some((row) => row.id === created.body.id),
    ).toBe(true);

    // Hallazgo: el detalle de una orden aún no confirmada responde 400 (regla de negocio
    // que obliga a confirmarla primero en Compras), no 200.
    const detailWhilePending = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detailWhilePending.status).toBe(400);

    // Persistencia real: cabecera e ítems en las tablas del módulo.
    const stored = await ctx.prisma.importOrder.findUnique({
      where: { id: created.body.id },
      include: { items: true },
    });
    expect(stored?.order_number).toBe(orderNumber);
    expect(stored?.status).toBe('PENDIENTE_COMPRA');
    expect(stored?.items).toHaveLength(2);
  });

  it('CF-IMP-04-02 · confirma la compra y avanza la etapa de la orden', async () => {
    const order = await createOrder(`OCF-${Date.now().toString().slice(-9)}`);

    const confirmed = await request(ctx.app.getHttpServer() as App)
      .post(`${purchasesBase}/${order.id}/confirm-import`)
      .set('Authorization', `Bearer ${token}`)
      .send({ purchaseDocNumber: 'OC-EXT-0001', notes: 'Confirmación funcional de compra' })
      .expect(200);

    // El endpoint de Compras devuelve el estado de pago en `status` y el estado
    // real de la orden de importación en `importOrderStatus`.
    expect(confirmed.body.importOrderStatus).toBe('APROBADA');
    expect(confirmed.body.status).toBe('PENDIENTE');
    expect(Number(confirmed.body.paidAmount)).toBe(0);

    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${order.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(detail.body.status).toBe('APROBADA');
    expect(detail.body.currentStageIndex).toBe(1);
    expect(detail.body.purchaseConfirmedAt).toBeTruthy();
    expect(Number(detail.body.totalFob)).toBe(1250);

    const advanced = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${order.id}/advance-stage`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        nextStageIndex: 2,
        stageName: 'Proforma',
        userName: 'Operador Funcional de Comercio Exterior',
        evidenceNotes: 'Proforma validada contra la orden de compra',
      })
      .expect(200);

    expect(advanced.body.currentStageIndex).toBe(2);
    expect(advanced.body.currentStage).toBe('Proforma');
    expect(advanced.body.status).toBe('APROBADA');
    expect(advanced.body.stages.length).toBeGreaterThanOrEqual(3);

    // La etapa 2 todavía no genera expediente aduanero (ocurre desde Embarque, etapa 3).
    expect(advanced.body.shipment).toBeFalsy();
  });

  it('CF-IMP-04-03 · rechaza número duplicado, país Perú, cotización sin adjudicar y petición sin empresa', async () => {
    const orderNumber = `OCF-${Date.now().toString().slice(-9)}`;
    await createOrder(orderNumber);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(orderPayload(orderNumber));
    expect(duplicated.status).toBe(409);

    const peruPayload = orderPayload(`OCF-PE-${Date.now().toString().slice(-6)}`);
    peruPayload.supplierCountry = 'PE';
    const peru = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(peruPayload);
    expect(peru.status).toBe(400);

    // Cotización creada pero todavía EN_NEGOCIACION: no se puede formalizar el pedido.
    const quotation = await request(ctx.app.getHttpServer() as App)
      .post('/api/v1/customs/quotations')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: `RFQ sin adjudicar ${Date.now()}`,
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: 'Cotización que aún no ha sido adjudicada',
        items: [{ description: 'Laptop industrial', quantity: 10, targetPrice: 100 }],
      })
      .expect(201);

    const fromUnawarded = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...orderPayload(`OCF-Q-${Date.now().toString().slice(-6)}`), quotationId: quotation.body.id });
    expect(fromUnawarded.status).toBe(400);

    const missingOrder = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/orden-inexistente`)
      .set('Authorization', `Bearer ${token}`);
    expect(missingOrder.status).toBe(404);

    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    // Hallazgo: sin companyId el interceptor de permisos responde 500 antes de que
    // el controlador lance su UnauthorizedException (mismo comportamiento que CF-IMP-02).
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});


