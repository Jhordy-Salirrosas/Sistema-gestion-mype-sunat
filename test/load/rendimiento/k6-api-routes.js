import http from 'k6/http';
import { check } from 'k6';

const scenario = __ENV.SCENARIO || 'ple';
const duration = __ENV.DURATION || '10m';
const warmupDuration = __ENV.WARMUP_DURATION || '60s';
const rate = Number(__ENV.RATE || 5);
const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3310';
const companyId = '5eaccb4e-a6ec-4f23-9909-85fe7fc9a87e';
const localRecords = Array.from({ length: 10 }, (_, index) => ({
  emitterRuc: '20000000001',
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
        exec: scenario === 'sire' ? 'measureSire' : 'measurePle',
        tags: {
          phase: 'measured',
          operation: scenario === 'sire' ? 'sire_reconcile' : 'ple_export',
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
        exec: scenario === 'sire' ? 'warmupSire' : 'warmupPle',
        tags: {
          phase: 'warmup',
          operation: scenario === 'sire' ? 'sire_reconcile' : 'ple_export',
        },
      },
    };

const expectedRequests = rate * measuredSeconds;

export const options = {
  scenarios: { ...warmupScenarios, ...measuredScenarios },
  thresholds: {
    'http_req_duration{phase:measured}': ['avg<=500', 'p(95)<=1000'],
    'http_reqs{phase:measured}': [`count>=${expectedRequests}`],
    'http_req_failed{phase:measured}': ['rate==0'],
    'checks{phase:measured}': ['rate==1'],
    'dropped_iterations{phase:measured}': ['count==0'],
  },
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
