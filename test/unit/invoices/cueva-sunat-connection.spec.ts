import { SunatConnectionTestService } from '../../../src/modules/invoices/application/services/sunatConnectionTestService';
import { SUNAT_BILL_SERVICE_URLS } from '../../../src/modules/sunat/soap/soap.constants';

const BETA_BILL_URL = SUNAT_BILL_SERVICE_URLS.beta;
const BETA_CONSULT_URL = BETA_BILL_URL.replace(
  /\/billService$/,
  '/billConsultService',
);

const context = {
  companyId: 'company',
  ruc: '20000000001',
  environment: 'BETA' as const,
  sol: { username: '20000000001FAKE', password: 'secret' },
  certificate: { base64: 'private', password: 'private' },
  endpoint: 'https://e-factura.sunat.gob.pe/production',
  consultEndpoint: BETA_CONSULT_URL,
};

const cert = {
  validFrom: new Date('2020-01-01'),
  validTo: new Date('2099-01-01'),
};

const acceptedInvoice = {
  id: 'inv-ref-128',
  ruc_emisor: '20000000001',
  tipo_comprobante: '01',
  serie: 'F001',
  correlativo: 128,
};

let fetchMock: jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

afterAll(() => {
  global.fetch = originalFetch;
});

function service(
  c: Record<string, unknown> = context,
  certificate: unknown = cert,
  referenceInvoice: typeof acceptedInvoice | null = acceptedInvoice,
) {
  const findFirst = jest.fn(async () => referenceInvoice);
  const prisma = { invoice: { findFirst } };
  const instance = new SunatConnectionTestService(
    { resolve: async () => c } as never,
    {
      inspectCertificate: () => {
        if (certificate instanceof Error) throw certificate;
        return certificate;
      },
    } as never,
    prisma as never,
  );
  return { instance, findFirst };
}

function getStatusXml(statusCode: string) {
  return `<Envelope><Body><getStatusResponse><status><statusCode>${statusCode}</statusCode></status></getStatusResponse></Body></Envelope>`;
}

it('0127 (y 99) en getStatus acredita conectividad sin juzgar credenciales por sí sola', async () => {
  for (const statusCode of ['0127', '99']) {
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml(statusCode),
    });

    const { instance } = service(context, cert, null);
    const result = await instance.test('company');

    expect(result).toMatchObject({
      entorno: 'BETA',
      conectado: true,
      credenciales: 'NO_VERIFICABLE',
      codigo: statusCode,
      certificado: { estado: 'VIGENTE' },
    });
    expect(result.credenciales).not.toBe('VERIFICADAS_EN_BETA');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(BETA_BILL_URL);
    expect(options.redirect).toBe('error');
    expect(options.body).toContain('getStatus');
    expect(options.body).not.toMatch(/sendBill|sendSummary|VoidedDocuments/);
  }
});

it('CDR encontrado en getStatusCdr confirma VERIFICADAS_EN_BETA y conectado=true sin exponer secretos', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        '<Envelope><Body><ns2:getStatusCdrResponse xmlns:ns2="http://service.sunat.gob.pe"><statusCdr><statusCode>0</statusCode><statusMessage>La constancia fue encontrada</statusMessage><content>UEsDBBQAAAA=</content></statusCdr></ns2:getStatusCdrResponse></Body></Envelope>',
    });

  const { instance, findFirst } = service();
  const result = await instance.test('company');

  expect(result).toMatchObject({
    entorno: 'BETA',
    conectado: true,
    credenciales: 'VERIFICADAS_EN_BETA',
    codigo: '0',
    certificado: { estado: 'VIGENTE' },
  });
  expect(result.mensaje).toMatch(/getStatus/i);
  expect(result.mensaje).toMatch(/getStatusCdr/i);
  expect(result.mensaje).toMatch(/certificado.*separado/i);

  expect(findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        company_id: 'company',
        ruc_emisor: '20000000001',
        estado: 'ACEPTADO',
      }),
    }),
  );

  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [consultUrl, consultOptions] = fetchMock.mock.calls[1];
  expect(consultUrl).toBe(BETA_CONSULT_URL);
  expect(consultOptions.headers.SOAPAction).toBe('"urn:getStatusCdr"');
  expect(consultOptions.body).toContain('getStatusCdr');
  expect(consultOptions.body).toContain('<ser:serieComprobante>F001</ser:serieComprobante>');
  expect(consultOptions.body).toContain('<ser:numeroComprobante>00000128</ser:numeroComprobante>');
  expect(consultOptions.body).toContain('20000000001FAKE');
  expect(consultOptions.body).not.toMatch(/sendBill|sendSummary/);
  expect(JSON.stringify(result)).not.toMatch(/secret|private/);
});

