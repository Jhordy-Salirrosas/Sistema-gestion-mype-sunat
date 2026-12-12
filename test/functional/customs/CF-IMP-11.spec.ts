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
 * CF-IMP-11 — Confirmar Recepción Física en Almacén (CU-IMP-11).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`). La única preparación
 * es la DAM numerada, que se crea con la propia API (`POST /customs/declarations`).
 */
describeWithDatabase('CF-IMP-11 · Recepción Física en Almacén', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const declarationsUrl = '/api/v1/customs/declarations';
  const base = '/api/v1/customs/goods-receipt';

  const runSuffix = Date.now().toString().slice(-5);
  const duaNumber = (seq: number) => `118-${new Date().getFullYear()}-10-${runSuffix}${seq}`;

  const http = () => request(ctx.app.getHttpServer() as App);

  /** La entidad de dominio se serializa con sus `props` internos. */
  const normalizeReceipt = (body: any) => {
    const raw = body?.props ?? body ?? {};
    const items = body?.itemsList ?? body?.items ?? raw?.items ?? [];
    return { ...raw, items } as Record<string, any>;
  };

  const declarationPayload = (seq: number) => ({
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
        item_code: `SKU-IMP-11-${seq}`,
        hs_code: '8471300000',
        commercial_description: 'Laptop industrial 14 pulgadas',
        quantity: 10,
        unit_code: 'NIU',
        fob_unit_usd: 100,
      },
    ],
  });

  const createDeclaration = async (seq: number): Promise<string> => {
    const created = await http()
      .post(declarationsUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(declarationPayload(seq))
      .expect(201);
    return created.body.id as string;
  };

  const receiptPayload = (declarationId: string, seq: number, overrides: Record<string, any> = {}) => ({
    receiptNumber: `REC-${new Date().getFullYear()}-${runSuffix}${seq}`,
    declarationId,
    warehouseCode: 'ALM-01',
    responsibleName: 'Carlos Almacén Functional',
    responsibleDni: '44556677',
    containerNumber: 'MSCU1234567',
    sealNumber: 'PREC-889900',
    receptionType: 'TOTAL',
    observations: 'Recepción física verificada en rampa',
    items: [
      {
        productCode: `SKU-IMP-11-${seq}`,
        commercialDescription: 'Laptop industrial 14 pulgadas',
        declaredQuantity: 10,
        receivedQuantity: 10,
        unitCode: 'NIU',
      },
    ],
    ...overrides,
  });

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'goods-receipt');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-11-01 · confirma el acta de recepción total y la consulta por ID y por DAM', async () => {
    const declarationId = await createDeclaration(1);

    const created = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(receiptPayload(declarationId, 1))
      .expect(201);

    const receipt = normalizeReceipt(created.body);
    expect(receipt.receiptNumber).toBe(`REC-${new Date().getFullYear()}-${runSuffix}1`);
    expect(receipt.declarationId).toBe(declarationId);
    expect(receipt.warehouseCode).toBe('ALM-01');
    expect(receipt.status).toBe('CONFORME');
    expect(receipt.items).toHaveLength(1);

    // Persistencia real del acta y de sus líneas.
    const inDatabase = await ctx.prisma.goodsReceipt.findFirst({
      where: { company_id: companyId, declaration_id: declarationId },
      include: { items: true },
    });
    expect(inDatabase?.receipt_number).toBe(receipt.receiptNumber);
    expect(inDatabase?.status).toBe('CONFORME');
    expect(inDatabase?.items).toHaveLength(1);
    expect(Number(inDatabase?.items[0].difference_quantity)).toBe(0);

    const detail = await http()
      .get(`${base}/${inDatabase!.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(normalizeReceipt(detail.body).receiptNumber).toBe(receipt.receiptNumber);

    const listed = await http()
      .get(base)
      .query({ declarationId })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const rows = Array.isArray(listed.body) ? listed.body.map(normalizeReceipt) : [];
    expect(rows.some((row: any) => row.receiptNumber === receipt.receiptNumber)).toBe(true);
  });

  it('CF-IMP-11-02 · registra recepción parcial con faltante y marca CON_DISCREPANCIA', async () => {
    const declarationId = await createDeclaration(2);

    const payload = receiptPayload(declarationId, 2, {
      receptionType: 'PARCIAL',
      observations: 'Faltante detectado en el conteo de rampa',
      items: [
        {
          productCode: 'SKU-IMP-11-2',
          commercialDescription: 'Laptop industrial 14 pulgadas',
          declaredQuantity: 10,
          receivedQuantity: 8,
          damagedQuantity: 1,
          discrepancyReason: 'FALTANTE_ORIGEN',
          unitCode: 'NIU',
        },
      ],
    });

    const created = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(payload)
      .expect(201);

    const receipt = normalizeReceipt(created.body);
    expect(receipt.receptionType).toBe('PARCIAL');
    expect(receipt.status).toBe('CON_DISCREPANCIA');

    const inDatabase = await ctx.prisma.goodsReceipt.findFirst({
      where: { company_id: companyId, declaration_id: declarationId },
      include: { items: true },
    });
    expect(inDatabase?.status).toBe('CON_DISCREPANCIA');
    // 8 recibidas - 10 declaradas = -2 de diferencia; 1 averiada.
    expect(Number(inDatabase?.items[0].difference_quantity)).toBe(-2);
    expect(Number(inDatabase?.items[0].damaged_quantity)).toBe(1);
    expect(inDatabase?.items[0].discrepancy_reason).toBe('FALTANTE_ORIGEN');

    const filtered = await http()
      .get(base)
      .query({ declarationId, status: 'CON_DISCREPANCIA' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const rows = Array.isArray(filtered.body) ? filtered.body.map(normalizeReceipt) : [];
    expect(rows.some((row: any) => row.declarationId === declarationId)).toBe(true);
  });

  it('CF-IMP-11-03 · rechaza duplicados, averiados mayores a lo recibido y DAM inexistente', async () => {
    const declarationId = await createDeclaration(3);

    await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(receiptPayload(declarationId, 3))
      .expect(201);

    // Segunda acta para la misma DAM.
    const duplicated = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(receiptPayload(declarationId, 3, { receiptNumber: `REC-DUP-${runSuffix}` }));
    expect(duplicated.status).toBe(400);

    // Nueva DAM para validar reglas de ítems sin chocar con el duplicado.
    const otherDeclarationId = await createDeclaration(4);

    const damagedOverReceived = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(
        receiptPayload(otherDeclarationId, 4, {
          receiptNumber: `REC-BAD-${runSuffix}`,
          items: [
            {
              productCode: 'SKU-IMP-11-4',
              commercialDescription: 'Laptop industrial 14 pulgadas',
              declaredQuantity: 10,
              receivedQuantity: 5,
              damagedQuantity: 6,
              discrepancyReason: 'DANO_EMBALAJE',
              unitCode: 'NIU',
            },
          ],
        }),
      );
    expect(damagedOverReceived.status).toBe(400);

    // Faltante sin motivo de rampa.
    const missingReason = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(
        receiptPayload(otherDeclarationId, 4, {
          receiptNumber: `REC-NORSN-${runSuffix}`,
          items: [
            {
              productCode: 'SKU-IMP-11-4',
              commercialDescription: 'Laptop industrial 14 pulgadas',
              declaredQuantity: 10,
              receivedQuantity: 7,
              unitCode: 'NIU',
            },
          ],
        }),
      );
    expect(missingReason.status).toBe(400);

    const unknownDeclaration = await http()
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(receiptPayload('dam-inexistente', 5, { receiptNumber: `REC-UNK-${runSuffix}` }));
    expect(unknownDeclaration.status).toBe(404);

    await http()
      .get(`${base}/acta-inexistente`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);

    const noCompany = await http()
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(noCompany.status).toBeGreaterThanOrEqual(400);
  });
});
