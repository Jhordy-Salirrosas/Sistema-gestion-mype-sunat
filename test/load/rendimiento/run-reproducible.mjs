import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  createReadStream,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, cpus, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const SUT_SCRIPT = join(HERE, 'sire-reconciliation-sut.mjs');
const K6_SCRIPT = join(HERE, 'k6-sire-reconciliation.js');
const EVIDENCE_ROOT = join(
  PROJECT_ROOT,
  'test/evidencias/RNF/Rendimiento/ejecuciones/local-controlada/sire-reconciliation',
);

const RATE = positiveInteger(process.env.RATE, 5, 'RATE');
const RECORDS = positiveInteger(process.env.RECORDS, 1000, 'RECORDS');
const DURATION = validDuration(process.env.DURATION || '10m', 'DURATION');
const WARMUP_DURATION = validDuration(
  process.env.WARMUP_DURATION || '60s',
  'WARMUP_DURATION',
);
const K6_BIN = process.env.K6_BIN || 'k6';

if (RECORDS > 10000) {
  throw new Error('RECORDS no puede superar 10000.');
}
if (RATE > 100) {
  throw new Error('RATE no puede superar 100 para este benchmark local.');
}

function positiveInteger(value, fallback, name) {
  const parsed = Number(value ?? fallback);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} debe ser un entero positivo.`);
  }
  return parsed;
}

function validDuration(value, name) {
  if (!/^\d+[sm]$/.test(value)) {
    throw new Error(`${name} debe expresarse en segundos o minutos, p. ej. 60s o 10m.`);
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

function k6Version() {
  const result = spawnSync(K6_BIN, ['version'], { encoding: 'utf8' });
  if (result.error) {
    throw new Error(
      `No se pudo ejecutar k6 (${K6_BIN}): ${result.error.message}. ` +
      'Configura K6_BIN con la ruta completa a k6.exe.',
    );
  }
  if (result.status !== 0) {
    throw new Error(`k6 version terminó con código ${result.status}.`);
  }
  return `${result.stdout}${result.stderr}`.trim();
}

function wait(ms) {
  return new Promise((resolveWait) => setTimeout(resolveWait, ms));
}

function childEnvironment(overrides = {}) {
  const environment = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
    if (process.env[key] !== undefined) environment[key] = process.env[key];
  }
  return { ...environment, ...overrides };
}

async function waitForSut(child, logPath) {
  return new Promise((resolveReady, rejectReady) => {
    let outputBuffer = '';
    const timeout = setTimeout(() => {
      rejectReady(new Error(`Tiempo agotado esperando el SUT. Revisa ${logPath}.`));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      appendFileSync(logPath, text);
      outputBuffer += text;
      const match = outputBuffer.match(
        /BENCHMARK_SUT_LISTENING (http:\/\/127\.0\.0\.1:\d+)/,
      );
      if (match) {
        clearTimeout(timeout);
        resolveReady(match[1]);
      }
    });
    child.stderr.on('data', (chunk) => appendFileSync(logPath, chunk));
    child.once('error', (error) => {
      clearTimeout(timeout);
      rejectReady(error);
    });
    child.once('exit', (code) => {
      if (code !== null) {
        clearTimeout(timeout);
        rejectReady(new Error(`El SUT terminó antes de iniciar (código ${code}).`));
      }
    });
  });
}

async function requestJson(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  if (!response.ok) {
    throw new Error(`GET ${route} respondió ${response.status}.`);
  }
  return response.json();
}

function metricCsvRow(timestamp, elapsedSeconds, metrics) {
  return [
    timestamp,
    elapsedSeconds.toFixed(3),
    metrics.rssBytes,
    metrics.heapUsedBytes,
    metrics.heapTotalBytes,
    metrics.externalBytes,
    metrics.cpuUserMicros,
    metrics.cpuSystemMicros,
  ].join(',');
}

async function sampleMetrics(baseUrl, csvPath, elapsedSeconds) {
  const metrics = await requestJson(baseUrl, '/metrics');
  appendFileSync(
    csvPath,
    `${metricCsvRow(new Date().toISOString(), elapsedSeconds, metrics)}\n`,
  );
}

async function summarizeMeasuredRequests(rawPath) {
  const lines = createInterface({
    input: createReadStream(rawPath),
    crlfDelay: Infinity,
  });
  let count = 0;
  let lineNumber = 0;
  let firstTimestamp = null;
  let lastTimestamp = null;

  for await (const line of lines) {
    lineNumber++;
    let point;
    try {
      point = JSON.parse(line);
    } catch (error) {
      throw new Error(
        `No se pudo interpretar k6-raw.json en la línea ${lineNumber}: ${error.message}`,
      );
    }

    if (
      point.type !== 'Point' ||
      point.metric !== 'http_reqs' ||
      point.data?.tags?.phase !== 'measured'
    ) {
      continue;
    }

    const timestamp = Date.parse(point.data.time);
    if (!Number.isFinite(timestamp)) {
      throw new Error('k6-raw.json contiene una solicitud sin timestamp válido.');
    }
    count++;
    firstTimestamp = firstTimestamp === null
      ? timestamp
      : Math.min(firstTimestamp, timestamp);
    lastTimestamp = lastTimestamp === null
      ? timestamp
      : Math.max(lastTimestamp, timestamp);
  }

  if (count === 0 || firstTimestamp === null || lastTimestamp === null) {
    throw new Error('k6-raw.json no contiene solicitudes medidas.');
  }

  return {
    count,
    firstRequestAt: new Date(firstTimestamp).toISOString(),
    lastRequestAt: new Date(lastTimestamp).toISOString(),
    firstToLastSeconds: (lastTimestamp - firstTimestamp) / 1000,
  };
}

function summarizeResourceSamples(csvPath) {
  const rows = readFileSync(csvPath, 'utf8')
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(','));
  const samples = rows.map((row) => ({
    elapsedSeconds: Number(row[1]),
    rssBytes: Number(row[2]),
    heapUsedBytes: Number(row[3]),
    cpuUserMicros: Number(row[6]),
    cpuSystemMicros: Number(row[7]),
  }));
  if (samples.length < 2) {
    throw new Error('No hay suficientes muestras para resumir recursos del SUT.');
  }

  const summarize = (key) => {
    const values = samples.map((sample) => sample[key]);
    return {
      initial: values[0],
      average: values.reduce((total, value) => total + value, 0) / values.length,
      peak: Math.max(...values),
      final: values[values.length - 1],
    };
  };
  const first = samples[0];
  const last = samples[samples.length - 1];
  const elapsedSeconds = last.elapsedSeconds - first.elapsedSeconds;
  if (elapsedSeconds <= 0) {
    throw new Error('La duración del muestreo de recursos no es válida.');
  }

  const cpuMicros =
    last.cpuUserMicros +
    last.cpuSystemMicros -
    first.cpuUserMicros -
    first.cpuSystemMicros;

  return {
    sampleCount: samples.length,
    elapsedSeconds,
    rssBytes: summarize('rssBytes'),
    heapUsedBytes: summarize('heapUsedBytes'),
    cpuPercentOfOneCore: (cpuMicros / 1_000_000 / elapsedSeconds) * 100,
  };
}

function mebibytes(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2);
}

function findMeasuredMetric(summary, name) {
  const match = Object.entries(summary.metrics ?? {}).find(
    ([key]) =>
      key.startsWith(`${name}{`) &&
      key.includes('phase:measured'),
  );
  return match?.[1] ?? summary.metrics?.[name] ?? null;
}

function reportValue(metric, key, digits = 2) {
  const value = metric?.values?.[key] ??
    metric?.[key] ??
    (key === 'rate' ? metric?.value : undefined) ??
    (key === 'count' ? metric?.count : undefined);
  return Number.isFinite(value) ? value.toFixed(digits) : 'no disponible';
}

function writeReport(path, details) {
  const lines = [
    '# Benchmark reproducible de conciliación SIRE',
    '',
    `- **Resultado de esta corrida:** ${details.passed ? 'PASS' : 'FAIL'}`,
    `- **Alcance:** ${details.metadata.scope}; no incluye NestJS, PostgreSQL, SUNAT Beta ni XML/PLE.`,
    `- **Fecha UTC:** ${details.startedAt}`,
    `- **Tasa objetivo:** ${details.rate} operaciones/s`,
    `- **Duración medida:** ${details.duration}`,
    `- **Calentamiento:** ${details.warmupDuration}`,
    `- **Registros por lado:** ${details.records}`,
    `- **SHA-256 del dataset:** \`${details.metadata.datasetSha256}\``,
    `- **k6:** ${details.k6Version}`,
    `- **Node.js:** ${process.version}`,
    '',
    '| Métrica medida | Resultado | Umbral |',
    '|---|---:|---:|',
    `| Latencia HTTP promedio | ${reportValue(details.httpDuration, 'avg')} ms | <= 500 ms |`,
    `| Latencia HTTP P95 | ${reportValue(details.httpDuration, 'p(95)')} ms | <= 1.000 ms |`,
    `| Throughput HTTP | ${details.throughputOpsPerSecond.toFixed(2)} op/s | >= ${details.rate} op/s |`,
    `| Solicitudes medidas | ${details.measuredRequests.count} | >= ${details.expectedRequests} |`,
    `| Ventana entre primera y última solicitud | ${details.measuredRequests.firstToLastSeconds.toFixed(3)} s | ${details.durationSeconds} s (±2 s) |`,
    `| Procesamiento de la regla promedio | ${reportValue(details.processing, 'avg')} ms | <= 500 ms |`,
    `| Procesamiento de la regla P95 | ${reportValue(details.processing, 'p(95)')} ms | <= 1.000 ms |`,
    `| Solicitudes fallidas | ${reportValue(details.failedRequests, 'rate', 4)} | 0 |`,
    `| Iteraciones descartadas | ${reportValue(details.droppedIterations, 'count', 0)} | 0 |`,
    `| Checks aprobados | ${reportValue(details.checks, 'rate', 4)} | 100 % |`,
    `| RSS promedio / pico del SUT | ${mebibytes(details.resources.rssBytes.average)} / ${mebibytes(details.resources.rssBytes.peak)} MiB | Informativo |`,
    `| Heap usado promedio / pico del SUT | ${mebibytes(details.resources.heapUsedBytes.average)} / ${mebibytes(details.resources.heapUsedBytes.peak)} MiB | Informativo |`,
    `| CPU del proceso Node | ${details.resources.cpuPercentOfOneCore.toFixed(2)} % de un núcleo | Informativo |`,
    '',
    '## Evidencia y limitaciones',
    '',
    '- `k6-summary.json`: resumen de k6 y thresholds.',
    '- `k6-raw.json`: puntos de métricas exportados por k6.',
    '- `node-memory.csv`: muestreo de memoria y CPU del SUT local.',
    '- `node-metrics-summary.json`: resumen de RSS, heap usado y CPU calculado desde el CSV.',
    '- El throughput se calcula con las solicitudes medidas y la duración configurada del escenario; `http_reqs.rate` de k6 incluye también el calentamiento.',
    '- `sut.log`, `k6.stdout.log` y `k6.stderr.log`: logs de la ejecución.',
    '- Esta es una medición aislada de la regla real `ReconciliationMatcherRule` compilada desde `dist/`.',
    '- No representa la ruta HTTP de NestJS, persistencia Prisma/PostgreSQL, firma XML, PLE ni conexión real con Beta.',
    '- Un PASS aquí no demuestra por sí solo el cumplimiento integral del Project Charter.',
    '',
  ];
  writeFileSync(path, lines.join('\n'), 'utf8');
}

