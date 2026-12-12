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
 * CF-INV-08 — Configurar Método de Costeo (CU-INV-08).
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 *
 * El producto y su stock valorizado se generan por la API: `POST
 * /api/v1/inventory/stocks/products` y `POST /api/v1/inventory/opening`
 * (4 unidades a S/ 12.50 = S/ 50.00). Así la configuración devuelve métricas
 * reales de inventario (`productsCount`, `movementsCount`,
 * `totalInventoryValuePen`) y no ceros artificiales.
 */
describeWithDatabase('CF-INV-08 · Configurar Método de Costeo', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let companyRuc: string;
  let token: string;

  const kardexBase = '/api/v1/inventory/kardex';
  const stocksBase = '/api/v1/inventory/stocks';
  const openingBase = '/api/v1/inventory/opening';

  const sku = `INV08-${Date.now().toString().slice(-8)}`.toUpperCase();

  const currentMethodInDatabase = async () => {
    const company = await ctx.prisma.company.findUnique({
      where: { id: companyId },
      select: { inventory_cost_method: true },
    });
    return company?.inventory_cost_method;
  };

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'cf-inv-08');
    companyId = company.id;
    companyRuc = company.ruc;
    token = ctx.tokenFor(companyId);

    await request(ctx.app.getHttpServer() as App)
      .post(`${stocksBase}/products`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-08',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);

    const opening = await request(ctx.app.getHttpServer() as App)
      .post(openingBase)
      .set('Authorization', `Bearer ${token}`)
      .send({
        openingDate: '2026-02-10',
        warehouseCode: 'ALM-01',
        period: '2026-02',
        openingReason: 'APORTE_CAPITAL',
        documentTypeCode: '00',
        documentSerial: 'SI',
        documentNumber: 'INV08-APERTURA',
        items: [{ sku, quantity: 4, unitCost: 12.5 }],
      })
      .expect(201);
    expect(opening.body.batchTotalValue).toBe(50);
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-08-01 · devuelve la configuración actual con las métricas reales del inventario', async () => {
    const config = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(config.body.currentMethod).toBe('PROMEDIO');
    expect(config.body.companyRuc).toBe(companyRuc);
    expect(config.body.companyName).toContain('cf-inv-08');
    expect(config.body.productsCount).toBe(1);
    expect(config.body.warehousesCount).toBe(1);
    expect(config.body.movementsCount).toBe(1);
    expect(config.body.totalInventoryValuePen).toBe(50);
    expect(config.body.lastRecalculatedAt).toEqual(expect.any(String));

    expect(await currentMethodInDatabase()).toBe('PROMEDIO');

    // Sin token la configuración no es accesible.
    await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .expect(401);
  });

  it('CF-INV-08-02 · cambia el método a FIFO y lo vuelve a PROMEDIO persistiendo en la empresa', async () => {
    const toFifo = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'FIFO' })
      .expect(200);

    expect(toFifo.body.success).toBe(true);
    expect(toFifo.body.method).toBe('FIFO');
    expect(toFifo.body.message).toMatch(/PEPS/i);
    // Persistencia real: se consulta la tabla, no una respuesta en memoria.
    expect(await currentMethodInDatabase()).toBe('FIFO');

    const fifoConfig = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(fifoConfig.body.currentMethod).toBe('FIFO');

    const toAverage = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'PROMEDIO' })
      .expect(200);

    expect(toAverage.body.success).toBe(true);
    expect(toAverage.body.method).toBe('PROMEDIO');
    expect(toAverage.body.message).toMatch(/Promedio/i);
    expect(await currentMethodInDatabase()).toBe('PROMEDIO');

    const promedioConfig = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(promedioConfig.body.currentMethod).toBe('PROMEDIO');
  });

  it('CF-INV-08-03 · rechaza métodos inválidos y no altera la configuración vigente', async () => {
    // Método fuera de la lista permitida.
    const invalid = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'UEPS' });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(invalid.body)).toMatch(/PROMEDIO o FIFO/);

    // El catálogo es sensible a mayúsculas: 'fifo' no es un método válido.
    const lowercase = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'fifo' });
    expect(lowercase.status).toBe(400);

    // El método es obligatorio en el DTO.
    const emptyBody = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(emptyBody.status).toBe(400);

    // Sin token no se puede cambiar el método.
    await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .send({ method: 'FIFO' })
      .expect(401);

    // Token sin empresa: la petición es rechazada (el interceptor de permisos
    // puede devolver 500 en lugar de 401; ver hallazgo de CF-INV-04).
    const withoutCompany = await request(ctx.app.getHttpServer() as App)
      .post(`${kardexBase}/config/method`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send({ method: 'FIFO' });
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);

    // Ningún intento inválido modificó el método persistido.
    expect(await currentMethodInDatabase()).toBe('PROMEDIO');
    const config = await request(ctx.app.getHttpServer() as App)
      .get(`${kardexBase}/config`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(config.body.currentMethod).toBe('PROMEDIO');
  });
});
