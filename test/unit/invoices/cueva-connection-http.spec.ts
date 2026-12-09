import { cuevaAuthTestImports, cuevaSecurityPrisma } from '../../fixtures/cuevaSecurityPrisma';
import { PrismaService } from '../../../src/database/prismaService';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SunatConnectionTestController } from '../../../src/modules/invoices/infrastructure/controllers/sunatConnectionTestController';
import { SunatConnectionTestService } from '../../../src/modules/invoices/application/services/sunatConnectionTestService';
import { IssuerConfigResolver } from '../../../src/modules/sunat/issuerConfigResolver';
import { CertificateService } from '../../../src/modules/sunat/certificate.service';
import { TOKEN_SERVICE_PORT } from '../../../src/modules/auth/domain/ports/tokenServicePort';
import { AuthGuard } from '../../../src/modules/auth/infrastructure/guards/authGuard';
import { RolesGuard } from '../../../src/modules/auth/infrastructure/guards/rolesGuard';
import { SUNAT_BILL_SERVICE_URLS } from '../../../src/modules/sunat/soap/soap.constants';

const BETA_CONSULT_URL = SUNAT_BILL_SERVICE_URLS.beta.replace(
  /\/billService$/,
  '/billConsultService',
);

it('diagnóstico exige ADMIN y obtiene la empresa del token, nunca del body', async () => {
  let role = 'OPERADOR_FACTURACION';
  const test = jest.fn().mockResolvedValue({
    entorno: 'BETA',
    conectado: true,
    credenciales: 'NO_VERIFICABLE',
  });
  const module = await Test.createTestingModule({
    imports: cuevaAuthTestImports,
    controllers: [SunatConnectionTestController],
    providers: [
      AuthGuard,
      RolesGuard,
      {
        provide: TOKEN_SERVICE_PORT,
        useValue: { verifyToken: () => ({ sub: 'actor', companyId: 'tenant', role }) },
      },
      { provide: SunatConnectionTestService, useValue: { test } },
    ],
  })
    .overrideProvider(PrismaService)
    .useValue(cuevaSecurityPrisma(() => ({ sub: 'actor', companyId: 'tenant', role })))
    .compile();

  const app = module.createNestApplication();
  await app.init();
  try {
    await request(app.getHttpServer()).post('/api/v1/invoices/connection-test').expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/invoices/connection-test')
      .set('Authorization', 'Bearer x')
      .expect(403);
    expect(test).not.toHaveBeenCalled();

    role = 'ADMIN';
    await request(app.getHttpServer())
      .post('/api/v1/invoices/connection-test')
      .set('Authorization', 'Bearer x')
      .send({ companyId: 'other' })
      .expect(200);
    expect(test).toHaveBeenCalledWith('tenant');
  } finally {
    await app.close();
  }
});