async function main() {
  const version = k6Version();
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const runDirectory = join(EVIDENCE_ROOT, `corrida-${runId}`);
  const directories = {
    logs: join(runDirectory, 'logs'),
    json: join(runDirectory, 'json'),
    csv: join(runDirectory, 'csv'),
    ambiente: join(runDirectory, 'ambiente'),
  };
  for (const directory of Object.values(directories)) {
    mkdirSync(directory, { recursive: true });
  }

  const paths = {
    manifest: join(directories.ambiente, 'manifest.json'),
    summary: join(directories.json, 'k6-summary.json'),
    raw: join(directories.json, 'k6-raw.json'),
    result: join(directories.json, 'result.json'),
    metricsSummary: join(directories.json, 'node-metrics-summary.json'),
    sutLog: join(directories.logs, 'sut.log'),
    k6Stdout: join(directories.logs, 'k6.stdout.log'),
    k6Stderr: join(directories.logs, 'k6.stderr.log'),
    memory: join(directories.csv, 'node-memory.csv'),
    report: join(runDirectory, 'report.md'),
  };
  writeFileSync(
    paths.memory,
    'timestamp_utc,elapsed_seconds,rss_bytes,heap_used_bytes,heap_total_bytes,external_bytes,cpu_user_micros,cpu_system_micros\n',
    'utf8',
  );
  for (const logPath of [paths.sutLog, paths.k6Stdout, paths.k6Stderr]) {
    writeFileSync(logPath, '', 'utf8');
  }

  const sut = spawn(
    process.execPath,
    [SUT_SCRIPT],
    {
      cwd: PROJECT_ROOT,
      env: {
        ...childEnvironment(),
        PORT: '0',
        RECORDS: String(RECORDS),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  let k6 = null;
  let baseUrl = null;
  let k6ExitCode = null;
  const startedAt = new Date().toISOString();
  const monotonicStart = process.hrtime.bigint();

  try {
    baseUrl = await waitForSut(sut, paths.sutLog);
    const metadata = await requestJson(baseUrl, '/metadata');
    const expectedHash = metadata.datasetSha256;

    const manifest = {
      startedAt,
      profile: 'local-controlled-isolated-sire-reconciliation',
      baseUrl,
      rate: RATE,
      duration: DURATION,
      warmupDuration: WARMUP_DURATION,
      records: RECORDS,
      metadata,
      k6Executable: K6_BIN,
      k6Version: version,
      nodeVersion: process.version,
      platform: process.platform,
      architecture: process.arch,
      cpuCount: availableParallelism(),
      cpuModel: cpus()[0]?.model ?? 'unknown',
      totalMemoryBytes: totalmem(),
      sourceSha256: {
        matcher: sha256File(join(PROJECT_ROOT, 'src/modules/sire/domain/rules/reconciliationMatcherRule.ts')),
        compiledMatcher: sha256File(join(PROJECT_ROOT, 'dist/modules/sire/domain/rules/reconciliationMatcherRule.js')),
        k6Script: sha256File(K6_SCRIPT),
        sutScript: sha256File(SUT_SCRIPT),
        runnerScript: sha256File(fileURLToPath(import.meta.url)),
      },
      secretsRecorded: false,
    };
    if (!expectedHash) {
      throw new Error('El SUT no informó el checksum del dataset.');
    }
    writeFileSync(paths.manifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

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
          BASE_URL: baseUrl,
          RATE: String(RATE),
          DURATION,
          WARMUP_DURATION,
          RECORDS: String(RECORDS),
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

    await sampleMetrics(baseUrl, paths.memory, 0);
    while (k6.exitCode === null) {
      await wait(1000);
      const elapsed =
        Number(process.hrtime.bigint() - monotonicStart) / 1_000_000_000;
      await sampleMetrics(baseUrl, paths.memory, elapsed);
    }
    k6ExitCode = await k6Exit;
    await sampleMetrics(
      baseUrl,
      paths.memory,
      Number(process.hrtime.bigint() - monotonicStart) / 1_000_000_000,
    );

    const summary = JSON.parse(readFileSync(paths.summary, 'utf8'));
    const httpDuration = findMeasuredMetric(summary, 'http_req_duration');
    const httpRequests = findMeasuredMetric(summary, 'http_reqs');
    const processing = findMeasuredMetric(summary, 'server_processing_ms');
    const failedRequests = findMeasuredMetric(summary, 'http_req_failed');
    const droppedIterations = findMeasuredMetric(summary, 'dropped_iterations');
    const checks = findMeasuredMetric(summary, 'checks');
    const measuredRequests = await summarizeMeasuredRequests(paths.raw);
    const resources = summarizeResourceSamples(paths.memory);
    const durationInSeconds = durationSeconds(DURATION);
    const expectedRequests = RATE * durationInSeconds;
    const throughputOpsPerSecond =
      measuredRequests.count / durationInSeconds;
    const httpThresholdsPassed = Object.values(
      httpDuration?.thresholds ?? {},
    ).length > 0 && Object.values(httpDuration.thresholds).every(
      (crossed) => crossed === false,
    );
    const processingThresholdsPassed = Object.values(
      processing?.thresholds ?? {},
    ).length > 0 && Object.values(processing.thresholds).every(
      (crossed) => crossed === false,
    );
    const measuredWindowPassed =
      Math.abs(measuredRequests.firstToLastSeconds - durationInSeconds) <= 2;
    const passed =
      k6ExitCode === 0 &&
      httpDuration !== null &&
      processing !== null &&
      httpThresholdsPassed &&
      processingThresholdsPassed &&
      throughputOpsPerSecond >= RATE &&
      measuredRequests.count >= expectedRequests &&
      Number(httpRequests?.count ?? httpRequests?.values?.count ?? 0) ===
        measuredRequests.count &&
      measuredWindowPassed &&
      Number(failedRequests?.value ?? failedRequests?.values?.rate) === 0 &&
      Number(droppedIterations?.count ?? droppedIterations?.values?.count ?? 0) ===
        0 &&
      Number(checks?.value ?? checks?.values?.rate) === 1;

    writeReport(paths.report, {
      passed,
      startedAt,
      rate: RATE,
      duration: DURATION,
      warmupDuration: WARMUP_DURATION,
      records: RECORDS,
      metadata,
      k6Version: version,
      httpDuration,
      httpRequests,
      throughputOpsPerSecond,
      measuredRequests,
      expectedRequests,
      durationSeconds: durationInSeconds,
      processing,
      failedRequests,
      droppedIterations,
      checks,
      resources,
    });

    writeFileSync(
      paths.metricsSummary,
      `${JSON.stringify(resources, null, 2)}\n`,
      'utf8',
    );

    writeFileSync(
      paths.result,
      `${JSON.stringify(
        {
          passed,
          k6ExitCode,
          thresholds: summary.metrics,
          measuredRequests,
          expectedRequests,
          measuredDurationSeconds: durationInSeconds,
          throughputOpsPerSecond,
          resourceSummary: resources,
          report: 'report.md',
          manifest: 'manifest.json',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    process.stdout.write(
      `Rendimiento SIRE aislado: ${passed ? 'PASS' : 'FAIL'}\n` +
      `Evidencias: ${runDirectory}\n`,
    );
    if (!passed) process.exitCode = 1;
  } finally {
    if (k6 && k6.exitCode === null) k6.kill('SIGTERM');
    if (sut.exitCode === null) {
      const sutClosed = new Promise((resolveExit) => sut.once('close', resolveExit));
      sut.kill('SIGTERM');
      await sutClosed;
    }
  }
}

main().catch((error) => {
  process.stderr.write(
    `Benchmark fallido: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
