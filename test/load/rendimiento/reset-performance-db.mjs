import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const COMPOSE_FILE = join(HERE, 'compose.performance-test.yml');
const COMPOSE_PROJECT = 'mype-performance-test';
const COMPOSE_CLI = join(
  process.env.ProgramFiles ?? 'C:/Program Files',
  'Docker/cli-plugins/docker-compose.exe',
);
const EXTERNAL_DATABASE_URL = process.env.TEST_DATABASE_URL?.trim() || '';
const DATABASE_URL =
  EXTERNAL_DATABASE_URL ||
  'postgresql://performance_test@127.0.0.1:55432/performance_test?schema=public';
const EVIDENCE_DIRECTORY = join(
  PROJECT_ROOT,
  'test/evidencias/rendimiento/ambiente',
);
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const logPath = join(EVIDENCE_DIRECTORY, `db-reset-${timestamp}.log`);
const emptyEnvDirectory = mkdtempSync(
  join(tmpdir(), 'mype-performance-empty-env-'),
);
const emptyEnvPath = join(emptyEnvDirectory, '.env');

function childEnvironment() {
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

  return {
    ...environment,
    DOTENV_CONFIG_PATH: emptyEnvPath,
    DATABASE_URL,
    DIRECT_URL: DATABASE_URL,
    TEST_DATABASE_URL: DATABASE_URL,
    PGSSLMODE: 'disable',
    NODE_ENV: 'test',
    PORT: '3310',
    SUPABASE_URL: '',
    SUPABASE_KEY: '',
    API_KEY: 'performance-test-only-key',
    JWT_SECRET: 'performance-test-only-jwt-secret-32-chars',
    SOL_CREDENTIALS_ENCRYPTION_KEY:
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    SUNAT_ENV: 'beta',
    SUNAT_SIRE_ENV: 'mock',
    SUNAT_SIRE_INTEGRATION_ENABLED: 'false',
    RUN_SUNAT_BETA_INTEGRATION: 'false',
    SUNAT_BILL_SERVICE_URL:
      'http://127.0.0.1:3310/api/v1/mocks/sunat/billService',
    SIRE_STORAGE_LOCAL_DIR: join(tmpdir(), 'mype-performance-sire-storage'),
  };
}

function redactOutput(output) {
  return output.replace(
    /(^|\n)([^\r\n]*pass(?:word)?\s*:\s*)[^\r\n]*/gi,
    '$1$2[REDACTED]',
  );
}

function run(command, args, environment, options = {}) {
  const result = spawnSync(command, args, {
    cwd: PROJECT_ROOT,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  const output = redactOutput(`${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (output) appendFileSync(logPath, output);
  if (result.error) {
    throw new Error(`${command} failed: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${command} exited with code ${result.status}. See ${logPath}.`);
  }
  return output;
}

async function main() {
  mkdirSync(EVIDENCE_DIRECTORY, { recursive: true });
  writeFileSync(
    emptyEnvPath,
    '',
    'utf8',
  );
  writeFileSync(
    logPath,
    `Test database reset started ${new Date().toISOString()}\n`,
    'utf8',
  );

  const environment = childEnvironment();
  const compose = [
    '--project-name',
    COMPOSE_PROJECT,
    '--file',
    COMPOSE_FILE,
  ];

  try {
    if (!EXTERNAL_DATABASE_URL) {
      run('docker', ['info', '--format', '{{.ServerVersion}}'], environment);
      run(COMPOSE_CLI, [...compose, 'down', '--remove-orphans'], environment);
      run(
        COMPOSE_CLI,
        [...compose, 'up', '--detach', '--wait', '--wait-timeout', '120'],
        environment,
      );
    }

    const prismaCli = join(PROJECT_ROOT, 'node_modules/prisma/build/index.js');
    const tsxCli = join(PROJECT_ROOT, 'node_modules/tsx/dist/cli.mjs');
    run(process.execPath, [prismaCli, 'generate'], environment);
    run(process.execPath, [prismaCli, 'migrate', 'deploy'], environment);
    run(process.execPath, [tsxCli, join(PROJECT_ROOT, 'prisma/seed.ts')], environment);
    run(
      process.execPath,
      [tsxCli, join(HERE, 'seed-performance-fixtures.ts')],
      environment,
    );

    if (!EXTERNAL_DATABASE_URL) {
      run(
        COMPOSE_CLI,
        [
          ...compose,
          'exec',
          '--no-TTY',
          'database',
          'psql',
          '-U',
          'performance_test',
          '-d',
          'performance_test',
          '-c',
          'SELECT current_database() AS database, COUNT(*) AS tables FROM information_schema.tables WHERE table_schema = \'public\';',
        ],
        environment,
      );
    }

    process.stdout.write(
      (EXTERNAL_DATABASE_URL
        ? 'PostgreSQL externo de pruebas preparado (TEST_DATABASE_URL).\n'
        : 'PostgreSQL de pruebas recreado: PostgreSQL 16, loopback:55432, sin volumen persistente.\n') +
        'Migraciones aplicadas y seed base finalizado; el log de seed tiene contraseñas redactadas.\n' +
        `Evidencia de preparación: ${logPath}\n`,
    );
  } finally {
    rmSync(emptyEnvDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(
    `No se pudo preparar la base de pruebas: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
