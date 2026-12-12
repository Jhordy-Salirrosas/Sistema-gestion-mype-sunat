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
 * CF-IMP-03 — Adjudicar Proforma Ganadora (CU-IMP-03).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-IMP-03 · Adjudicar Proforma Ganadora', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;
  let activePort: string;
  const base = '/api/v1/customs/quotations';

  const pdfData =
    'data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2c+PgplbmRvYmoKdHJhaWxlcgo8PC9Sb290IDEgMCBSPj4KJSVFT0YK';

  const quotationPayload = (title: string) => ({
    title,
    targetIncoterm: 'FOB',
    targetCurrency: 'USD',
    notes: 'Requerimiento funcional para la adjudicación de la oferta ganadora',
    items: [
      {
        description: 'Laptop industrial',
        quantity: 100,
        targetPrice: 800,
        hsCode: '8471300000',
      },
    ],
  });

  const proformaPayload = (number: string, totalFob = 1200) => ({
    supplierName: `Shenzhen Functional ${number}`,
    supplierCountry: 'CN',
    proformaNumber: number,
    incoterm: 'FOB',
    originPort: activePort,
    currencyCode: 'USD',
    totalFob,
    estimatedFreight: 1200,
    estimatedInsurance: 300,
    leadTimeDays: 30,
    paymentTerms: 'Transferencia 50% anticipo / 50% contra B/L',
    notes: 'Oferta funcional para la adjudicación',
    documentName: 'proforma.pdf',
    documentMimeType: 'application/pdf',
    documentSizeBytes: 1024,
    documentData: pdfData,
    items: [
      { description: 'Laptop industrial', quantity: 60, unitPrice: 10, hsCode: '8471300000' },
      { description: 'Monitor industrial', quantity: 40, unitPrice: 15, hsCode: '8528590000' },
    ],
  });

  const createQuotation = async (title: string) => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(quotationPayload(title))
      .expect(201);
    return created.body as { id: string; status: string };
  };

  const addProforma = async (quotationId: string, number: string, totalFob = 1200) => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotationId}/proformas`)
      .set('Authorization', `Bearer ${token}`)
      .send(proformaPayload(number, totalFob))
      .expect(201);
    return created.body as { id: string; status: string; proforma_number: string };
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'award');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
    activePort = await resolveActiveOriginPort(ctx.app, token);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-03-01 · adjudica la oferta ganadora y descarta las alternativas', async () => {
    const quotation = await createQuotation(`RFQ Adjudicación ${Date.now()}`);
    const winner = await addProforma(quotation.id, `PI-W-${Date.now().toString().slice(-6)}`, 1200);
    const loser = await addProforma(quotation.id, `PI-L-${Date.now().toString().slice(-6)}`, 1500);

    const awarded = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${winner.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Mejor relación precio / plazo de entrega en el comparativo final.' })
      .expect(200);

    expect(awarded.body.quotationId).toBe(quotation.id);
    expect(awarded.body.awardedProformaId).toBe(winner.id);
    expect(awarded.body.awardReason).toBe(
      'Mejor relación precio / plazo de entrega en el comparativo final.',
    );
    // La adjudicación NO crea el pedido: queda pendiente de formalizarse en CU-IMP-04.
    expect(awarded.body.pendingOrderRegistration).toBe(true);
    expect(awarded.body.generatedOrder).toBeNull();

    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${quotation.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(detail.body.status).toBe('ADJUDICADA');
    expect(detail.body.awardedProformaId).toBe(winner.id);
    expect(detail.body.awardReason).toContain('comparativo');
    expect(detail.body.order).toBeNull();

    const byId = new Map<string, { status: string; rejectionReason: string | null }>(
      (detail.body.proformas as Array<{ id: string; status: string; rejectionReason: string | null }>).map(
        (p) => [p.id, p],
      ),
    );
    expect(byId.get(winner.id)?.status).toBe('GANADORA');
    expect(byId.get(loser.id)?.status).toBe('DESCARTADA_EN_CARTERA');
    expect(byId.get(loser.id)?.rejectionReason).toBeTruthy();

    // Persistencia real en las tablas de cotización y proforma.
    const storedQuotation = await ctx.prisma.importQuotation.findUnique({
      where: { id: quotation.id },
    });
    expect(storedQuotation?.status).toBe('ADJUDICADA');
    expect(storedQuotation?.awarded_proforma_id).toBe(winner.id);

    const storedProformas = await ctx.prisma.importProforma.findMany({
      where: { quotation_id: quotation.id },
    });
    expect(storedProformas.find((p) => p.id === winner.id)?.status).toBe('GANADORA');
    expect(storedProformas.find((p) => p.id === loser.id)?.status).toBe('DESCARTADA_EN_CARTERA');
  });

  it('CF-IMP-03-02 · rechaza motivo vacío, proforma ajena y adjudicación duplicada', async () => {
    const quotation = await createQuotation(`RFQ Errores ${Date.now()}`);
    const proforma = await addProforma(quotation.id, `PI-E-${Date.now().toString().slice(-6)}`);
    const otherQuotation = await createQuotation(`RFQ Ajena ${Date.now()}`);
    const foreignProforma = await addProforma(
      otherQuotation.id,
      `PI-F-${Date.now().toString().slice(-6)}`,
    );

    // Motivo compuesto solo por espacios: el DTO lo acepta y el servicio lo rechaza al limpiarlo.
    const blankReason = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${proforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: '   ' });
    expect(blankReason.status).toBe(400);

    // Proforma que pertenece a otra cotización.
    const foreign = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${foreignProforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Intento de adjudicar una oferta de otra negociación' });
    expect(foreign.status).toBe(404);

    // Cotización inexistente.
    const missingQuotation = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/cotizacion-inexistente/proformas/${proforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Cotización inexistente' });
    expect(missingQuotation.status).toBe(404);

    // Primera adjudicación válida y segundo intento sobre la misma cotización.
    await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${proforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Oferta seleccionada por cumplir el plazo requerido.' })
      .expect(200);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${proforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Segundo intento de adjudicación' });
    expect(duplicated.status).toBe(409);
  });

  it('CF-IMP-03-03 · bloquea añadir, editar o borrar ofertas tras adjudicar', async () => {
    const quotation = await createQuotation(`RFQ Congelada ${Date.now()}`);
    const proforma = await addProforma(quotation.id, `PI-C-${Date.now().toString().slice(-6)}`);

    await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas/${proforma.id}/award`)
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Oferta única y conforme al requerimiento técnico.' })
      .expect(200);

    const addAfterAward = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/${quotation.id}/proformas`)
      .set('Authorization', `Bearer ${token}`)
      .send(proformaPayload(`PI-X-${Date.now().toString().slice(-6)}`));
    expect(addAfterAward.status).toBe(400);

    const updateAfterAward = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/${quotation.id}/proformas/${proforma.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ totalFob: 999 });
    expect(updateAfterAward.status).toBe(400);

    const deleteAfterAward = await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/${quotation.id}/proformas/${proforma.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(deleteAfterAward.status).toBe(400);

    // La cotización sigue intacta y la proforma ganadora permanece.
    const detail = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/${quotation.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(detail.body.status).toBe('ADJUDICADA');
    expect(detail.body.proformas).toHaveLength(1);
    expect(detail.body.proformas[0].id).toBe(proforma.id);
  });
});


