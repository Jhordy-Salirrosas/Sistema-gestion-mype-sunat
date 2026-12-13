import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const RUNNER = join(PROJECT_ROOT, 'test/load/rendimiento/run-reproducible.mjs');
const EVIDENCE_ROOT = join(
  PROJECT_ROOT,
  'test/evidencias/RNF/Rendimiento/ejecuciones/local-controlada/sire-reconciliation',
);
const SUMMARY_PATH = join(
  PROJECT_ROOT,
  'test/evidencias/RNF/Rendimiento/resumen/sire-rule.json',
);
const RUNS = Number(process.env.RUNS ?? 3);

if (!Number.isInteger(RUNS) || RUNS < 1 || RUNS > 10) {
  throw new Error('RUNS debe ser un entero entre 1 y 10.');
}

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
  'RATE',
  'RECORDS',
  'DURATION',
  'WARMUP_DURATION',
  'K6_BIN',
]) {
  if (process.env[key] !== undefined) {
    childEnvironment[key] = process.env[key];
  }
}

mkdirSync(EVIDENCE_ROOT, { recursive: true });
mkdirSync(dirname(SUMMARY_PATH), { recursive: true });

const results = [];
for (let index = 1; index <= RUNS; index += 1) {
  const execution = spawnSync(process.execPath, [RUNNER], {
    cwd: PROJECT_ROOT,
    env: childEnvironment,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const output = `${execution.stdout ?? ''}${execution.stderr ?? ''}`;
  process.stdout.write(output);

  if (execution.error) {
    results.push({
      run: index,
      passed: false,
      error: execution.error.message,
    });
    continue;
  }

  const evidenceMatch = output.match(/Evidencias:\s*(.+)/);
  const evidenceDirectory = evidenceMatch?.[1]?.trim();
  if (!evidenceDirectory) {
    results.push({
      run: index,
      passed: false,
      exitCode: execution.status,
      error: 'El runner no informó el directorio de evidencias.',
    });
    continue;
  }

  const resultPath = join(evidenceDirectory, 'json/result.json');
  const runResult = JSON.parse(readFileSync(resultPath, 'utf8'));
  results.push({
    run: index,
    passed: execution.status === 0 && runResult.passed === true,
    evidenceDirectory: resolve(evidenceDirectory),
    throughputOpsPerSecond: runResult.throughputOpsPerSecond,
    measuredRequests: runResult.measuredRequests?.count,
    resourceSummary: runResult.resourceSummary,
  });
}

const summary = {
  completedAt: new Date().toISOString(),
  runs: RUNS,
  passedRuns: results.filter((result) => result.passed).length,
  totalRuns: results.length,
  passed: results.length === RUNS && results.every((result) => result.passed),
  results,
};
writeFileSync(SUMMARY_PATH, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

if (!summary.passed) process.exitCode = 1;
