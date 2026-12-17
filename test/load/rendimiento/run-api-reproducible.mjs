import { createHash } from 'node:crypto';
import {
  appendFileSync,
  createReadStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const API_SUT = join(HERE, 'api-performance-sut.mjs');
const K6_SCRIPT = join(HERE, 'k6-api-routes.js');
const RESET_SCRIPT = join(HERE, 'reset-performance-db.mjs');
const EVIDENCE_ROOT = join(
  PROJECT_ROOT,
  'test/evidencias/rendimiento/ejecuciones/api-real',
);
const BASE_URL = 'http://127.0.0.1:3310';
const RATE = positiveInteger(process.env.RATE, 5, 'RATE');
const RUNS = positiveInteger(process.env.RUNS, 3, 'RUNS');
const DURATION = validDuration(process.env.DURATION || '10m', 'DURATION');
const WARMUP_DURATION = validDuration(
  process.env.WARMUP_DURATION || '60s',
  'WARMUP_DURATION',
);
const SCENARIOS = (process.env.SCENARIOS || 'ple,sire,mixed')
  .split(',')
  .map((scenario) => scenario.trim())
  .filter(Boolean);
const K6_BIN = process.env.K6_BIN || 'k6';

if (RATE > 100) throw new Error('RATE no puede superar 100 op/s.');
if (SCENARIOS.some((scenario) => !['ple', 'sire', 'mixed'].includes(scenario))) {
  throw new Error('SCENARIOS solo admite ple, sire y mixed.');
}
if (SCENARIOS.includes('mixed') && RATE < 2) {
  throw new Error('RATE debe ser al menos 2 para una carga mixta.');
}
if (SCENARIOS.length === 0) throw new Error('SCENARIOS no puede estar vacío.');

function positiveInteger(value, fallback, name) {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} debe ser un entero positivo.`);
  }
  return parsed;
}

function validDuration(value, name) {
  if (!/^\d+[sm]$/.test(value)) {
    throw new Error(`${name} debe ser segundos o minutos, por ejemplo 10s o 10m.`);
  }
  return value;
}

function durationSeconds(value) {
  const amount = Number.parseInt(value, 10);
  return value.endsWith('m') ? amount * 60 : amount;
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function childEnvironment(overrides = {}) {
  const environment = {};
  for (const key of [
    'PATH',
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
  ]) {
    if (process.env[key] !== undefined) environment[key] = process.env[key];
  }
  return { ...environment, ...overrides };
}

function k6Version() {
  const result = spawnSync(K6_BIN, ['version'], { encoding: 'utf8' });
  if (result.error) {
    throw new Error(
      `No se pudo ejecutar k6 (${K6_BIN}): ${result.error.message}.`,
    );
  }
  if (result.status !== 0) {
    throw new Error(`k6 version terminó con código ${result.status}.`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function resetDatabase() {
  const result = spawnSync(process.execPath, [RESET_SCRIPT], {
    cwd: PROJECT_ROOT,
    env: childEnvironment(),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `El reset de la base aislada falló (${result.status}): ${result.stderr}`,
    );
  }
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function waitForApi(api, logPath) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (api.exitCode !== null) {
      throw new Error(`La API terminó antes de iniciar. Revisa ${logPath}.`);
    }
    try {
      const response = await fetch(`${BASE_URL}/health`);
      if (response.status === 200) return;
    } catch {
      await delay(250);
    }
  }
  throw new Error(`Tiempo agotado esperando la API. Revisa ${logPath}.`);
}

async function sampleMetrics(csvPath, elapsedSeconds) {
  const response = await fetch(`${BASE_URL}/__benchmark/metrics`);
  if (!response.ok) {
    throw new Error(`La muestra de recursos respondió HTTP ${response.status}.`);
  }
  const metrics = await response.json();
  appendFileSync(
    csvPath,
    [
      new Date().toISOString(),
      elapsedSeconds.toFixed(3),
      metrics.rssBytes,
      metrics.heapUsedBytes,
      metrics.heapTotalBytes,
      metrics.externalBytes,
      metrics.user,
      metrics.system,
    ].join(',') + '\n',
  );
}

function summarizeResources(csvPath) {
  const rows = readFileSync(csvPath, 'utf8')
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(',').map(Number));
  if (rows.length < 2) {
    throw new Error('No hay suficientes muestras de recursos del backend.');
  }

  const metric = (index) => {
    const values = rows.map((row) => row[index]);
    return {
      initial: values[0],
      average: values.reduce((sum, value) => sum + value, 0) / values.length,
      peak: Math.max(...values),
      final: values[values.length - 1],
    };
  };
  const elapsedSeconds = rows[rows.length - 1][1] - rows[0][1];
  const cpuMicros =
    rows[rows.length - 1][6] +
    rows[rows.length - 1][7] -
    rows[0][6] -
    rows[0][7];

  return {
    sampleCount: rows.length,
    elapsedSeconds,
    rssBytes: metric(2),
    heapUsedBytes: metric(3),
    heapTotalBytes: metric(4),
    cpuPercentOfOneCore: (cpuMicros / 1_000_000 / elapsedSeconds) * 100,
  };
}

async function countMeasuredRequests(rawPath) {
  const lines = createInterface({
    input: createReadStream(rawPath),
    crlfDelay: Infinity,
  });
  let count = 0;
  for await (const line of lines) {
    const point = JSON.parse(line);
    if (
      point.type === 'Point' &&
      point.metric === 'http_reqs' &&
      point.data?.tags?.phase === 'measured'
    ) {
      count++;
    }
  }
  return count;
}

function findMetric(summary, metricName) {
  const match = Object.entries(summary.metrics ?? {}).find(
    ([name]) =>
      name.startsWith(`${metricName}{`) &&
      name.includes('phase:measured'),
  );
  return match?.[1] ?? summary.metrics?.[metricName] ?? null;
}

function metricValue(metric, key) {
  return metric?.[key] ?? metric?.values?.[key] ??
    (key === 'rate' ? metric?.value : undefined);
}

function writeReport(reportPath, data) {
  const httpDuration = data.metrics.httpDuration;
  const lines = [
    '# Prueba reproducible de rutas API reales',
    '',
    `- **Resultado:** ${data.passed ? 'PASS' : 'FAIL'}`,
    `- **Escenario:** ${data.scenario}`,
    `- **Scope:** API NestJS real + PostgreSQL 16 efímero; SUNAT y SIRE externos desactivados.`,
    `- **Fecha UTC:** ${data.startedAt}`,
    `- **Carga:** ${data.rate} operaciones/s durante ${data.duration}; calentamiento ${data.warmupDuration}.`,
    `- **Solicitudes medidas:** ${data.measuredRequests} / ${data.expectedRequests} esperadas.`,
    `- **k6:** ${data.k6Version}`,
    `- **Node.js:** ${process.version}`,
    '',
    '| Métrica | Resultado | Umbral |',
    '|---|---:|---:|',
    `| Latencia promedio HTTP | ${httpDuration?.avg ?? 'N/D'} ms | <= 500 ms |`,
    `| Latencia HTTP P95 | ${httpDuration?.['p(95)'] ?? 'N/D'} ms | <= 1.000 ms |`,
    `| Throughput medido | ${data.throughput.toFixed(2)} op/s | >= ${data.rate} op/s |`,
    `| Solicitudes fallidas | ${metricValue(data.metrics.failed, 'rate') ?? 'N/D'} | 0 |`,
    `| Checks aprobados | ${metricValue(data.metrics.checks, 'rate') ?? 'N/D'} | 100 % |`,
    `| Iteraciones descartadas | ${metricValue(data.metrics.dropped, 'count') ?? 'N/D'} | 0 |`,
    `| RSS promedio / pico | ${data.resources.rssBytes.average.toFixed(0)} / ${data.resources.rssBytes.peak} bytes | Informativo |`,
    `| Heap usado promedio / pico | ${data.resources.heapUsedBytes.average.toFixed(0)} / ${data.resources.heapUsedBytes.peak} bytes | Informativo |`,
    `| CPU proceso Node | ${data.resources.cpuPercentOfOneCore.toFixed(2)} % de un núcleo | Informativo |`,
    '',
    '## Fixture y límites',
    '',
    '- PLE usa 10 asientos balanceados fijos del período 2026-11 y valida 20 líneas exportadas.',
    '- SIRE usa 10 registros sintéticos fijos, sin registros SUNAT externos; cada reconciliación crea su evidencia en la DB temporal.',
    '- La carga mixta mantiene 3 op/s PLE y 2 op/s SIRE (5 op/s totales).',
    '- Cada corrida inicia con reset, migraciones y fixtures en PostgreSQL efímero.',
    '- Las latencias pueden variar entre ejecuciones; carga, fixtures y criterios sí quedan fijos.',
    '- XML/emisión no forma parte de este escenario; no se atribuye este resultado a esa ruta.',
    '',
  ];
  writeFileSync(reportPath, lines.join('\n'), 'utf8');
}

async function runOne(scenario, repetition, version) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDirectory = join(
    EVIDENCE_ROOT,
    scenario,
    `corrida-${String(repetition).padStart(2, '0')}-${timestamp}`,
  );
  mkdirSync(runDirectory, { recursive: true });

  const paths = {
    apiLog: join(runDirectory, 'api.log'),
    k6Stdout: join(runDirectory, 'k6.stdout.log'),
    k6Stderr: join(runDirectory, 'k6.stderr.log'),
    summary: join(runDirectory, 'k6-summary.json'),
    raw: join(runDirectory, 'k6-raw.json'),
    memory: join(runDirectory, 'node-memory.csv'),
    manifest: join(runDirectory, 'manifest.json'),
    result: join(runDirectory, 'result.json'),
    report: join(runDirectory, 'report.md'),
  };
  for (const path of [paths.apiLog, paths.k6Stdout, paths.k6Stderr]) {
    writeFileSync(path, '', 'utf8');
  }
  writeFileSync(
    paths.memory,
    'timestamp_utc,elapsed_seconds,rss_bytes,heap_used_bytes,heap_total_bytes,external_bytes,cpu_user_micros,cpu_system_micros\n',
    'utf8',
  );

  const resetOutput = resetDatabase();
  appendFileSync(join(EVIDENCE_ROOT, 'database-resets.log'), resetOutput);

  const api = spawn(process.execPath, [API_SUT], {
    cwd: PROJECT_ROOT,
    env: childEnvironment(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  api.stdout.on('data', (chunk) => appendFileSync(paths.apiLog, chunk));
  api.stderr.on('data', (chunk) => appendFileSync(paths.apiLog, chunk));

  let k6 = null;
  let k6ExitCode = null;
  const startedAt = new Date().toISOString();
  let monotonicStart;

  try {
    await waitForApi(api, paths.apiLog);
    monotonicStart = process.hrtime.bigint();
    const manifest = {
      startedAt,
      scenario,
      repetition,
      baseUrl: BASE_URL,
      rate: RATE,
      duration: DURATION,
      warmupDuration: WARMUP_DURATION,
      database: 'PostgreSQL 16 local ephemeral test database',
      databasePort: 55432,
      externalSunatCallsEnabled: false,
      sireExternalIntegrationEnabled: false,
      deterministicFixtures: {
        pleAccountingEntries: 10,
        sireLocalRecords: 10,
        period: '2026-11',
      },
      k6Version: version,
      nodeVersion: process.version,
      platform: process.platform,
      architecture: process.arch,
      cpuCount: availableParallelism(),
      cpuModel: cpus()[0]?.model ?? 'unknown',
      totalMemoryBytes: totalmem(),
      sourceSha256: {
        apiSut: sha256File(API_SUT),
        k6Script: sha256File(K6_SCRIPT),
        fixtureScript: sha256File(join(HERE, 'seed-performance-fixtures.ts')),
        resetScript: sha256File(RESET_SCRIPT),
        runnerScript: sha256File(fileURLToPath(import.meta.url)),
      },
      secretsRecorded: false,
    };
    writeFileSync(paths.manifest, `${JSON.stringify(manifest, null, 2)}\n`);

    k6 = spawn(
      K6_BIN,
      [
        'run',
        '--summary-export',
        paths.summary,
        '--out',
        `json=${paths.raw}`,
        K6_SCRIPT,
      ],
      {
        cwd: PROJECT_ROOT,
        env: childEnvironment({
          BASE_URL,
          SCENARIO: scenario,
          RATE: String(RATE),
          DURATION,
          WARMUP_DURATION,
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    k6.stdout.on('data', (chunk) => appendFileSync(paths.k6Stdout, chunk));
    k6.stderr.on('data', (chunk) => appendFileSync(paths.k6Stderr, chunk));

    const k6Exit = new Promise((resolveExit, rejectExit) => {
      k6.once('error', rejectExit);
      k6.once('close', resolveExit);
    });

    await sampleMetrics(paths.memory, 0);
    while (k6.exitCode === null) {
      await delay(1000);
      const elapsed =
        Number(process.hrtime.bigint() - monotonicStart) / 1_000_000_000;
      await sampleMetrics(paths.memory, elapsed);
    }
    k6ExitCode = await k6Exit;
    await sampleMetrics(
      paths.memory,
      Number(process.hrtime.bigint() - monotonicStart) / 1_000_000_000,
    );

    const summary = JSON.parse(readFileSync(paths.summary, 'utf8'));
    const measuredRequests = await countMeasuredRequests(paths.raw);
    const resources = summarizeResources(paths.memory);
    const httpDuration = findMetric(summary, 'http_req_duration');
    const requests = findMetric(summary, 'http_reqs');
    const failed = findMetric(summary, 'http_req_failed');
    const checks = findMetric(summary, 'checks');
    const dropped = findMetric(summary, 'dropped_iterations');
    const durationInSeconds = durationSeconds(DURATION);
    const expectedRequests = RATE * durationInSeconds;
    const throughput = measuredRequests / durationInSeconds;
    const failedRate = Number(metricValue(failed, 'rate') ?? -1);
    const checksRate = Number(metricValue(checks, 'rate') ?? -1);
    const droppedCount = Number(metricValue(dropped, 'count') ?? -1);
    const passed =
      k6ExitCode === 0 &&
      measuredRequests >= expectedRequests &&
      Number(metricValue(requests, 'count') ?? 0) >= expectedRequests &&
      failedRate === 0 &&
      checksRate === 1 &&
      droppedCount === 0 &&
      Number(httpDuration?.avg ?? -1) <= 500 &&
      Number(httpDuration?.['p(95)'] ?? -1) <= 1000;

    const result = {
      passed,
      k6ExitCode,
      scenario,
      repetition,
      rate: RATE,
      duration: DURATION,
      warmupDuration: WARMUP_DURATION,
      measuredRequests,
      expectedRequests,
      throughput,
      metrics: { httpDuration, requests, failed, checks, dropped },
      resources,
      report: 'report.md',
      manifest: 'manifest.json',
    };
    writeFileSync(paths.result, `${JSON.stringify(result, null, 2)}\n`);
    writeReport(paths.report, {
      ...result,
      startedAt,
      k6Version: version,
    });

    process.stdout.write(
      `API ${scenario} corrida ${repetition}: ${passed ? 'PASS' : 'FAIL'}; ` +
        `${measuredRequests} solicitudes; ${throughput.toFixed(2)} op/s; ` +
        `evidencias ${runDirectory}\n`,
    );
    return passed;
  } finally {
    if (k6 && k6.exitCode === null) k6.kill('SIGTERM');
    if (api.exitCode === null) {
      const apiClosed = new Promise((resolveExit) => api.once('close', resolveExit));
      api.kill('SIGTERM');
      await apiClosed;
    }
  }
}

async function main() {
  const version = k6Version();
  mkdirSync(EVIDENCE_ROOT, { recursive: true });
  const results = [];
  for (const scenario of SCENARIOS) {
    for (let repetition = 1; repetition <= RUNS; repetition++) {
      results.push(await runOne(scenario, repetition, version));
    }
  }

  const summaryPath = join(EVIDENCE_ROOT, 'summary.json');
  writeFileSync(
    summaryPath,
    `${JSON.stringify(
      {
        completedAt: new Date().toISOString(),
        scenarios: SCENARIOS,
        runsPerScenario: RUNS,
        rate: RATE,
        duration: DURATION,
        warmupDuration: WARMUP_DURATION,
        passedRuns: results.filter(Boolean).length,
        totalRuns: results.length,
        passed: results.length > 0 && results.every(Boolean),
      },
      null,
      2,
    )}\n`,
  );

  if (!results.every(Boolean)) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(
    `Prueba API fallida: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
  process.exitCode = 1;
});
