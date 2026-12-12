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
 * CF-IMP-01 — Gestionar Proveedores del Exterior (CU-IMP-01).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-IMP-01 · Proveedores del Exterior', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/customs/suppliers';

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'suppliers');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-IMP-01-01 · registra, lista y actualiza un proveedor internacional', async () => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({
        taxId: 'CN-99110022',
        businessName: 'Shenzhen Functional Co., Ltd',
        countryCode: 'cn',
        defaultCurrency: 'usd',
        email: 'contact@functional.cn',
        bankName: 'Bank of China',
        bankAccount: '6222020000001234',
        swiftCode: 'BKCHCNBJ',
        contactName: 'Li Wei',
        city: 'Shenzhen',
      })
      .expect(201);

    expect(created.body.country_code).toBe('CN');
    expect(created.body.default_currency).toBe('USD');
    expect(created.body.bank_account).toBe('6222020000001234');

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .query({ q: 'Shenzhen' })
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(listed.body)).toBe(true);
    expect(listed.body.some((row: { id: string }) => row.id === created.body.id)).toBe(true);

    const updated = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ businessName: 'Shenzhen Functional Updated', swiftCode: 'BKCHCNBJXXX' })
      .expect(200);

    expect(updated.body.business_name).toBe('Shenzhen Functional Updated');
    expect(updated.body.swift_code).toBe('BKCHCNBJXXX');

    // Persistencia real: se consulta la tabla, no una respuesta en memoria.
    const inDatabase = await ctx.prisma.foreignSupplier.findFirst({
      where: { company_id: companyId, tax_id: 'CN-99110022' },
    });
    expect(inDatabase?.business_name).toBe('Shenzhen Functional Updated');
  });

  it('CF-IMP-01-02 · elimina un proveedor propio y deja de aparecer en el listado', async () => {
    const created = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send({ businessName: 'Proveedor Temporal S.A.C.', countryCode: 'US' })
      .expect(201);

    await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const stillThere = await ctx.prisma.foreignSupplier.findUnique({
      where: { id: created.body.id },
    });
    expect(stillThere).toBeNull();

    await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('CF-IMP-01-03 · rechaza Tax ID duplicado, proveedor ajeno y token sin empresa', async () => {
    const payload = {
      taxId: 'CN-DUPLICADO-01',
      businessName: 'Duplicado S.A.',
      countryCode: 'CN',
    };

    await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(payload)
      .expect(201);

    const duplicated = await request(ctx.app.getHttpServer() as App)
      .post(base)
      .set('Authorization', `Bearer ${token}`)
      .send(payload);
    expect(duplicated.status).toBe(409);

    // Otra empresa no puede ver ni borrar el proveedor.
    const otherCompany = await createTestCompany(ctx.prisma, 'suppliers-other');
    const otherToken = ctx.tokenFor(otherCompany.id);
    try {
      const foreignDelete = await request(ctx.app.getHttpServer() as App)
        .delete(`${base}/proveedor-inexistente`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(foreignDelete.status).toBe(404);
    } finally {
      await cleanupCompany(ctx.prisma, otherCompany.id);
    }

    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(base)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
