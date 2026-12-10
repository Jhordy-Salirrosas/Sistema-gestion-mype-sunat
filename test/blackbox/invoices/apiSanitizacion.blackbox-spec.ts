import { BadRequestException, INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import request = require('supertest');
import type { App } from 'supertest/types';
import { AppModule } from '../../../src/appModule';
import { HttpExceptionFilter } from '../../../src/common/filters';
import { PrismaService } from '../../../src/database/prismaService';
import { NativeJwtAdapter } from '../../../src/modules/auth/infrastructure/security/nativeJwtAdapter';
import { InvoiceJobConsumer } from '../../../src/modules/invoices/invoiceJobConsumer';
import { SummaryJobConsumer } from '../../../src/modules/invoices/summaryJobConsumer';
import { SirePeriodsJobConsumer } from '../../../src/modules/sire/infrastructure/queue/sirePeriodsJobConsumer';
import { fakeFiscalAddress } from '../../fixtures/fakeFiscalAddress';

jest.setTimeout(60_000);

const LOCAL_CANDIDATES = [
  process.env.TEST_DATABASE_URL,
  'postgresql://postgres@127.0.0.1:5432/ta13_test',
  'postgresql://postgres:test@127.0.0.1:5435/ta13_test',
].filter((value): value is string => Boolean(value));

function assertLocalPostgresUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (!['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    throw new Error(`Solo se permite PostgreSQL local para pruebas blackbox (recibido: ${parsed.hostname})`);
  }
  return rawUrl;
}

async function resolveLocalTestDatabaseUrl(): Promise<string> {
  for (const candidate of LOCAL_CANDIDATES) {
    assertLocalPostgresUrl(candidate);
    const client = new Client({ connectionString: candidate });
    try {
      await client.connect();
      const res = await client.query<{ tabla: string | null }>(
        `SELECT to_regclass('public.companies')::text AS tabla`,
      );
      if (res.rows[0]?.tabla) {
        return candidate;
      }
    } catch {
      // Intenta el siguiente candidato local.
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  throw new Error(
    'No se encontró una base PostgreSQL local migrada (ta13_test). Defina TEST_DATABASE_URL hacia localhost/127.0.0.1.',
  );
}

function buildValidRuc(prefix: '10' | '20', seedNumber: number): string {
  const body = `${prefix}${String(seedNumber % 100000000).padStart(8, '0')}`;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = body
    .split('')
    .reduce((acc, digit, index) => acc + Number(digit) * weights[index], 0);
  let check = 11 - (sum % 11);
  if (check === 10) check = 0;
  if (check === 11) check = 1;
  return `${body}${check}`;
}

describe('M1 Facturación Electrónica — Pruebas Blackbox de Sanitización API', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let companyId: string;
  let userId: string;
  let issuerRuc: string;
  let accessToken: string;

  const oldDatabaseUrl = process.env.DATABASE_URL;
  const oldPgBossUrl = process.env.PG_BOSS_URL;

  const SKU_SERVICIO = 'BB-SERV-001';
  const SKU_KGM = 'BB-KGM-001';
  const CLIENTE_RUC_VALIDO = '20100070970';
  const FECHA_EMISION = '2026-12-09';

  beforeAll(async () => {
    const localDbUrl = await resolveLocalTestDatabaseUrl();
    process.env.DATABASE_URL = localDbUrl;
    process.env.PG_BOSS_URL = localDbUrl;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(InvoiceJobConsumer)
      .useValue({ onModuleInit: jest.fn() })
      .overrideProvider(SummaryJobConsumer)
      .useValue({ onModuleInit: jest.fn() })
      .overrideProvider(SirePeriodsJobConsumer)
      .useValue({ onModuleInit: jest.fn() })
      .compile();

    app = moduleFixture.createNestApplication({ logger: false });
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        validationError: { target: false, value: false },
        exceptionFactory: (errors) => {
          const formattedErrors = errors.map((error) => {
            const rule = Object.keys(error.constraints || {})[0];
            const message = error.constraints
              ? error.constraints[rule]
              : 'Dato inválido';
            return {
              field: error.property,
              rule,
              message,
            };
          });
          return new BadRequestException(formattedErrors);
        },
      }),
    );

    await app.init();

    prisma = moduleFixture.get(PrismaService);
    companyId = randomUUID();
    userId = randomUUID();
    issuerRuc = buildValidRuc('20', Date.now());
    const blackboxEmail = `blackbox-${companyId}@mype.pe`;

    await prisma.company.create({
      data: {
        id: companyId,
        ruc: issuerRuc,
        legal_name: 'EMPRESA PRUEBA BLACKBOX M1 S.A.C.',
        ...fakeFiscalAddress,
        sunat_issuer_username: 'MODDATOS',
        sunat_issuer_password_enc: 'prueba-blackbox-cifrado',
      },
    });

    await prisma.companyRole.create({
      data: {
        company_id: companyId,
        code: 'ADMIN',
        name: 'Administrador',
        is_system: true,
      },
    });

    await prisma.user.create({
      data: {
        id: userId,
        company_id: companyId,
        email: blackboxEmail,
        password_hash: 'hash-prueba-blackbox',
        full_name: 'Usuario Blackbox M1',
        role: 'ADMIN',
        is_active: true,
      },
    });

    await prisma.invoiceSeries.createMany({
      data: [
        { company_id: companyId, document_type: '01', series: 'F001', current_correlative: 0, is_active: true },
        { company_id: companyId, document_type: '03', series: 'B001', current_correlative: 0, is_active: true },
      ],
    });

    await prisma.inventoryWarehouse.create({
      data: {
        company_id: companyId,
        warehouse_code: 'ALM-01',
        description: 'Almacén principal blackbox',
        sunat_establishment_code: '0000',
        is_active: true,
      },
    });

    await prisma.inventoryProduct.createMany({
      data: [
        {
          company_id: companyId,
          sku: SKU_SERVICIO,
          description: 'Servicio de prueba blackbox',
          sunat_unit_code: 'NIU',
          tax_affectation: '10',
          sale_price: 118,
          is_inventory: false,
          is_active: true,
        },
        {
          company_id: companyId,
          sku: SKU_KGM,
          description: 'Producto por peso blackbox',
          sunat_unit_code: 'KGM',
          tax_affectation: '10',
          sale_price: 100,
          is_inventory: false,
          is_active: true,
        },
      ],
    });

    const tokenService = new NativeJwtAdapter({
      get: (key: string) =>
        key === 'JWT_SECRET' ? process.env.JWT_SECRET : undefined,
    } as unknown as ConfigService);

    accessToken = tokenService.signToken({
      sub: userId,
      email: blackboxEmail,
      companyId,
      role: 'ADMIN',
    });
  });

  beforeEach(async () => {
    await prisma.invoiceCreationRequest.deleteMany({ where: { company_id: companyId } });
    await prisma.invoiceItem.deleteMany({ where: { invoice: { company_id: companyId } } });
    await prisma.invoice.deleteMany({ where: { company_id: companyId } });
    await prisma.invoiceSeries.updateMany({
      where: { company_id: companyId },
      data: { current_correlative: 0 },
    });
    await prisma.partnerContact.deleteMany({ where: { partner: { company_id: companyId } } });
    await prisma.partnerAddress.deleteMany({ where: { partner: { company_id: companyId } } });
    await prisma.partnerBankAccount.deleteMany({ where: { partner: { company_id: companyId } } });
    await prisma.businessPartner.deleteMany({ where: { company_id: companyId } });
  });

  afterAll(async () => {
    if (prisma && companyId) {
      await prisma.invoiceCreationRequest.deleteMany({ where: { company_id: companyId } });
      await prisma.invoiceItem.deleteMany({ where: { invoice: { company_id: companyId } } });
      await prisma.invoice.deleteMany({ where: { company_id: companyId } });
      await prisma.invoiceSeries.deleteMany({ where: { company_id: companyId } });
      await prisma.inventoryProduct.deleteMany({ where: { company_id: companyId } });
      await prisma.inventoryWarehouse.deleteMany({ where: { company_id: companyId } });
      await prisma.partnerContact.deleteMany({ where: { partner: { company_id: companyId } } });
      await prisma.partnerAddress.deleteMany({ where: { partner: { company_id: companyId } } });
      await prisma.partnerBankAccount.deleteMany({ where: { partner: { company_id: companyId } } });
      await prisma.businessPartner.deleteMany({ where: { company_id: companyId } });
      await prisma.user.deleteMany({ where: { company_id: companyId } });
      await prisma.companyRole.deleteMany({ where: { company_id: companyId } });
      await prisma.company.delete({ where: { id: companyId } }).catch(() => undefined);
      await prisma.$disconnect().catch(() => undefined);
    }
    await app?.close();
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
    if (oldPgBossUrl === undefined) delete process.env.PG_BOSS_URL;
    else process.env.PG_BOSS_URL = oldPgBossUrl;
  });

  const buildEmitirPayload = (overrides: Record<string, unknown> = {}) => ({
    tipo_comprobante: '01',
    serie: 'F001',
    fecha_emision: FECHA_EMISION,
    forma_pago: 'Contado',
    customer_identity_type: '6',
    customer_identity_number: CLIENTE_RUC_VALIDO,
    customer_legal_name: 'EMPRESA CLIENTE PRUEBA S.A.C.',
    items: [
      {
        codigo: SKU_SERVICIO,
        descripcion: 'Servicio de consultoría M1',
        unidad: 'NIU',
        cantidad: 1,
        precioUnitario: 118,
        afectacion: '10',
      },
    ],
    ...overrides,
  });

  const buildFiscalPayload = (overrides: Record<string, unknown> = {}, lineOverrides: Record<string, unknown> = {}) => ({
    ruc_emisor: issuerRuc,
    serie: 'F001',
    correlativo: 1,
    tipo_comprobante: '01',
    monto_total: 118,
    fecha_emision: `${FECHA_EMISION}T10:00:00.000Z`,
    customer_identity_type: '6',
    customer_identity_number: CLIENTE_RUC_VALIDO,
    customer_legal_name: 'EMPRESA CLIENTE PRUEBA S.A.C.',
    payload_ubl: {
      rucEmisor: issuerRuc,
      tipoComprobante: '01',
      serie: 'F001',
      fechaEmision: FECHA_EMISION,
      formaPago: 'Contado',
      tipoMoneda: 'PEN',
      lineas: [
        {
          codigo: SKU_SERVICIO,
          descripcion: 'Servicio de consultoría M1',
          unidad: 'NIU',
          cantidad: 1,
          precioUnitario: 118,
          afectacion: '10',
          ...lineOverrides,
        },
      ],
    },
    ...overrides,
  });

  const buildPartnerPayload = (overrides: Record<string, unknown> = {}) => ({
    docType: '6',
    docNumber: CLIENTE_RUC_VALIDO,
    legalName: 'EMPRESA CLIENTE PRUEBA S.A.C.',
    countryCode: 'PE',
    roles: ['CLIENTE'],
    ...overrides,
  });

  describe('1. Nombre comercial con números', () => {
    it('rechaza nombre comercial con números en alta de cliente (/api/v1/master-data/partners) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(buildPartnerPayload({ tradeName: 'Comercial 12345' }));

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('tradeName');
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });
  });

  describe('2. Razón social inválida', () => {
    it('rechaza razón social vacía o solo espacios en emisión (/api/v1/invoices/emitir) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildEmitirPayload({ customer_legal_name: '   ' }));

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza razón social vacía o solo espacios en alta de cliente (/api/v1/master-data/partners) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(buildPartnerPayload({ legalName: '   ' }));

      expect(res.status).toBe(400);
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza razón social con caracteres inválidos ("@@@###$$$") en emisión (/api/v1/invoices/emitir) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildEmitirPayload({ customer_legal_name: '@@@###$$$' }));

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('customer_legal_name');
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza razón social con caracteres inválidos ("@@@###$$$") en alta de cliente (/api/v1/master-data/partners) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(buildPartnerPayload({ legalName: '@@@###$$$' }));

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('legalName');
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });
  });

  describe('3. Correo con punto inmediatamente antes de la @', () => {
    it('rechaza correo "usuario.@empresa.pe" en alta de cliente (/api/v1/master-data/partners) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(buildPartnerPayload({ email: 'usuario.@empresa.pe' }));

      expect(res.status).toBe(400);
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });
  });

  describe('4. DNI de 9 dígitos sin truncar', () => {
    it('rechaza DNI de 9 dígitos ("123456789") en emisión de boleta (/api/v1/invoices/emitir) sin truncar', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            tipo_comprobante: '03',
            serie: 'B001',
            customer_identity_type: '1',
            customer_identity_number: '123456789',
            customer_legal_name: 'JUAN PEREZ GOMEZ',
          }),
        );

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
      const serie = await prisma.invoiceSeries.findUniqueOrThrow({
        where: { company_id_document_type_series: { company_id: companyId, document_type: '03', series: 'B001' } },
      });
      expect(serie.current_correlative).toBe(0);
    });

    it('rechaza DNI de 9 dígitos ("123456789") en ruta fiscal (/api/v1/invoices) sin truncar', async () => {
      const payload = buildFiscalPayload({
        tipo_comprobante: '03',
        serie: 'B001',
        customer_identity_type: '1',
        customer_identity_number: '123456789',
        customer_legal_name: 'JUAN PEREZ GOMEZ',
      });
      (payload.payload_ubl as Record<string, unknown>).tipoComprobante = '03';
      (payload.payload_ubl as Record<string, unknown>).serie = 'B001';

      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(payload);

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza DNI de 9 dígitos ("123456789") en alta de cliente (/api/v1/master-data/partners) sin truncar', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(
          buildPartnerPayload({
            docType: '1',
            docNumber: '123456789',
            legalName: 'JUAN PEREZ GOMEZ',
          }),
        );

      expect(res.status).toBe(400);
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });
  });

  describe('5. Cantidad de emisión negativa, decimal y cero', () => {
    it('rechaza cantidad negativa (-2) en /api/v1/invoices/emitir con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            items: [
              {
                codigo: SKU_SERVICIO,
                descripcion: 'Servicio de consultoría M1',
                unidad: 'NIU',
                cantidad: -2,
                precioUnitario: 118,
                afectacion: '10',
              },
            ],
          }),
        );

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad negativa (-2) en ruta fiscal /api/v1/invoices con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildFiscalPayload({}, { cantidad: -2 }));

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad cero (0) en /api/v1/invoices/emitir con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            items: [
              {
                codigo: SKU_SERVICIO,
                descripcion: 'Servicio de consultoría M1',
                unidad: 'NIU',
                cantidad: 0,
                precioUnitario: 118,
                afectacion: '10',
              },
            ],
          }),
        );

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad cero (0) en ruta fiscal /api/v1/invoices con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildFiscalPayload({}, { cantidad: 0 }));

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad decimal (1.5) para unidad NIU en /api/v1/invoices/emitir con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            items: [
              {
                codigo: SKU_SERVICIO,
                descripcion: 'Servicio de consultoría M1',
                unidad: 'NIU',
                cantidad: 1.5,
                precioUnitario: 118,
                afectacion: '10',
              },
            ],
          }),
        );

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('cantidad');
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad decimal (1.5) cuando se omite unidad y el producto es NIU en /api/v1/invoices/emitir con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            items: [
              {
                codigo: SKU_SERVICIO,
                descripcion: 'Servicio de consultoría M1',
                cantidad: 1.5,
                precioUnitario: 118,
                afectacion: '10',
              },
            ],
          }),
        );

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('cantidad');
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza cantidad decimal (1.5) para unidad NIU en ruta fiscal /api/v1/invoices con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildFiscalPayload({ monto_total: 177 }, { cantidad: 1.5 }));

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('cantidad');
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('permite cantidad decimal (1.5) para unidad de peso KGM en /api/v1/invoices/emitir con HTTP 201', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            items: [
              {
                codigo: SKU_KGM,
                descripcion: 'Producto por peso blackbox',
                unidad: 'KGM',
                cantidad: 1.5,
                precioUnitario: 100,
                afectacion: '10',
              },
            ],
          }),
        );

      expect(res.status).toBe(201);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(1);
    });

    it('permite cantidad decimal (1.5) para unidad de peso KGM en ruta fiscal /api/v1/invoices con HTTP 202', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildFiscalPayload(
            { monto_total: 150 },
            {
              codigo: SKU_KGM,
              descripcion: 'Producto por peso blackbox',
              unidad: 'KGM',
              cantidad: 1.5,
              precioUnitario: 100,
              afectacion: '10',
            },
          ),
        );

      expect(res.status).toBe(202);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(1);
    });
  });

  describe('6. RUC con letras', () => {
    it('rechaza RUC emisor con letras ("2010007097A") en /api/v1/invoices con HTTP 400', async () => {
      const payload = buildFiscalPayload({ ruc_emisor: '2010007097A' });
      (payload.payload_ubl as Record<string, unknown>).rucEmisor = '2010007097A';

      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(payload);

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza RUC adquirente con letras ("2010007097A") en /api/v1/invoices/emitir con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/emitir')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(
          buildEmitirPayload({
            customer_identity_type: '6',
            customer_identity_number: '2010007097A',
          }),
        );

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza RUC con letras ("2010007097A") en alta de cliente (/api/v1/master-data/partners) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/master-data/partners')
        .set('Authorization', `Bearer ${accessToken}`)
        .send(buildPartnerPayload({ docType: '6', docNumber: '2010007097A' }));

      expect(res.status).toBe(400);
      expect(await prisma.businessPartner.count({ where: { company_id: companyId } })).toBe(0);
    });
  });

  describe('7. Correlativo negativo', () => {
    it('rechaza correlativo negativo (-1) en alta fiscal (/api/v1/invoices) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices')
        .set('Authorization', `Bearer ${accessToken}`)
        .set('Idempotency-Key', randomUUID())
        .send(buildFiscalPayload({ correlativo: -1 }));

      expect(res.status).toBe(400);
      expect(await prisma.invoice.count({ where: { company_id: companyId } })).toBe(0);
    });

    it('rechaza correlativo_inicial negativo (-1) en alta de serie (/api/v1/invoices/series) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/invoices/series')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          document_type: '01',
          series: 'F099',
          correlativo_inicial: -1,
        });

      expect(res.status).toBe(400);
    });

    it('rechaza correlativo negativo (-1) en vista previa de resumen diario (/api/v1/invoices/resumenes/diario) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/invoices/resumenes/diario?fecha=${FECHA_EMISION}&correlativo=-1`)
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('correlativo');
    });

    it('rechaza correlativo negativo (-1) en vista previa de comunicación de baja (/api/v1/invoices/resumenes/baja) con HTTP 400', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/invoices/resumenes/baja?fecha=${FECHA_EMISION}&correlativo=-1`)
        .set('Authorization', `Bearer ${accessToken}`);

      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain('correlativo');
    });
  });
});