it('también acepta statusCdrResult en getStatusCdrResponse como CDR encontrado', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        '<Envelope><Body><ns0:getStatusCdrResponse xmlns:ns0="http://service.sunat.gob.pe"><ns0:statusCdrResult>UEsDBBQAAAA=</ns0:statusCdrResult></ns0:getStatusCdrResponse></Body></Envelope>',
    });

  const { instance } = service({
    ...context,
    consultEndpoint: 'https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billConsultService',
  });
  const result = await instance.test('company');

  expect(result).toMatchObject({
    conectado: true,
    credenciales: 'VERIFICADAS_EN_BETA',
    certificado: { estado: 'VIGENTE' },
  });
  expect(fetchMock.mock.calls[1][0]).toBe(BETA_CONSULT_URL);
});

it('fault de autenticación en getStatus rechaza credenciales sin filtrar secretos', async () => {
  fetchMock.mockResolvedValue({
    ok: false,
    status: 500,
    text: async () =>
      '<Envelope><Body><Fault><faultcode>soap:0102</faultcode><faultstring>secret</faultstring></Fault></Body></Envelope>',
  });

  const result = await service().instance.test('company');

  expect(result).toMatchObject({
    conectado: false,
    credenciales: 'RECHAZADAS',
    codigo: '0102',
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(result)).not.toContain('secret');
});

it('fault de autenticación en getStatusCdr marca RECHAZADAS conservando conectividad=true', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () =>
        '<Envelope><Body><Fault><faultcode>soap:Client</faultcode><faultstring>0111 No tiene perfil secret</faultstring></Fault></Body></Envelope>',
    });

  const result = await service().instance.test('company');

  expect(result).toMatchObject({
    conectado: true,
    credenciales: 'RECHAZADAS',
    codigo: '0111',
    certificado: { estado: 'VIGENTE' },
  });
  expect(JSON.stringify(result)).not.toContain('secret');
});

it('sin comprobante de referencia responde NO_VERIFICABLE con mensaje honesto y conectado=true', async () => {
  fetchMock.mockResolvedValueOnce({
    ok: true,
    status: 200,
    text: async () => getStatusXml('0127'),
  });

  const result = await service(context, cert, null).instance.test('company');

  expect(result).toMatchObject({
    conectado: true,
    credenciales: 'NO_VERIFICABLE',
    codigo: '0127',
    certificado: { estado: 'VIGENTE' },
  });
  expect(result.mensaje).toMatch(/no existe.*comprobante/i);
  expect(result.mensaje).toMatch(/no afirma que.*mal/i);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('fault genérico HTTP 500, 0127 o timeout en getStatusCdr responde NO_VERIFICABLE sin culpar credenciales', async () => {
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () =>
        '<Envelope><Body><Fault><faultcode>soap:Server</faultcode><faultstring>secret generic 500</faultstring></Fault></Body></Envelope>',
    });
  const faultResult = await service().instance.test('company');
  expect(faultResult).toMatchObject({
    conectado: true,
    credenciales: 'NO_VERIFICABLE',
  });
  expect(faultResult.mensaje).toMatch(/no afirma que.*mal/i);
  expect(JSON.stringify(faultResult)).not.toContain('secret');

  fetchMock.mockReset();
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        '<Envelope><Body><getStatusCdrResponse><statusCdr><statusCode>0127</statusCode><statusMessage>No existe</statusMessage></statusCdr></getStatusCdrResponse></Body></Envelope>',
    });
  const notFoundResult = await service().instance.test('company');
  expect(notFoundResult).toMatchObject({
    conectado: true,
    credenciales: 'NO_VERIFICABLE',
    codigo: '0127',
  });

  fetchMock.mockReset();
  fetchMock
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => getStatusXml('0127'),
    })
    .mockRejectedValueOnce(Object.assign(new Error('secret timeout'), { name: 'TimeoutError' }));
  const timeoutResult = await service().instance.test('company');
  expect(timeoutResult).toMatchObject({
    conectado: true,
    credenciales: 'NO_VERIFICABLE',
  });
  expect(JSON.stringify(timeoutResult)).not.toContain('secret');
});

it('HTTP 200 con HTML en getStatus no confirma conectividad ni credenciales y conserva certificado vencido', async () => {
  fetchMock.mockResolvedValue({ ok: true, status: 200, text: async () => '<html>OK</html>' });

  const result = await service(context, {
    ...cert,
    validTo: new Date('2000-01-01'),
  }).instance.test('company');

  expect(result).toMatchObject({
    conectado: false,
    credenciales: 'NO_VERIFICADAS',
    certificado: { estado: 'VENCIDO' },
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('sin SOL no conecta; fallo de red e inspección devuelven diagnóstico sin secretos', async () => {
  const withoutSol = await service({ ...context, sol: null }).instance.test('company');
  expect(withoutSol.conectado).toBe(false);
  expect(withoutSol.credenciales).toBe('NO_VERIFICADAS');
  expect(fetchMock).not.toHaveBeenCalled();

  fetchMock.mockRejectedValue(new Error('secret'));
  const result = await service(context, new Error('private')).instance.test('company');
  expect(result.conectado).toBe(false);
  expect(result.credenciales).toBe('NO_VERIFICADAS');
  expect(result.certificado.estado).toBe('INVALIDO');
  expect(JSON.stringify(result)).not.toMatch(/secret|private/);
});
