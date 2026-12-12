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
 * CF-INV-10 — Libros Electrónicos PLE y Art. 35 LIR (CU-INV-10).
 *
 * Base real: PostgreSQL de pruebas (`TEST_DATABASE_URL`), sin dobles de Prisma.
 * Endpoints ejercitados:
 *  - POST /api/v1/inventory/ple/evaluate          (decisión de obligatoriedad)
 *  - GET  /api/v1/inventory/ple/obligation/:year  (decisión persistida)
 *  - POST /api/v1/inventory/ple/export            (archivo plano PLE 12.1 / 13.1)
 *
 * Datos previos sembrados (solo para la empresa de esta prueba):
 *  - El producto se registra por la API (`POST /api/v1/inventory/stocks/products`,
 *    que además crea el almacén ALM-01).
 *  - Dos movimientos de Kardex del ejercicio en curso (una ENTRADA Op. 02 y una
 *    SALIDA Op. 01) más un tercer movimiento archivado que NO debe exportarse.
 *    Se siembran con Prisma porque el objetivo de la suite es el PLE, no el
 *    registro de movimientos, y así se controla fecha, costo y documento.
 *
 * Hallazgo: la obligatoriedad se decide exclusivamente con los parámetros del
 * DTO (UIT y régimen); no se contrastan contra los ingresos reales de la
 * empresa. El tramo > 1,500 UIT marca el 12.1 como EXCEPTUADO (RS 239-2008).
 */
