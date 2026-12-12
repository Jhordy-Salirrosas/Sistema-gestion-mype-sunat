import request from 'supertest';
import type { App } from 'supertest/types';
import {
  bootFunctionalApp,
  cleanupCompany,
  createTestCompany,
  describeWithDatabase,
  type IntegrationContext,
} from '../support/integrationApp';

/**
 * Ver CI-INV-01: la configuración principal de Jest fuerza una URL simulada y
 * la suite re-apunta Prisma a la base real de pruebas antes de arrancar Nest.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (testDatabaseUrl) {
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDatabaseUrl;
}

/**
 * CI-INV-07 — PLE (Art. 35 LIR) con datos reales.
 *
 * Costura verificada: movimientos persistidos por los casos de uso reales
 * (apertura Op. 16, compra Op. 02 y venta Op. 01) → repositorio Prisma
 * (`findAllByCompany`, que excluye archivados y filtra por fecha) → adaptadores
 * PLE 12.1 / 13.1 → respuesta HTTP con el archivo plano. Se comprueba además
 * que un mes sin movimientos devuelve un archivo válido y vacío, sin inventar
 * líneas, y que un movimiento archivado nunca se exporta.
 */
describeWithDatabase(
  'CI-INV-07 · PLE con datos reales (Art. 35 LIR, 12.1 / 13.1)',
  () => {
    let ctx: IntegrationContext;
    let companyId: string;
    let companyRuc: string;
    let token: string;
    let warehouseId: string;
    let productId: string;

    const pleBase = '/api/v1/inventory/ple';
    const openingBase = '/api/v1/inventory/opening';
    const movementsBase = '/api/v1/inventory/movements';
    const year = new Date().getFullYear();
    const sku = `CIINV07-${Date.now().toString().slice(-9)}`.toUpperCase();
    const description = 'Producto integración CI-INV-07';

    const server = () => ctx.app.getHttpServer() as App;
    const http = () => request(server());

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
        .post(`${pleBase}/evaluate`)
        .set('Authorization', `Bearer ${token}`)
        .send(payload);

    const exportBook = (payload: Record<string, unknown>) =>
      http()
        .post(`${pleBase}/export`)
        .set('Authorization', `Bearer ${token}`)
        .send(payload);

    const linesOf = (text: string) =>
      String(text)
        .split('\r\n')
        .filter((line) => line.length > 0);

    beforeAll(async () => {
      ctx = await bootFunctionalApp();
      const company = await createTestCompany(ctx.prisma, 'ci-inv-07');
      companyId = company.id;
      companyRuc = company.ruc;
      token = ctx.tokenFor(companyId);

      const product = await http()
        .post('/api/v1/inventory/stocks/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          description,
          sunat_type_code: '01',
          sunat_unit_code: 'NIU',
        })
        .expect(201);
      productId = product.body.id;

      const warehouse = await ctx.prisma.inventoryWarehouse.findFirstOrThrow({
        where: { company_id: companyId, warehouse_code: 'ALM-01' },
      });
      warehouseId = warehouse.id;

      // Movimiento Op. 16 real: apertura de 10 u a S/ 12.50.
      // Se envían fechas a mediodía UTC para que el día civil sea el mismo en
      // cualquier zona horaria del servidor: el adaptador PLE formatea con
      // getDate()/getMonth() locales y una fecha a medianoche UTC se mostraría
      // como el día anterior en zonas negativas como America/Lima.
      await http()
        .post(openingBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          openingDate: `${year}-03-15T12:00:00.000Z`,
          warehouseCode: 'ALM-01',
          period: `${year}-03`,
          openingReason: 'APORTE_CAPITAL',
          documentTypeCode: '00',
          documentSerial: 'SI',
          documentNumber: `APERTURA-CI07-${year}`,
          generateAccountingEntry: false,
          items: [{ sku, quantity: 10, unitCost: 12.5 }],
        })
        .expect(201);

      // Movimiento Op. 02 real: compra de 10 u a S/ 15.00 (CPP resultante 13.75).
      const entry = await http()
        .post(movementsBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          direction: 'ENTRADA',
          operation_type_code: '02',
          quantity: 10,
          unit_cost: 15,
          movement_date: `${year}-03-20T12:00:00.000Z`,
          document_type_code: '01',
          document_serial: 'F001',
          document_number: '00000123',
          source_reference_id: `CI-INV-07-ENT-${sku}`,
          notes: 'Compra valorizada CI-INV-07',
        })
        .expect(201);
      expect(Number(entry.body.resultingStock)).toBe(20);
      expect(Number(entry.body.resultingAverageCost)).toBe(13.75);

      // Movimiento Op. 01 real: venta de 4 u al CPP.
      const exit = await http()
        .post(movementsBase)
        .set('Authorization', `Bearer ${token}`)
        .send({
          sku,
          direction: 'SALIDA',
          operation_type_code: '01',
          quantity: 4,
          movement_date: `${year}-03-25T12:00:00.000Z`,
          document_type_code: '03',
          document_serial: 'B001',
          document_number: '00000045',
          source_reference_id: `CI-INV-07-SAL-${sku}`,
          notes: 'Venta valorizada CI-INV-07',
        })
        .expect(201);
      expect(Number(exit.body.resultingStock)).toBe(16);
      expect(Number(exit.body.resultingTotalValue)).toBe(220);

      // Movimiento archivado (dato de borde persistido): el repositorio PLE
      // debe excluirlo aunque caiga dentro del período.
      await ctx.prisma.inventoryMovement.create({
        data: {
          company_id: companyId,
          warehouse_id: warehouseId,
          product_id: productId,
          movement_number: `CI07-ARC-${Date.now().toString().slice(-8)}`,
          movement_date: new Date(Date.UTC(year, 2, 28, 12, 0, 0)),
          accounting_date: new Date(Date.UTC(year, 2, 28, 12, 0, 0)),
          operation_type_code: '02',
          document_type_code: '01',
          document_serial: 'F009',
          document_number: '00000999',
          direction: 'ENTRADA',
          quantity: 5,
          unit_cost: 13.75,
          total_cost: 68.75,
          previous_stock: 16,
          previous_unit_cost: 13.75,
          previous_total_value: 220,
          resulting_stock: 21,
          resulting_unit_cost: 13.75,
          resulting_total_value: 288.75,
          archived_at: new Date(),
          source_module: 'INVENTORY',
        },
      });
    }, 90_000);

    afterAll(async () => {
      if (companyId) await cleanupCompany(ctx.prisma, companyId);
      await ctx?.app?.close();
    });

    it('CI-INV-07-01 · evalúa los tramos del Art. 35 LIR y persiste una única decisión por año (upsert)', async () => {
      const small = await evaluate({
        fiscal_year: year - 2,
        annual_revenue_uit: 100,
        tax_regime: 'MYPE_TRIBUTARIO',
      }).expect(200);
      expect(small.body.ple12_1Status).toBe('EXCEPTUADO');
      expect(small.body.ple13_1Status).toBe('EXCEPTUADO');
      expect(String(small.body.legalBasisNotes)).toMatch(/500 UIT/);
      expect(String(small.body.legalBasisNotes)).toMatch(/Art\. 35/);

      const middle = await evaluate({
        fiscal_year: year - 1,
        annual_revenue_uit: 800,
        tax_regime: 'GENERAL',
      }).expect(200);
      expect(middle.body.ple12_1Status).toBe('OBLIGATORIO');
      expect(middle.body.ple13_1Status).toBe('VOLUNTARIO');
      expect(String(middle.body.legalBasisNotes)).toMatch(/1,500 UIT/);

      const large = await evaluate({
        fiscal_year: year,
        annual_revenue_uit: 2000,
        tax_regime: 'GENERAL',
      }).expect(200);
      expect(large.body.ple12_1Status).toBe('EXCEPTUADO');
      expect(large.body.ple13_1Status).toBe('OBLIGATORIO');
      expect(String(large.body.legalBasisNotes)).toMatch(/239-2008/);

      const rer = await evaluate({
        fiscal_year: year - 3,
        annual_revenue_uit: 2000,
        tax_regime: 'RER',
      }).expect(200);
      expect(rer.body.ple12_1Status).toBe('EXCEPTUADO');
      expect(rer.body.ple13_1Status).toBe('EXCEPTUADO');
      expect(String(rer.body.legalBasisNotes)).toMatch(/Art\. 118 LIR/);

      // La decisión persistida se recupera por año y es la del último evaluate.
      const persisted = await http()
        .get(`${pleBase}/obligation/${year}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(persisted.body.id).toBe(large.body.id);
      expect(persisted.body.ple13_1Status).toBe('OBLIGATORIO');

      // Reevaluar el mismo año actualiza (upsert), no duplica.
      const reevaluated = await evaluate({
        fiscal_year: year,
        annual_revenue_uit: 100,
        tax_regime: 'MYPE_TRIBUTARIO',
      }).expect(200);
      expect(reevaluated.body.id).toBe(large.body.id);
      expect(reevaluated.body.ple12_1Status).toBe('EXCEPTUADO');
      expect(reevaluated.body.ple13_1Status).toBe('EXCEPTUADO');

      expect(
        await ctx.prisma.inventoryBookObligationDecision.count({
          where: { company_id: companyId, fiscal_year: year },
        }),
      ).toBe(1);
      expect(
        await ctx.prisma.inventoryBookObligationDecision.count({
          where: { company_id: companyId },
        }),
      ).toBe(4);
    });

    it('CI-INV-07-02 · exporta 12.1 y 13.1 desde los movimientos persistidos, en orden cronológico y sin el archivado', async () => {
      const book12 = await exportBook({
        book_type: '12.1',
        fiscal_year: year,
      }).expect(200);

      expect(String(book12.headers['content-type'])).toMatch(/text\/plain/);
      expect(book12.headers['x-records-count']).toBe('3');
      expect(book12.headers['content-disposition']).toBe(
        `attachment; filename="${pleFileName(year, '00', '120100', true)}"`,
      );

      const lines12 = linesOf(book12.text);
      expect(lines12).toHaveLength(3);

      // Línea 1: saldo inicial Op. 16 del 15/03.
      const open12 = lines12[0].split('|');
      expect(open12[0]).toBe(`${year}0000`);
      expect(open12[1]).toBe(`M-${year}-1`);
      expect(open12[2]).toBe('M1');
      expect(open12[3]).toBe('0000');
      expect(open12[4]).toBe('9');
      expect(open12[5]).toBe('01');
      expect(open12[6]).toBe(sku);
      expect(open12[8]).toBe(`15/03/${year}`);
      expect(open12[9]).toBe('00');
      expect(open12[10]).toBe('SI');
      expect(open12[11]).toBe(`APERTURA-CI07-${year}`);
      expect(open12[12]).toBe('16');
      expect(open12[13]).toBe(description);
      expect(open12[14]).toBe('NIU');
      expect(open12[15]).toBe('10.0000');
      expect(open12[16]).toBe('0.0000');
      expect(open12[17]).toBe('10.0000');
      expect(open12[18]).toBe('1');

      // Línea 2: compra Op. 02 del 20/03, stock resultante 20.
      const entry12 = lines12[1].split('|');
      expect(entry12[8]).toBe(`20/03/${year}`);
      expect(entry12[9]).toBe('01');
      expect(entry12[10]).toBe('F001');
      expect(entry12[11]).toBe('00000123');
      expect(entry12[12]).toBe('02');
      expect(entry12[15]).toBe('10.0000');
      expect(entry12[16]).toBe('0.0000');
      expect(entry12[17]).toBe('20.0000');

      // Línea 3: salida Op. 01 del 25/03, stock resultante 16.
      const exit12 = lines12[2].split('|');
      expect(exit12[8]).toBe(`25/03/${year}`);
      expect(exit12[9]).toBe('03');
      expect(exit12[10]).toBe('B001');
      expect(exit12[11]).toBe('00000045');
      expect(exit12[12]).toBe('01');
      expect(exit12[15]).toBe('0.0000');
      expect(exit12[16]).toBe('4.0000');
      expect(exit12[17]).toBe('16.0000');

      // El movimiento archivado no aparece en el libro.
      expect(String(book12.text)).not.toContain('F009');
      expect(String(book12.text)).not.toContain('00000999');
      expect(String(book12.text)).not.toContain('21.0000');

      const book13 = await exportBook({
        book_type: '13.1',
        fiscal_year: year,
      }).expect(200);

      expect(book13.headers['x-records-count']).toBe('3');
      expect(book13.headers['content-disposition']).toBe(
        `attachment; filename="${pleFileName(year, '00', '130100', true)}"`,
      );

      const lines13 = linesOf(book13.text);
      expect(lines13).toHaveLength(3);

      // Valuación por promedio ponderado móvil ('2') con los costos reales.
      const open13 = lines13[0].split('|');
      expect(open13[12]).toBe('16');
      expect(open13[15]).toBe('2');
      expect(open13[16]).toBe('10.0000');
      expect(open13[17]).toBe('12.5000');
      expect(open13[18]).toBe('125.00');
      expect(open13[22]).toBe('10.0000');
      expect(open13[23]).toBe('12.5000');
      expect(open13[24]).toBe('125.00');

      const entry13 = lines13[1].split('|');
      expect(entry13[12]).toBe('02');
      expect(entry13[16]).toBe('10.0000');
      expect(entry13[17]).toBe('15.0000');
      expect(entry13[18]).toBe('150.00');
      expect(entry13[22]).toBe('20.0000');
      expect(entry13[23]).toBe('13.7500');
      expect(entry13[24]).toBe('275.00');

      const exit13 = lines13[2].split('|');
      expect(exit13[12]).toBe('01');
      expect(exit13[19]).toBe('4.0000');
      expect(exit13[20]).toBe('13.7500');
      expect(exit13[21]).toBe('55.00');
      expect(exit13[22]).toBe('16.0000');
      expect(exit13[24]).toBe('220.00');
    });

    it('CI-INV-07-03 · un mes sin movimientos devuelve un archivo vacío (indicador 0) sin inventar registros', async () => {
      const emptyMonth = await exportBook({
        book_type: '12.1',
        fiscal_year: year,
        month: '04',
      }).expect(200);

      expect(emptyMonth.headers['x-records-count']).toBe('0');
      expect(emptyMonth.headers['content-disposition']).toBe(
        `attachment; filename="${pleFileName(year, '04', '120100', false)}"`,
      );
      expect(String(emptyMonth.text)).toBe('');

      // El mismo libro para un año sin movimientos también queda vacío.
      const emptyYear = await exportBook({
        book_type: '13.1',
        fiscal_year: year - 1,
      }).expect(200);
      expect(emptyYear.headers['x-records-count']).toBe('0');
      expect(emptyYear.headers['content-disposition']).toBe(
        `attachment; filename="${pleFileName(year - 1, '00', '130100', false)}"`,
      );
      expect(String(emptyYear.text)).toBe('');

      // Contraste: el mes 03 sí tiene los tres movimientos persistidos.
      const march = await exportBook({
        book_type: '12.1',
        fiscal_year: year,
        month: '03',
      }).expect(200);
      expect(march.headers['x-records-count']).toBe('3');
      expect(march.headers['content-disposition']).toBe(
        `attachment; filename="${pleFileName(year, '03', '120100', true)}"`,
      );
      expect(linesOf(march.text)).toHaveLength(3);
    });
  },
);
