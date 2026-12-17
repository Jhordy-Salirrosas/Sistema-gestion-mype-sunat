import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const rate = Number(__ENV.RATE || 5);
const duration = __ENV.DURATION || '10m';
const warmupDuration = __ENV.WARMUP_DURATION || '60s';
const records = Number(__ENV.RECORDS || 1000);
const durationAmount = Number.parseInt(duration, 10);
const measuredSeconds = duration.endsWith('m')
  ? durationAmount * 60
  : durationAmount;
const expectedOperations = rate * measuredSeconds;
const measuredProcessing = new Trend('server_processing_ms', true);

export const options = {
  scenarios: {
    warmup: {
      executor: 'constant-arrival-rate',
      rate: 1,
      timeUnit: '1s',
      duration: warmupDuration,
      preAllocatedVUs: 1,
      maxVUs: 1,
      exec: 'warmup',
      tags: { phase: 'warmup' },
    },
    measured: {
      executor: 'constant-arrival-rate',
      startTime: warmupDuration,
      rate,
      timeUnit: '1s',
      duration,
      preAllocatedVUs: 10,
      maxVUs: 50,
      exec: 'measure',
      tags: { phase: 'measured' },
    },
  },
  thresholds: {
    'http_req_duration{phase:measured}': [
      'avg<=500',
      'p(95)<=1000',
    ],
    'http_reqs{phase:measured}': [`count>=${expectedOperations}`],
    'checks{phase:measured}': ['rate==1'],
    'http_req_failed{phase:measured}': ['rate==0'],
    'dropped_iterations{phase:measured}': ['count==0'],
    'server_processing_ms{phase:measured}': [
      'avg<=500',
      'p(95)<=1000',
    ],
  },
};

export function setup() {
  const baseUrl = __ENV.BASE_URL || 'http://127.0.0.1:3101';
  const response = http.get(`${baseUrl}/metadata`, {
    tags: { phase: 'setup', operation: 'metadata' },
  });

  if (response.status !== 200) {
    throw new Error(`El SUT respondió ${response.status} al consultar metadata.`);
  }

  const metadata = response.json();
  if (
    metadata.scope !== 'isolated-sire-reconciliation-rule' ||
    metadata.recordsPerSide !== records
  ) {
    throw new Error('El SUT no coincide con los parámetros de esta corrida.');
  }

  return { baseUrl, expected: metadata.expected, datasetSha256: metadata.datasetSha256 };
}

function runReconciliation(data, phase) {
  const response = http.post(
    `${data.baseUrl}/benchmark/reconcile`,
    null,
    {
      headers: { Accept: 'application/json' },
      tags: {
        phase,
        operation: 'sire_reconciliation',
        records: String(records),
      },
    },
  );
  const result = response.status === 200 ? response.json() : {};

  check(
    { response, result },
    {
      'respuesta HTTP 200': ({ response: res }) => res.status === 200,
      'cantidad de registros conciliados': ({ result: body }) =>
        body.totalLocal === data.expected.totalLocal &&
        body.totalSire === data.expected.totalSire,
      'coincidencias y discrepancias esperadas': ({ result: body }) =>
        body.exactMatchesCount === data.expected.exactMatchesCount &&
        body.discrepanciesCount === data.expected.discrepanciesCount,
      'fixture sin cambios': ({ result: body }) =>
        body.datasetSha256 === data.datasetSha256,
    },
    { phase, operation: 'sire_reconciliation' },
  );

  if (typeof result.processingMs === 'number') {
    measuredProcessing.add(result.processingMs, {
      phase,
      operation: 'sire_reconciliation',
      records: String(records),
    });
  }
}

export function warmup(data) {
  runReconciliation(data, 'warmup');
}

export function measure(data) {
  runReconciliation(data, 'measured');
}