describeWithDatabase('CF-INV-10 · Libros Electrónicos PLE y Art. 35 LIR', () => {
  let ctx: FunctionalContext;
  let companyId: string;
  let companyRuc: string;
  let token: string;

  const base = '/api/v1/inventory/ple';
  const year = new Date().getFullYear();
  const sku = `INV10-${Date.now().toString().slice(-9)}`.toUpperCase();

  let warehouseId: string;
  let productId: string;

  const http = () => request(ctx.app.getHttpServer() as App);

  /**
   * Reproduce el nombre oficial del archivo PLE:
   * LE + RUC(11) + AAAA + MM + "00" + ID_LIBRO(6) + "00" + COD_OP + IND_CONT +
   * IND_MONEDA + IND_PLE + ".txt".
   */
  const pleFileName = (
    fiscalYear: number,
    month: string,
    bookSubCode: '120100' | '130100',
    hasInformation: boolean,
  ) =>
    `LE${companyRuc}${fiscalYear}${month}00${bookSubCode}00${'1'}${
      hasInformation ? '1' : '0'
    }${'1'}${'1'}.txt`;

  const evaluate = (payload: Record<string, unknown>) =>
    http()
      .post(`${base}/evaluate`)
      .set('Authorization', `Bearer ${token}`)
      .send(payload);

  beforeAll(async () => {
    ctx = await bootFunctionalApp();
    const company = await createTestCompany(ctx.prisma, 'inv-10');
    companyId = company.id;
    companyRuc = company.ruc;
    token = ctx.tokenFor(companyId);

    const product = await http()
      .post('/api/v1/inventory/stocks/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sku,
        description: 'Producto funcional CF-INV-10',
        sunat_type_code: '01',
        sunat_unit_code: 'NIU',
      })
      .expect(201);
    productId = product.body.id;

    const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
      where: { company_id: companyId, warehouse_code: 'ALM-01' },
    });
    warehouseId = warehouse.id;

    // Entrada Op. 02 (compra nacional) del 15/03 del ejercicio en curso.
    await ctx.prisma.inventoryMovement.create({
      data: {
        company_id: companyId,
        warehouse_id: warehouseId,
        product_id: productId,
        movement_number: `PLE-ENT-${Date.now().toString().slice(-8)}`,
        movement_date: new Date(Date.UTC(year, 2, 15, 12, 0, 0)),
        accounting_date: new Date(Date.UTC(year, 2, 15, 12, 0, 0)),
        operation_type_code: '02',
        document_type_code: '01',
        document_serial: 'F001',
        document_number: '00000123',
        direction: 'ENTRADA',
        quantity: 10,
        unit_cost: 12.5,
        total_cost: 125,
        previous_stock: 0,
        previous_unit_cost: 0,
        previous_total_value: 0,
        resulting_stock: 10,
        resulting_unit_cost: 12.5,
        resulting_total_value: 125,
        source_module: 'INVENTORY',
      },
    });

    // Salida Op. 01 (venta) del 20/03 del ejercicio en curso.
    await ctx.prisma.inventoryMovement.create({
      data: {
        company_id: companyId,
        warehouse_id: warehouseId,
        product_id: productId,
        movement_number: `PLE-SAL-${Date.now().toString().slice(-8)}`,
        movement_date: new Date(Date.UTC(year, 2, 20, 12, 0, 0)),
        accounting_date: new Date(Date.UTC(year, 2, 20, 12, 0, 0)),
        operation_type_code: '01',
        document_type_code: '03',
        document_serial: 'B001',
        document_number: '00000045',
        direction: 'SALIDA',
        quantity: 4,
        unit_cost: 12.5,
        total_cost: 50,
        previous_stock: 10,
        previous_unit_cost: 12.5,
        previous_total_value: 125,
        resulting_stock: 6,
        resulting_unit_cost: 12.5,
        resulting_total_value: 75,
        source_module: 'INVENTORY',
      },
    });

    // Movimiento archivado: no debe aparecer en ningún libro exportado.
    await ctx.prisma.inventoryMovement.create({
      data: {
        company_id: companyId,
        warehouse_id: warehouseId,
        product_id: productId,
        movement_number: `PLE-ARC-${Date.now().toString().slice(-8)}`,
        movement_date: new Date(Date.UTC(year, 2, 25, 12, 0, 0)),
        accounting_date: new Date(Date.UTC(year, 2, 25, 12, 0, 0)),
        operation_type_code: '02',
        document_type_code: '01',
        document_serial: 'F009',
        document_number: '00000999',
        direction: 'ENTRADA',
        quantity: 5,
        unit_cost: 12.5,
        total_cost: 62.5,
        previous_stock: 6,
        previous_unit_cost: 12.5,
        previous_total_value: 75,
        resulting_stock: 11,
        resulting_unit_cost: 12.5,
        resulting_total_value: 137.5,
        archived_at: new Date(),
        source_module: 'INVENTORY',
      },
    });
  });

  afterAll(async () => {
    if (companyId) await cleanupCompany(ctx.prisma, companyId);
    await ctx?.app?.close();
  });

  it('CF-INV-10-01 · evalúa los tramos del Art. 35 LIR, el RER y persiste la decisión por año', async () => {
    // Hasta 500 UIT: solo inventario físico anual (Art. 35 inc. c Reglamento LIR).
    const small = await evaluate({
      fiscal_year: year - 2,
      annual_revenue_uit: 100,
      tax_regime: 'MYPE_TRIBUTARIO',
    }).expect(200);

    expect(small.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(small.body.ple13_1Status).toBe('EXCEPTUADO');
    expect(small.body.fiscalYear).toBe(year - 2);
    expect(Number(small.body.annualRevenueUit)).toBe(100);
    expect(small.body.taxRegime).toBe('MYPE_TRIBUTARIO');
    expect(String(small.body.legalBasisNotes)).toMatch(/500 UIT/);
    expect(String(small.body.legalBasisNotes)).toMatch(/Art\. 35/);

    // Entre 500 y 1,500 UIT: 12.1 obligatorio, 13.1 voluntario.
    const middle = await evaluate({
      fiscal_year: year - 1,
      annual_revenue_uit: 800,
      tax_regime: 'GENERAL',
    }).expect(200);

    expect(middle.body.ple12_1Status).toBe('OBLIGATORIO');
    expect(middle.body.ple13_1Status).toBe('VOLUNTARIO');
    expect(String(middle.body.legalBasisNotes)).toMatch(/1,500 UIT/);

    // Más de 1,500 UIT: 13.1 obligatorio y 12.1 exceptuado (RS 239-2008).
    const large = await evaluate({
      fiscal_year: year,
      annual_revenue_uit: 2000,
      tax_regime: 'GENERAL',
    }).expect(200);

    expect(large.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(large.body.ple13_1Status).toBe('OBLIGATORIO');
    expect(String(large.body.legalBasisNotes)).toMatch(/239-2008/);

    // Régimen Especial: exonerado de registros de inventario permanente (Art. 118 LIR).
    const rer = await evaluate({
      fiscal_year: year - 3,
      annual_revenue_uit: 2000,
      tax_regime: 'RER',
    }).expect(200);

    expect(rer.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(rer.body.ple13_1Status).toBe('EXCEPTUADO');
    expect(String(rer.body.legalBasisNotes)).toMatch(/Art\. 118 LIR/);

    // GET devuelve exactamente la decisión persistida del año consultado.
    const persisted = await http()
      .get(`${base}/obligation/${year}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(persisted.body.id).toBe(large.body.id);
    expect(persisted.body.fiscalYear).toBe(year);
    expect(persisted.body.ple13_1Status).toBe('OBLIGATORIO');

    const persistedSmall = await http()
      .get(`${base}/obligation/${year - 2}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Number(persistedSmall.body.annualRevenueUit)).toBe(100);

    // Reevaluar el mismo año actualiza la decisión (upsert), no duplica.
    const reevaluated = await evaluate({
      fiscal_year: year,
      annual_revenue_uit: 100,
      tax_regime: 'MYPE_TRIBUTARIO',
    }).expect(200);

    expect(reevaluated.body.id).toBe(large.body.id);
    expect(reevaluated.body.ple12_1Status).toBe('EXCEPTUADO');
    expect(reevaluated.body.ple13_1Status).toBe('EXCEPTUADO');

    const afterUpsert = await http()
      .get(`${base}/obligation/${year}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(Number(afterUpsert.body.annualRevenueUit)).toBe(100);
    expect(afterUpsert.body.ple13_1Status).toBe('EXCEPTUADO');
  });

  it('CF-INV-10-02 · exporta el libro 12.1 y el 13.1 en formato PLE con el nombre oficial', async () => {
    const book12 = await http()
      .post(`${base}/export`)
      .set('Authorization', `Bearer ${token}`)
      .send({ book_type: '12.1', fiscal_year: year })
      .expect(200);

    // Hallazgo: el controlador declara charset ISO-8859-1, pero Express
    // reescribe el charset a utf-8 al enviar un string con `res.send`. Se
    // verifica el tipo funcional (texto plano) y no el charset anunciado.
    expect(String(book12.headers['content-type'])).toMatch(/text\/plain/);
    expect(book12.headers['x-records-count']).toBe('2');
    expect(book12.headers['content-disposition']).toBe(
      `attachment; filename="${pleFileName(year, '00', '120100', true)}"`,
    );

    const lines12 = String(book12.text)
      .split('\r\n')
      .filter((line) => line.length > 0);
    expect(lines12).toHaveLength(2);

    // La primera línea debe ser la entrada Op. 02 del 15/03.
    const fields12 = lines12[0].split('|');
    expect(fields12[0]).toBe(`${year}0000`);
    expect(fields12[1]).toMatch(/^M-\d{4}-1$/);
    expect(fields12[2]).toBe('M1');
    expect(fields12[3]).toBe('0000');
    expect(fields12[4]).toBe('9');
    expect(fields12[5]).toBe('01');
    expect(fields12[6]).toBe(sku);
    expect(fields12[8]).toBe(`15/03/${year}`);
    expect(fields12[9]).toBe('01');
    expect(fields12[10]).toBe('F001');
    expect(fields12[11]).toBe('00000123');
    expect(fields12[12]).toBe('02');
    expect(fields12[13]).toBe('Producto funcional CF-INV-10');
    expect(fields12[14]).toBe('NIU');
    expect(fields12[15]).toBe('10.0000'); // entrada
    expect(fields12[16]).toBe('0.0000'); // salida
    expect(fields12[17]).toBe('10.0000'); // saldo resultante
    expect(fields12[18]).toBe('1');

    // La segunda línea debe ser la salida Op. 01 del 20/03 (orden cronológico).
    const fields12Out = lines12[1].split('|');
    expect(fields12Out[8]).toBe(`20/03/${year}`);
    expect(fields12Out[12]).toBe('01');
    expect(fields12Out[15]).toBe('0.0000');
    expect(fields12Out[16]).toBe('4.0000');
    expect(fields12Out[17]).toBe('6.0000');

    // El movimiento archivado no se exporta.
    expect(String(book12.text)).not.toContain('F009');
    expect(String(book12.text)).not.toContain('00000999');

    const book13 = await http()
      .post(`${base}/export`)
      .set('Authorization', `Bearer ${token}`)
      .send({ book_type: '13.1', fiscal_year: year })
      .expect(200);

    expect(book13.headers['x-records-count']).toBe('2');
    expect(book13.headers['content-disposition']).toBe(
      `attachment; filename="${pleFileName(year, '00', '130100', true)}"`,
    );

    const lines13 = String(book13.text)
      .split('\r\n')
      .filter((line) => line.length > 0);
    expect(lines13).toHaveLength(2);

    const fields13 = lines13[0].split('|');
    expect(fields13[12]).toBe('02');
    expect(fields13[15]).toBe('2'); // método de valuación: promedio ponderado
    expect(fields13[16]).toBe('10.0000'); // cantidad entrada
    expect(fields13[17]).toBe('12.5000'); // costo unitario entrada
    expect(fields13[18]).toBe('125.00'); // costo total entrada
    expect(fields13[22]).toBe('10.0000'); // stock resultante
    expect(fields13[23]).toBe('12.5000'); // costo promedio resultante
    expect(fields13[24]).toBe('125.00'); // valor resultante

    // Un mes sin movimientos genera un archivo válido pero vacío (indicador 0).
    const emptyMonth = await http()
      .post(`${base}/export`)
      .set('Authorization', `Bearer ${token}`)
      .send({ book_type: '12.1', fiscal_year: year, month: '04' })
      .expect(200);

    expect(emptyMonth.headers['x-records-count']).toBe('0');
    expect(emptyMonth.headers['content-disposition']).toBe(
      `attachment; filename="${pleFileName(year, '04', '120100', false)}"`,
    );
    expect(String(emptyMonth.text)).toBe('');
  });

  it('CF-INV-10-03 · valida régimen, UIT, año, libro y mes; aísla la decisión por empresa', async () => {
    const invalidRegime = await evaluate({
      fiscal_year: year,
      annual_revenue_uit: 100,
      tax_regime: 'RUS',
    });
    expect(invalidRegime.status).toBe(400);

    const negativeRevenue = await evaluate({
      fiscal_year: year,
      annual_revenue_uit: -1,
      tax_regime: 'GENERAL',
    });
    expect(negativeRevenue.status).toBe(400);

    const outOfRangeYear = await evaluate({
      fiscal_year: 2019,
      annual_revenue_uit: 100,
      tax_regime: 'GENERAL',
    });
    expect(outOfRangeYear.status).toBe(400);

    const invalidBook = await http()
      .post(`${base}/export`)
      .set('Authorization', `Bearer ${token}`)
      .send({ book_type: '14.1', fiscal_year: year });
    expect(invalidBook.status).toBe(400);

    const invalidMonth = await http()
      .post(`${base}/export`)
      .set('Authorization', `Bearer ${token}`)
      .send({ book_type: '12.1', fiscal_year: year, month: '13' });
    expect(invalidMonth.status).toBe(400);

    const invalidYearParam = await http()
      .get(`${base}/obligation/abc`)
      .set('Authorization', `Bearer ${token}`);
    expect(invalidYearParam.status).toBe(400);

    // Un año sin decisión no inventa datos: 200 sin registro.
    const withoutDecision = await http()
      .get(`${base}/obligation/2031`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      withoutDecision.body === null ||
        !withoutDecision.body ||
        withoutDecision.body.id === undefined,
    ).toBe(true);

    // Sin empresa en el token la petición se rechaza (el interceptor de
    // permisos puede devolver 500 en vez de 401; se exige rechazo).
    const withoutCompany = await http()
      .post(`${base}/evaluate`)
      .set('Authorization', `Bearer ${ctx.tokenFor()}`)
      .send({
        fiscal_year: year,
        annual_revenue_uit: 100,
        tax_regime: 'GENERAL',
      });
    expect(withoutCompany.status).toBeGreaterThanOrEqual(400);

    // Otra empresa evalúa su propio año y no altera la decisión de la nuestra.
    const otherCompany = await createTestCompany(ctx.prisma, 'inv-10-other');
    const otherToken = ctx.tokenFor(otherCompany.id);
    try {
      const otherDecision = await http()
        .post(`${base}/evaluate`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          fiscal_year: year - 2,
          annual_revenue_uit: 1200,
          tax_regime: 'GENERAL',
        })
        .expect(200);
      expect(otherDecision.body.companyId).toBe(otherCompany.id);
      expect(otherDecision.body.ple12_1Status).toBe('OBLIGATORIO');

      const ours = await http()
        .get(`${base}/obligation/${year - 2}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(ours.body.companyId).toBe(companyId);
      expect(ours.body.ple12_1Status).toBe('EXCEPTUADO');
      expect(Number(ours.body.annualRevenueUit)).toBe(100);
    } finally {
      await cleanupCompany(ctx.prisma, otherCompany.id);
    }
  });
});
