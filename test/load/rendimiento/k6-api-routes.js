import http from 'k6/http';
import { check } from 'k6';
import execution from 'k6/execution';
import { Trend } from 'k6/metrics';

const scenario = __ENV.SCENARIO || 'ple';
const duration = __ENV.DURATION || '10m';
const warmupDuration = __ENV.WARMUP_DURATION || '60s';
const rate = Number(__ENV.RATE || 5);
const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3310';
const companyId = '5eaccb4e-a6ec-4f23-9909-85fe7fc9a87e';
const companyRuc = '20000000001';
const enqueueAckMs = new Trend('enqueue_ack_ms', true);
const localRecords = Array.from({ length: 10 }, (_, index) => ({
  emitterRuc: companyRuc,
  documentType: '01',
  series: 'F001',
  correlative: String(index + 1),
  taxableBase: 0,
  igvAmount: 0,
  totalAmount: 0,
}));

function durationSeconds(value) {
  const amount = Number.parseInt(value, 10);
  return value.endsWith('m') ? amount * 60 : amount;
}

const measuredSeconds = durationSeconds(duration);
const mixedPleRate = Math.ceil(rate * 0.6);
const mixedSireRate = rate - mixedPleRate;
const operationByScenario = {
  ple: { name: 'ple_export', warmup: 'warmupPle', measure: 'measurePle' },
  sire: { name: 'sire_reconcile', warmup: 'warmupSire', measure: 'measureSire' },
  invoice: {
    name: 'invoice_enqueue',
    warmup: 'warmupInvoice',
    measure: 'measureInvoice',
  },
  validation: {
    name: 'invoice_validation',
    warmup: 'warmupInvoiceValidation',
    measure: 'measureInvoiceValidation',
  },
};
const measuredScenarios = scenario === 'mixed'
  ? {
      measured_ple: {
        executor: 'constant-arrival-rate',
        startTime: warmupDuration,
        rate: mixedPleRate,
        timeUnit: '1s',
        duration,
        preAllocatedVUs: 5,
        maxVUs: 25,
        exec: 'measurePle',
        tags: { phase: 'measured', operation: 'ple_export' },
      },
      measured_sire: {
        executor: 'constant-arrival-rate',
        startTime: warmupDuration,
        rate: mixedSireRate,
        timeUnit: '1s',
        duration,
        preAllocatedVUs: 5,
        maxVUs: 25,
        exec: 'measureSire',
        tags: { phase: 'measured', operation: 'sire_reconcile' },
      },
    }
  : {
      measured: {
        executor: 'constant-arrival-rate',
        startTime: warmupDuration,
        rate,
        timeUnit: '1s',
        duration,
        preAllocatedVUs: 10,
        maxVUs: 50,
        exec: operationByScenario[scenario]?.measure || 'measurePle',
        tags: {
          phase: 'measured',
          operation: operationByScenario[scenario]?.name || 'ple_export',
        },
      },
    };

const warmupScenarios = scenario === 'mixed'
  ? {
      warmup_ple: {
        executor: 'constant-arrival-rate',
        rate: 1,
        timeUnit: '1s',
        duration: warmupDuration,
        preAllocatedVUs: 1,
        maxVUs: 1,
        exec: 'warmupPle',
        tags: { phase: 'warmup', operation: 'ple_export' },
      },
      warmup_sire: {
        executor: 'constant-arrival-rate',
        rate: 1,
        timeUnit: '1s',
        duration: warmupDuration,
        preAllocatedVUs: 1,
        maxVUs: 1,
        exec: 'warmupSire',
        tags: { phase: 'warmup', operation: 'sire_reconcile' },
      },
    }
  : {
      warmup: {
        executor: 'constant-arrival-rate',
        rate: 1,
        timeUnit: '1s',
        duration: warmupDuration,
        preAllocatedVUs: 1,
        maxVUs: 1,
        exec: operationByScenario[scenario]?.warmup || 'warmupPle',
        tags: {
          phase: 'warmup',
          operation: operationByScenario[scenario]?.name || 'ple_export',
        },
      },
    };

const expectedRequests = rate * measuredSeconds;
const thresholds = {
  'http_req_duration{phase:measured}': ['avg<=500', 'p(95)<=1000'],
  'http_reqs{phase:measured}': [`count>=${expectedRequests}`],
  'http_req_failed{phase:measured}': ['rate==0'],
  'checks{phase:measured}': ['rate==1'],
  'dropped_iterations{phase:measured}': ['count==0'],
};
if (scenario === 'invoice') {
  thresholds['enqueue_ack_ms{phase:measured}'] = ['max<=3000'];
}

export const options = {
  scenarios: { ...warmupScenarios, ...measuredScenarios },
  thresholds,
};

function requestHeaders(token, operation, phase) {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    tags: { phase, operation },
  };
}

function exportPle(token, phase) {
  const response = http.post(
    `${baseUrl}/api/v1/accounting/ple/export`,
    JSON.stringify({
      companyId,
      companyRuc: '20000000001',
      year: 2026,
      month: 11,
      bookCode: '050100',
    }),
    requestHeaders(token, 'ple_export', phase),
  );
  let result = {};
  try {
    result = response.json();
  } catch {
    result = {};
  }
  check(
    { response, result },
    {
      'PLE responde HTTP 200': ({ response: res }) => res.status === 200,
      'PLE exporta fixture estable': ({ result: body }) =>
        body.recordsCount === 20 &&
        typeof body.content === 'string' &&
        body.content.length > 0 &&
        body.fileName.includes('20000000001'),
    },
    { phase, operation: 'ple_export' },
  );
}

