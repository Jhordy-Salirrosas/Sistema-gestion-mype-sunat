import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { ReconciliationMatcherRule } = require(
  '../../../dist/modules/sire/domain/rules/reconciliationMatcherRule.js',
);

const PORT = Number(process.env.PORT ?? 0);
const RECORDS = Number(process.env.RECORDS ?? 1000);

if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new Error('PORT debe ser un puerto válido.');
}
if (!Number.isInteger(RECORDS) || RECORDS < 1 || RECORDS > 10000) {
  throw new Error('RECORDS debe ser un entero entre 1 y 10000.');
}

function createRecords(count) {
  return Array.from({ length: count }, (_, index) => {
    const baseCents = 10000 + (index % 900000);
    const igvCents = Math.round(baseCents * 0.18);
    const seriesNumber = Math.floor(index / 999999) + 1;

    return {
      emitterRuc: '20000000001',
      documentType: '01',
      series: `F${String(seriesNumber).padStart(3, '0')}`,
      correlative: String(index + 1),
      taxableBase: baseCents / 100,
      igvAmount: igvCents / 100,
      totalAmount: (baseCents + igvCents) / 100,
    };
  });
}

const localRecords = createRecords(RECORDS);
const sireRecords = localRecords.map((record) => ({ ...record }));
const datasetSha256 = createHash('sha256')
  .update(JSON.stringify({ localRecords, sireRecords }))
  .digest('hex');
const expected = ReconciliationMatcherRule.reconcile(
  localRecords,
  sireRecords,
);

if (
  expected.totalLocal !== RECORDS ||
  expected.totalSire !== RECORDS ||
  expected.exactMatchesCount !== RECORDS ||
  expected.discrepanciesCount !== 0
) {
  throw new Error('El fixture determinista no produjo el resultado esperado.');
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    return sendJson(response, 200, { status: 'ok' });
  }

  if (request.method === 'GET' && request.url === '/metadata') {
    return sendJson(response, 200, {
      scope: 'isolated-sire-reconciliation-rule',
      recordsPerSide: RECORDS,
      datasetSha256,
      expected: {
        totalLocal: RECORDS,
        totalSire: RECORDS,
        exactMatchesCount: RECORDS,
        discrepanciesCount: 0,
      },
    });
  }

  if (request.method === 'GET' && request.url === '/metrics') {
    const memory = process.memoryUsage();
    const cpu = process.cpuUsage();
    return sendJson(response, 200, {
      rssBytes: memory.rss,
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      externalBytes: memory.external,
      cpuUserMicros: cpu.user,
      cpuSystemMicros: cpu.system,
    });
  }

  if (
    request.method === 'POST' &&
    request.url === '/benchmark/reconcile'
  ) {
    const startedAt = performance.now();
    const result = ReconciliationMatcherRule.reconcile(
      localRecords,
      sireRecords,
    );
    const processingMs = performance.now() - startedAt;

    return sendJson(response, 200, {
      ...result,
      processingMs,
      datasetSha256,
    });
  }

  return sendJson(response, 404, { error: 'Ruta no encontrada.' });
});

server.listen(PORT, '127.0.0.1', () => {
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('No se pudo determinar el puerto local del SUT.');
  }
  process.stdout.write(
    `BENCHMARK_SUT_LISTENING http://127.0.0.1:${address.port}\n`,
  );
});

server.on('error', (error) => {
  process.stderr.write(`${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});

function closeServer() {
  server.close(() => process.exit(0));
}

process.on('SIGINT', closeServer);
process.on('SIGTERM', closeServer);
