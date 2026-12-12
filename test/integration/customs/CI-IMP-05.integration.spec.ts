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
 * CI-IMP-05 — Multitenencia real entre dos empresas del módulo de Aduanas.
 *
 * Crea cotizaciones, órdenes, expedientes, declaraciones y liquidaciones en dos
 * empresas distintas y comprueba, contra PostgreSQL, que cada listado solo
 * expone los datos de la empresa del token y que un id ajeno responde 404.
 */
describeWithDatabase('CI-IMP-05 · Multitenencia de Aduanas (integración)', () => {
  let ctx: IntegrationContext;
  let companyA: string;
  let companyB: string;
  let tokenA: string;
  let tokenB: string;

  const year = new Date().getFullYear();
  const runTag = Date.now().toString().slice(-6);
  /** Correlativo numérico de 6 dígitos (DAM) y de 6 dígitos (expediente). */
  const correlative = (letter: 'A' | 'B') => `${runTag.slice(-5)}${letter === 'A' ? '1' : '2'}`;

  const http = () => request(ctx.app.getHttpServer() as App);
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  type TenantData = {
    companyId: string;
    quotationId: string;
    orderId: string;
    shipmentId: string;
    declarationId: string;
    settlementIds: string[];
  };

  const createTenantData = async (letter: 'A' | 'B', token: string): Promise<TenantData> => {
    const tag = `CI-IMP-05-${runTag}-${letter}`;

    const quotation = await http()
      .post('/api/v1/customs/quotations')
      .set(auth(token))
      .send({
        title: `Requerimiento ${tag}`,
        targetIncoterm: 'FOB',
        targetCurrency: 'USD',
        notes: `Especificaciones técnicas ${tag}`,
        items: [
          {
            description: 'Laptop industrial 14 pulgadas',
            quantity: 10,
            targetPrice: 100,
            hsCode: '8471300000',
          },
        ],
      })
      .expect(201);

    const order = await http()
      .post('/api/v1/customs/orders')
      .set(auth(token))
      .send({
        orderNumber: `OC-${tag}`,
        supplierName: `Proveedor Exterior ${tag}`,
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

    const shipment = await http()
      .post('/api/v1/customs/shipments')
      .set(auth(token))
      .send({
        shipment_number: `EXP-${year}-${correlative(letter)}`,
        incoterm: 'FOB',
        currency_code: 'USD',
        transport_mode: 'MARITIMO',
        origin_country_code: 'CN',
        destination_customs: '118',
        order_reference: order.body.orderNumber,
      })
      .expect(201);

    await http()
      .post('/api/v1/customs/declarations/wizard')
      .set(auth(token))
      .send({
        dua_number: `118-${year}-10-${correlative(letter)}`,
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
            product_code: `SKU-${tag}`,
            hs_code: '8471300000',
            commercial_description: 'Laptop industrial 14 pulgadas',
            quantity: 10,
            unit_code: 'NIU',
            fob_unit_usd: 100,
          },
        ],
      })
      .expect(201);

    const companyId = letter === 'A' ? companyA : companyB;
    const declaration = await ctx.prisma.customsDeclaration.findFirst({
      where: {
        company_id: companyId,
        dua_number: `118-${year}-10-${correlative(letter)}`,
      },
    });
    expect(declaration).not.toBeNull();
    const settlements = await ctx.prisma.customsSettlement.findMany({
      where: { declaration_id: declaration!.id },
      orderBy: { settlement_type: 'asc' },
    });
    expect(settlements).toHaveLength(2);

    return {
      companyId,
      quotationId: quotation.body.id,
      orderId: order.body.id,
      shipmentId: shipment.body.id,
      declarationId: declaration!.id,
      settlementIds: settlements.map((row) => row.id),
    };
  };

  let dataA: TenantData;
  let dataB: TenantData;

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const a = await createTestCompany(ctx.prisma, 'multi-a');
    companyA = a.id;
    // Evita que dos empresas compartan RUC si el reloj no avanzó entre altas.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const b = await createTestCompany(ctx.prisma, 'multi-b');
    companyB = b.id;
    tokenA = ctx.tokenFor(companyA);
    tokenB = ctx.tokenFor(companyB);

    dataA = await createTenantData('A', tokenA);
    dataB = await createTenantData('B', tokenB);
  });

  afterAll(async () => {
    if (companyA) await cleanupCompany(ctx.prisma, companyA);
    if (companyB) await cleanupCompany(ctx.prisma, companyB);
    await ctx?.app?.close();
  });

  it('CI-IMP-05-01 · cada listado de aduanas solo expone los datos de la empresa del token', async () => {
    const quotationsA = await http()
      .get('/api/v1/customs/quotations')
      .query({ search: `CI-IMP-05-${runTag}-A` })
      .set(auth(tokenA))
      .expect(200);
    expect(quotationsA.body.items.map((row: any) => row.id)).toEqual([dataA.quotationId]);

    const ordersA = await http()
      .get('/api/v1/customs/orders')
      .query({ search: `CI-IMP-05-${runTag}-A` })
      .set(auth(tokenA))
      .expect(200);
    expect(ordersA.body.items.map((row: any) => row.id)).toEqual([dataA.orderId]);

    const shipmentsA = await http()
      .get('/api/v1/customs/shipments')
      .query({ search: `EXP-${year}-${correlative('A')}` })
      .set(auth(tokenA))
      .expect(200);
    expect(shipmentsA.body.data.map((row: any) => row.id)).toEqual([dataA.shipmentId]);
    expect(shipmentsA.body.data.every((row: any) => row.company_id === companyA)).toBe(true);

    const declarationsA = await http()
      .get('/api/v1/customs/declarations')
      .set(auth(tokenA))
      .expect(200);
    const declarationIdsA = (declarationsA.body as Array<{ id: string }>).map((row) => row.id);
    expect(declarationIdsA).toContain(dataA.declarationId);
    expect(declarationIdsA).not.toContain(dataB.declarationId);

    const settlementsA = await http()
      .get('/api/v1/customs/settlements')
      .set(auth(tokenA))
      .expect(200);
    const settlementIdsA = (settlementsA.body as Array<{ id: string }>).map((row) => row.id);
    for (const id of dataA.settlementIds) expect(settlementIdsA).toContain(id);
    for (const id of dataB.settlementIds) expect(settlementIdsA).not.toContain(id);

    // Misma verificación desde la empresa B (simetría del aislamiento).
    const declarationsB = await http()
      .get('/api/v1/customs/declarations')
      .set(auth(tokenB))
      .expect(200);
    const declarationIdsB = (declarationsB.body as Array<{ id: string }>).map((row) => row.id);
    expect(declarationIdsB).toContain(dataB.declarationId);
    expect(declarationIdsB).not.toContain(dataA.declarationId);

    const ordersB = await http()
      .get('/api/v1/customs/orders')
      .query({ search: `CI-IMP-05-${runTag}-B` })
      .set(auth(tokenB))
      .expect(200);
    expect(ordersB.body.items.map((row: any) => row.id)).toEqual([dataB.orderId]);

    const quotationsB = await http()
      .get('/api/v1/customs/quotations')
      .query({ search: `CI-IMP-05-${runTag}-B` })
      .set(auth(tokenB))
      .expect(200);
    expect(quotationsB.body.items.map((row: any) => row.id)).toEqual([dataB.quotationId]);
    expect(quotationsB.body.items[0].companyId).toBe(companyB);
  });

  it('CI-IMP-05-02 · consultar por id un recurso de otra empresa responde 404', async () => {
    // Cotización ajena.
    await http()
      .get(`/api/v1/customs/quotations/${dataB.quotationId}`)
      .set(auth(tokenA))
      .expect(404);
    await http()
      .get(`/api/v1/customs/quotations/${dataA.quotationId}`)
      .set(auth(tokenB))
      .expect(404);

    // Orden ajena.
    await http()
      .get(`/api/v1/customs/orders/${dataB.orderId}`)
      .set(auth(tokenA))
      .expect(404);
    await http()
      .get(`/api/v1/customs/orders/${dataA.orderId}`)
      .set(auth(tokenB))
      .expect(404);

    // Expediente ajeno.
    await http()
      .get(`/api/v1/customs/shipments/${dataB.shipmentId}`)
      .set(auth(tokenA))
      .expect(404);
    await http()
      .get(`/api/v1/customs/shipments/${dataA.shipmentId}`)
      .set(auth(tokenB))
      .expect(404);

    // Declaración ajena (por id; el repositorio también admite dua_number).
    await http()
      .get(`/api/v1/customs/declarations/${dataB.declarationId}`)
      .set(auth(tokenA))
      .expect(404);
    await http()
      .get(`/api/v1/customs/declarations/${dataA.declarationId}`)
      .set(auth(tokenB))
      .expect(404);

    // Pero la propia sí se sirve (control positivo del mismo endpoint).
    const own = await http()
      .get(`/api/v1/customs/declarations/${dataA.declarationId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(own.body.id).toBe(dataA.declarationId);
  });

  it('CI-IMP-05-03 · las liquidaciones se aíslan por declaración y no se pueden pagar desde otra empresa', async () => {
    const ownSettlements = await http()
      .get(`/api/v1/customs/settlements/declaration/${dataA.declarationId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(ownSettlements.body.map((row: any) => row.id).sort()).toEqual(
      [...dataA.settlementIds].sort(),
    );

    // Una DAM ajena no expone liquidaciones.
    const foreignByDeclaration = await http()
      .get(`/api/v1/customs/settlements/declaration/${dataB.declarationId}`)
      .set(auth(tokenA))
      .expect(200);
    expect(foreignByDeclaration.body).toHaveLength(0);

    const foreignPending = await http()
      .get('/api/v1/customs/settlements/pending')
      .set(auth(tokenA))
      .expect(200);
    const pendingIds = (foreignPending.body as Array<{ id: string }>).map((row) => row.id);
    for (const id of dataB.settlementIds) expect(pendingIds).not.toContain(id);

    // Pagar o enviar a CxP una liquidación ajena: 404 y sin mutación.
    await http()
      .post(`/api/v1/customs/settlements/${dataB.settlementIds[0]}/pay`)
      .set(auth(tokenA))
      .send({ bank_code: '002', bank_operation_number: `OP-AJENA-${runTag}` })
      .expect(404);

    await http()
      .post(`/api/v1/customs/settlements/${dataB.settlementIds[0]}/send-to-payables`)
      .set(auth(tokenA))
      .expect(404);

    const foreignSettlement = await ctx.prisma.customsSettlement.findUnique({
      where: { id: dataB.settlementIds[0] },
    });
    expect(foreignSettlement?.status).toBe('GENERADA');
    expect(foreignSettlement?.paid_at).toBeNull();
    expect(
      await ctx.prisma.nationalPurchase.count({ where: { company_id: companyA } }),
    ).toBe(0);

    // Desde la empresa dueña, la misma liquidación sí es visible.
    const ownerView = await http()
      .get(`/api/v1/customs/settlements/declaration/${dataB.declarationId}`)
      .set(auth(tokenB))
      .expect(200);
    expect(ownerView.body.map((row: any) => row.id).sort()).toEqual(
      [...dataB.settlementIds].sort(),
    );
  });
});