describe('POST /api/v1/invoices/connection-test con SunatConnectionTestService real', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  async function createHttpHarness(referenceInvoice: unknown) {
    const findFirst = jest.fn(async () => referenceInvoice);
    const resolve = jest.fn(async (companyId: string) => ({
      companyId,
      ruc: '20000000001',
      version: 'v1',
      source: 'company' as const,
      environment: 'BETA' as const,
      endpoint: SUNAT_BILL_SERVICE_URLS.beta,
      consultEndpoint: BETA_CONSULT_URL,
      timeoutMs: 8000,
      sol: { username: '20000000001FAKE', password: 'secret-http-password' },
      certificate: { base64: 'private-pfx', password: 'private-cert-password' },
    }));
    const inspectCertificate = jest.fn(() => ({
      identificador: 'SHA256:fake',
      validFrom: new Date('2020-01-01'),
      validTo: new Date('2099-01-01'),
      issuerRuc: '20000000001',
      daysRemaining: 365,
    }));

    const prismaProxy = cuevaSecurityPrisma(
      () => ({ sub: 'actor', companyId: 'tenant', role: 'ADMIN' }),
      { invoice: { findFirst } },
    );

    const module = await Test.createTestingModule({
      imports: cuevaAuthTestImports,
      controllers: [SunatConnectionTestController],
      providers: [
        AuthGuard,
        RolesGuard,
        SunatConnectionTestService,
        {
          provide: TOKEN_SERVICE_PORT,
          useValue: {
            verifyToken: () => ({ sub: 'actor', companyId: 'tenant', role: 'ADMIN' }),
          },
        },
        { provide: IssuerConfigResolver, useValue: { resolve } },
        { provide: CertificateService, useValue: { inspectCertificate } },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaProxy)
      .compile();

    const app = module.createNestApplication();
    await app.init();
    return { app, findFirst, resolve };
  }

  it('0127 en getStatus + CDR encontrado en getStatusCdr responde VERIFICADAS_EN_BETA y usa la empresa del token', async () => {
    const { app, findFirst, resolve } = await createHttpHarness({
      id: 'inv-128',
      ruc_emisor: '20000000001',
      tipo_comprobante: '01',
      serie: 'F001',
      correlativo: 128,
    });

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          '<Envelope><Body><getStatusResponse><status><statusCode>0127</statusCode></status></getStatusResponse></Body></Envelope>',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          '<Envelope><Body><ns2:getStatusCdrResponse xmlns:ns2="http://service.sunat.gob.pe"><statusCdr><statusCode>0</statusCode><content>UEsDBBQAAAA=</content></statusCdr></ns2:getStatusCdrResponse></Body></Envelope>',
      });

    try {
      const response = await request(app.getHttpServer())
        .post('/api/v1/invoices/connection-test')
        .set('Authorization', 'Bearer x')
        .send({ companyId: 'other-tenant' })
        .expect(200);

      expect(response.body).toMatchObject({
        entorno: 'BETA',
        conectado: true,
        credenciales: 'VERIFICADAS_EN_BETA',
        codigo: '0',
        certificado: { estado: 'VIGENTE' },
      });
      expect(resolve).toHaveBeenCalledWith('tenant');
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ company_id: 'tenant', estado: 'ACEPTADO' }),
        }),
      );
      expect(response.text).not.toContain('secret-http-password');
      expect(response.text).not.toContain('private-cert-password');
    } finally {
      await app.close();
    }
  });

  it('0127 en getStatus + fault de autenticación en getStatusCdr responde RECHAZADAS', async () => {
    const { app } = await createHttpHarness({
      id: 'inv-128',
      ruc_emisor: '20000000001',
      tipo_comprobante: '01',
      serie: 'F001',
      correlativo: 128,
    });

    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () =>
          '<Envelope><Body><getStatusResponse><status><statusCode>0127</statusCode></status></getStatusResponse></Body></Envelope>',
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () =>
          '<Envelope><Body><Fault><faultcode>soap:0102</faultcode><faultstring>secret-http-password</faultstring></Fault></Body></Envelope>',
      });

    try {
      const response = await request(app.getHttpServer())
        .post('/api/v1/invoices/connection-test')
        .set('Authorization', 'Bearer x')
        .expect(200);

      expect(response.body).toMatchObject({
        entorno: 'BETA',
        conectado: true,
        credenciales: 'RECHAZADAS',
        codigo: '0102',
      });
      expect(response.text).not.toContain('secret-http-password');
    } finally {
      await app.close();
    }
  });

  it('0127 en getStatus sin comprobante de referencia responde NO_VERIFICABLE con conectado=true', async () => {
    const { app } = await createHttpHarness(null);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        '<Envelope><Body><getStatusResponse><status><statusCode>0127</statusCode></status></getStatusResponse></Body></Envelope>',
    });

    try {
      const response = await request(app.getHttpServer())
        .post('/api/v1/invoices/connection-test')
        .set('Authorization', 'Bearer x')
        .expect(200);

      expect(response.body).toMatchObject({
        entorno: 'BETA',
        conectado: true,
        credenciales: 'NO_VERIFICABLE',
        codigo: '0127',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });
});
