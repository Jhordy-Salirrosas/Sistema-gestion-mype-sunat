import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const JEST_CLI = join(PROJECT_ROOT, 'node_modules/jest/bin/jest.js');
const EVIDENCE_ROOT = join(
  PROJECT_ROOT,
  'test/evidencias/RNF/Rendimiento/ejecuciones/resiliencia',
);
const RUNS = Number(process.env.RUNS ?? 3);
const SPECS = [
  'test/chaos/circuitBreakerChaos.spec.ts',
  'test/chaos/circuitBreakerRecovery.spec.ts',
];
const SOURCE_FILES = [
  ...SPECS,
  'test/chaos/circuitBreakerSupport.ts',
  'src/modules/resilience/infrastructure/circuitBreaker/circuitBreaker.ts',
];

if (!Number.isInteger(RUNS) || RUNS < 1 || RUNS > 10) {
  throw new Error('RUNS debe ser un entero entre 1 y 10.');
}

function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function runId(index) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `corrida-${String(index).padStart(2, '0')}-${timestamp}`;
}

function execute(index) {
  const startedAt = new Date().toISOString();
  const directory = join(EVIDENCE_ROOT, runId(index));
  const logsDirectory = join(directory, 'logs');
  const jsonDirectory = join(directory, 'json');
  const ambienteDirectory = join(directory, 'ambiente');
  for (const path of [logsDirectory, jsonDirectory, ambienteDirectory]) {
    mkdirSync(path, { recursive: true });
  }

  const resultPath = join(jsonDirectory, 'jest-results.json');
  const logPath = join(logsDirectory, 'jest.log');
  const args = [
    '--experimental-vm-modules',
    JEST_CLI,
    '--runInBand',
    ...SPECS,
    '--json',
    `--outputFile=${resultPath}`,
  ];
  const childEnvironment = {};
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
    if (process.env[key] !== undefined) {
      childEnvironment[key] = process.env[key];
    }
  }
  const result = spawnSync(process.execPath, args, {
    cwd: PROJECT_ROOT,
    env: childEnvironment,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  writeFileSync(logPath, output, 'utf8');

  if (result.error) {
    throw new Error(`Jest no pudo ejecutarse: ${result.error.message}`);
  }

  const jestResult = JSON.parse(readFileSync(resultPath, 'utf8'));
  const passed = result.status === 0 && jestResult.success === true;
  const manifest = {
    startedAt,
    case: 'MTTD/MTTR del circuit breaker con reloj virtual',
    run: index,
    nodeVersion: process.version,
    platform: process.platform,
    expectedLimitsMs: { mttd: 5000, mttr: 60000 },
    measurement: 'Virtual clock; validates deterministic state transitions, not real external-service timing.',
    sourceSha256: Object.fromEntries(
      SOURCE_FILES.map((source) => [
        source,
        sha256File(join(PROJECT_ROOT, source)),
      ]),
    ),
    passed,
    jestExitCode: result.status,
  };
  writeFileSync(
    join(ambienteDirectory, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    join(jsonDirectory, 'result.json'),
    `${JSON.stringify(
      {
        passed,
        numTotalTests: jestResult.numTotalTests,
        numPassedTests: jestResult.numPassedTests,
        numFailedTests: jestResult.numFailedTests,
        testResults: jestResult.testResults,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  process.stdout.write(
    `Resiliencia corrida ${index}: ${passed ? 'PASS' : 'FAIL'}; evidencia: ${directory}\n`,
  );
  return passed;
}

mkdirSync(EVIDENCE_ROOT, { recursive: true });
const results = [];
for (let index = 1; index <= RUNS; index += 1) {
  results.push(execute(index));
}

const summaryDirectory = join(
  PROJECT_ROOT,
  'test/evidencias/RNF/Rendimiento/resumen',
);
mkdirSync(summaryDirectory, { recursive: true });
writeFileSync(
  join(summaryDirectory, 'resiliencia.json'),
  `${JSON.stringify(
    {
      completedAt: new Date().toISOString(),
      runs: RUNS,
      passedRuns: results.filter(Boolean).length,
      totalRuns: results.length,
      passed: results.length > 0 && results.every(Boolean),
      limitation: 'The MTTD/MTTR specs use a virtual clock and do not measure a real integration outage.',
    },
    null,
    2,
  )}\n`,
  'utf8',
);

if (results.some((passed) => !passed)) {
  process.exitCode = 1;
}
