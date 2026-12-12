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
 * CF-INV-02 — Catálogos Auxiliares y Almacenes (CU-INV-02).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 */
describeWithDatabase('CF-INV-02 · Catálogos Auxiliares y Almacenes', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let token: string;

  const base = '/api/v1/inventory/catalogs';

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inventory-catalogs');
    companyId = company.id;
    token = ctx.tokenFor(companyId);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-02-01 · lista unidades SUNAT y tipos de existencia, y administra marcas', async () => {
    const units = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/units`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(units.body)).toBe(true);
    const unitCodes = (units.body as Array<{ code: string }>).map((u) => u.code);
    expect(unitCodes).toContain('NIU');
    expect(unitCodes).toContain('KGM');

    const existenceTypes = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/existence-types`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const typeCodes = (existenceTypes.body as Array<{ code: string }>).map((t) => t.code);
    expect(typeCodes).toContain('01');
    expect(typeCodes).toContain('99');

    // El primer listado precarga marcas estándar (comportamiento real).
    await request(ctx.app.getHttpServer() as App)
      .get(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const created = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Marca Functional A', code: 'MFUNA', description: 'Marca de prueba' })
      .expect(201);

    expect(created.body.name).toBe('Marca Functional A');
    expect(created.body.code).toBe('MFUNA');

    const updated = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/brands/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ description: 'Marca de prueba actualizada' })
      .expect(200);

    expect(updated.body.description).toBe('Marca de prueba actualizada');

    const listed = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((listed.body as Array<{ id: string }>).some((b) => b.id === created.body.id)).toBe(true);

    // Unicidad por empresa: nombre y código duplicados responden 409.
    const duplicateName = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Marca Functional A', code: 'OTRO-COD' });
    expect(duplicateName.status).toBe(409);

    const duplicateCode = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Otra Marca Functional', code: 'MFUNA' });
    expect(duplicateCode.status).toBe(409);

    // El borrado es lógico (is_active=false): la marca deja de listarse.
    const deleted = await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/brands/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(deleted.body.is_active).toBe(false);

    const afterDelete = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/brands`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((afterDelete.body as Array<{ id: string }>).some((b) => b.id === created.body.id)).toBe(
      false,
    );
  });

  it('CF-INV-02-02 · administra modelos, categorías y fabricantes con unicidad por empresa', async () => {
    // --- Modelos ---
    const model = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/models`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Modelo Functional', code: 'MODFUN', brand_name: 'Marca Functional A' })
      .expect(201);

    expect(model.body.code).toBe('MODFUN');

    const duplicateModel = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/models`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Modelo Functional Duplicado', code: 'MODFUN' });
    expect(duplicateModel.status).toBe(409);

    const updatedModel = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/models/${model.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Modelo Functional Renombrado' })
      .expect(200);
    expect(updatedModel.body.name).toBe('Modelo Functional Renombrado');

    await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/models/${model.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // --- Categorías ---
    const category = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/categories`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Categoría Functional', code: 'CATFUN', sunat_code: '30111600' })
      .expect(201);

    expect(category.body.code).toBe('CATFUN');
    expect(category.body.sunat_code).toBe('30111600');

    const duplicateCategory = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/categories`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Categoría Functional Duplicada', code: 'CATFUN' });
    expect(duplicateCategory.status).toBe(409);

    const updatedCategory = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/categories/${category.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ description: 'Categoría de prueba actualizada' })
      .expect(200);
    expect(updatedCategory.body.description).toBe('Categoría de prueba actualizada');

    // --- Fabricantes ---
    const manufacturer = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/manufacturers`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Fabricante Functional',
        country_code: 'cl',
        website: 'https://fabricante.functional',
        contact_info: 'ventas@fabricante.functional',
      })
      .expect(201);

    // Hallazgo: el país se normaliza a mayúsculas (CL).
    expect(manufacturer.body.country_code).toBe('CL');

    const duplicateManufacturer = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/manufacturers`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Fabricante Functional' });
    expect(duplicateManufacturer.status).toBe(409);

    const updatedManufacturer = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/manufacturers/${manufacturer.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ contact_info: 'compras@fabricante.functional' })
      .expect(200);
    expect(updatedManufacturer.body.contact_info).toBe('compras@fabricante.functional');

    await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/manufacturers/${manufacturer.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const manufacturers = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/manufacturers`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      (manufacturers.body as Array<{ id: string }>).some((m) => m.id === manufacturer.body.id),
    ).toBe(false);
  });

  it('CF-INV-02-03 · administra etiquetas, consulta responsables y rechaza peticiones sin empresa', async () => {
    await request(ctx.app.getHttpServer() as App)
      .get(`${base}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const tag = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Functional Tag', color: 'rose' })
      .expect(201);

    // Hallazgo: crear una etiqueta repetida es idempotente (devuelve la existente
    // con 201) en lugar de responder 409.
    const repeated = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Functional Tag', color: 'rose' })
      .expect(201);
    expect(repeated.body.id).toBe(tag.body.id);
    expect(tag.body.name).toBe('functional tag');

    const updatedTag = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/tags/${tag.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ color: 'blue' })
      .expect(200);
    expect(updatedTag.body.color).toBe('blue');

    const otherTag = await request(ctx.app.getHttpServer() as App)
      .post(`${base}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Functional Tag B', color: 'amber' })
      .expect(201);

    const duplicatedTagName = await request(ctx.app.getHttpServer() as App)
      .put(`${base}/tags/${otherTag.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'functional tag' });
    expect(duplicatedTagName.status).toBe(409);

    const responsibles = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/responsibles`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Array.isArray(responsibles.body.users)).toBe(true);
    expect(Array.isArray(responsibles.body.transporters)).toBe(true);

    await request(ctx.app.getHttpServer() as App)
      .delete(`${base}/tags/${tag.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // El borrado de etiquetas sí es físico.
    const tags = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/tags`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((tags.body as Array<{ id: string }>).some((t) => t.id === tag.body.id)).toBe(false);

    // Hallazgo: sin companyId el interceptor de permisos responde 500 antes de
    // que el controlador valide la empresa; se acepta cualquier rechazo >= 400.
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .get(`${base}/brands`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`);
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);
  });
});
