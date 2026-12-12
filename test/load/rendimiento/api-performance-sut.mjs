import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(HERE, '../../..');
const PORT = 3310;
const emptyWorkingDirectory = mkdtempSync(
  join(tmpdir(), 'mype-performance-api-'),
);
const emptyEnvFile = join(emptyWorkingDirectory, '.env');
writeFileSync(emptyEnvFile, '', 'utf8');
process.chdir(emptyWorkingDirectory);

const inherited = {};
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
  if (process.env[key] !== undefined) inherited[key] = process.env[key];
}
for (const key of Object.keys(process.env)) delete process.env[key];
Object.assign(process.env, inherited, {
  NODE_ENV: 'test',
  PORT: String(PORT),
  DATABASE_URL:
    'postgresql://performance_test@127.0.0.1:55432/performance_test?schema=public',
  DIRECT_URL:
    'postgresql://performance_test@127.0.0.1:55432/performance_test?schema=public',
  PG_BOSS_URL:
    'postgresql://performance_test@127.0.0.1:55432/performance_test?schema=public',
  PGSSLMODE: 'disable',
  API_KEY: 'performance-test-only-key',
  JWT_SECRET: 'performance-test-only-jwt-secret-32-chars',
  CERT_BASE64: 'ZHVtbXk=',
  CERT_PASSWORD: 'performance-test-only-invalid-password',
  SOL_CREDENTIALS_ENCRYPTION_KEY:
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  ISSUER_CONFIG_ENCRYPTION_KEY:
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  DOTENV_CONFIG_PATH: emptyEnvFile,
  SUNAT_ENV: 'beta',
  SUNAT_SIRE_ENV: 'mock',
  SUNAT_SIRE_INTEGRATION_ENABLED: 'false',
  SUNAT_BILL_SERVICE_URL:
    `http://127.0.0.1:${PORT}/sunat-mock/billService`,
  SUNAT_RUC_PROVIDER: 'generic',
  MOCK_DECOLECTA: 'true',
  RUN_SUNAT_BETA_INTEGRATION: 'false',
  SUPABASE_URL: '',
  SUPABASE_KEY: '',
});

const projectRequire = createRequire(join(PROJECT_ROOT, 'package.json'));
const { NestFactory } = projectRequire('@nestjs/core');
const { AppModule } = projectRequire('./dist/appModule.js');
const { applyGlobalValidation } = projectRequire('./dist/main.js');
const { HttpExceptionFilter } = projectRequire(
  './dist/common/filters/index.js',
);

let app;
let closing = false;

async function shutdown() {
  if (closing) return;
  closing = true;
  try {
    if (app) await app.close();
  } finally {
    rmSync(emptyWorkingDirectory, { recursive: true, force: true });
  }
}

async function main() {
  app = await NestFactory.create(AppModule);
  app.useBodyParser('json', { limit: '10mb' });
  app.useBodyParser('urlencoded', { limit: '10mb', extended: true });
  app.useGlobalFilters(new HttpExceptionFilter());
  applyGlobalValidation(app);

  const serverProcess = process;
  app.getHttpAdapter()
    .getInstance()
    .get('/__benchmark/metrics', (_request, response) => {
      response.json({
        rssBytes: serverProcess.memoryUsage().rss,
        heapUsedBytes: serverProcess.memoryUsage().heapUsed,
        heapTotalBytes: serverProcess.memoryUsage().heapTotal,
        externalBytes: serverProcess.memoryUsage().external,
        ...serverProcess.cpuUsage(),
      });
    });

  await app.listen(PORT, '127.0.0.1');
  process.stdout.write(`API_PERFORMANCE_SUT_LISTENING http://127.0.0.1:${PORT}\n`);
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

main().catch(async (error) => {
  process.stderr.write(
    `No se pudo iniciar el SUT API: ${error instanceof Error ? error.stack : String(error)}\n`,
  );
  await shutdown();
  process.exitCode = 1;
});