function reconcileSire(token, phase) {
  const response = http.post(
    `${baseUrl}/api/v1/sire/reconcile`,
    JSON.stringify({
      period: '202611',
      bookType: 'RVIE_VENTAS',
      localRecords,
    }),
    requestHeaders(token, 'sire_reconcile', phase),
  );
  let result = {};
  try {
    result = response.json();
  } catch {
    result = {};
  }
  check(
    { response, result },
    {
      'SIRE responde HTTP 200': ({ response: res }) => res.status === 200,
      'SIRE concilia los 10 registros deterministas': ({ result: body }) =>
        body.period === '202611' &&
        body.bookType === 'RVIE_VENTAS' &&
        body.totalLocalRecords === 10 &&
        body.totalSireRecords === 0 &&
        body.discrepanciesCount === 10 &&
        Array.isArray(body.discrepancies) &&
        body.discrepancies.length === 10,
    },
    { phase, operation: 'sire_reconcile' },
  );
}

function sendInvoice(token, phase) {
  const iteration = execution.scenario.iterationInTest;
  const headers = requestHeaders(token, 'invoice_enqueue', phase);
  headers.headers['Idempotency-Key'] =
    `RNF-performance-${phase}-${String(iteration).padStart(12, '0')}`;
  const response = http.post(
    `${baseUrl}/api/v1/invoices`,
    JSON.stringify({
      ruc_emisor: companyRuc,
      serie: 'F001',
      correlativo: iteration + 1,
      tipo_comprobante: '01',
      monto_total: 118,
      fecha_emision: '2026-11-15T12:00:00.000Z',
      customer_identity_type: '6',
      customer_identity_number: '20100070970',
      customer_legal_name: 'Cliente RNF de prueba',
      payload_ubl: {
        rucEmisor: companyRuc,
        tipoComprobante: '01',
        serie: 'F001',
        fechaEmision: '2026-11-15',
        tipoMoneda: 'PEN',
        formaPago: 'Contado',
        lineas: [
          {
            codigo: 'RNF-SERV-001',
            descripcion: 'Servicio sintético de prueba de rendimiento',
            cantidad: 1,
            precioUnitario: 118,
            unidad: 'NIU',
            afectacion: '10',
          },
        ],
      },
    }),
    headers,
  );
  const result = response.status === 202 ? response.json() : {};

  if (phase === 'measured') {
    enqueueAckMs.add(response.timings.duration, {
      phase,
      operation: 'invoice_enqueue',
    });
  }

  check(
    { response, result },
    {
      'ingesta responde HTTP 202': ({ response: res }) => res.status === 202,
      'comprobante queda aceptado en cola': ({ result: body }) =>
        typeof body.id === 'string' &&
        body.id.length > 0 &&
        body.estado === 'PENDIENTE',
    },
    { phase, operation: 'invoice_enqueue' },
  );
}

function validateInvoice(token, phase) {
  const response = http.post(
    `${baseUrl}/api/v1/invoices`,
    JSON.stringify({
      ruc_emisor: 'INVALID',
      serie: 'X',
      correlativo: 0,
      tipo_comprobante: '01',
      monto_total: -1,
      fecha_emision: 'invalid-date',
      payload_ubl: {},
    }),
    {
      ...requestHeaders(token, 'invoice_validation', phase),
      responseCallback: http.expectedStatuses(400),
    },
  );
  const result = response.status === 400 ? response.json() : {};
  const fields = Array.isArray(result.message)
    ? result.message.map((error) => error.field)
    : [];

  check(
    { response, fields },
    {
      'validación rechaza HTTP 400': ({ response: res }) => res.status === 400,
      'validación identifica errores del DTO': ({ fields: invalidFields }) =>
        ['ruc_emisor', 'serie', 'correlativo', 'monto_total', 'fecha_emision']
          .every((field) => invalidFields.includes(field)),
    },
    { phase, operation: 'invoice_validation' },
  );
}

export function setup() {
  const health = http.get(`${baseUrl}/health`, {
    tags: { phase: 'setup', operation: 'health' },
  });
  if (health.status !== 200) {
    throw new Error(`La API respondió ${health.status} en /health.`);
  }

  const login = http.post(
    `${baseUrl}/api/v1/auth/login`,
    JSON.stringify({
      email: 'admin@mype.pe',
      password: 'Password123!#',
    }),
    {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      tags: { phase: 'setup', operation: 'login' },
    },
  );
  if (login.status !== 200) {
    throw new Error(`No se pudo iniciar sesión en la API de pruebas (${login.status}).`);
  }

  const token = login.json('accessToken');
  if (typeof token !== 'string' || token.length === 0) {
    throw new Error('La API no devolvió un token de acceso.');
  }
  return { token };
}

export function warmupPle(data) {
  exportPle(data.token, 'warmup');
}

export function warmupSire(data) {
  reconcileSire(data.token, 'warmup');
}

export function measurePle(data) {
  exportPle(data.token, 'measured');
}

export function measureSire(data) {
  reconcileSire(data.token, 'measured');
}

export function warmupInvoice(data) {
  sendInvoice(data.token, 'warmup');
}

export function measureInvoice(data) {
  sendInvoice(data.token, 'measured');
}

export function warmupInvoiceValidation(data) {
  validateInvoice(data.token, 'warmup');
}

export function measureInvoiceValidation(data) {
  validateInvoice(data.token, 'measured');
}
