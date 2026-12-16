/**
 * Ejecuta las suites de pruebas funcionales o de integración caso por caso y
 * deja las evidencias separadas en JSON y LOG, por módulo.
 *
 * Uso:
 *   node test/evidencias/ejecutar-evidencias-pruebas.mjs functional
 *   node test/evidencias/ejecutar-evidencias-pruebas.mjs integration
 *
 * Requiere TEST_DATABASE_URL (PostgreSQL de pruebas). Sin esa variable las
 * suites se omiten y el resumen lo refleja como "omitida".
 *
 * Estructura de salida:
 *   test/evidencias/functional/customs/logs/<CASO>.log
 *   test/evidencias/functional/customs/json/<CASO>.json
 *   test/evidencias/functional/resumen-ejecucion.json
 * (idéntico para integration, cuya carpeta es test/evidencias/integracion)
 */
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');

const modo = (process.argv[2] ?? 'functional').toLowerCase();
const config = {
  functional: {
    specs: 'test/functional',
    pruebas: 'test/evidencias/functional',
    jestConfig: './test/jest-functional.json',
  },
  integration: {
    specs: 'test/integration',
    pruebas: 'test/evidencias/integracion',
    jestConfig: './test/jest-integration.json',
  },
}[modo];

if (!config) {
  console.error('Modo inválido. Use "functional" o "integration".');
  process.exit(1);
}

const modules = ['customs', 'inventory', 'accounting'];
const resumen = {
  modo,
  fecha: new Date().toISOString(),
  baseDeDatos: process.env.TEST_DATABASE_URL ? 'definida' : 'ausente',
  casos: [],
};

function specsDe(modulo) {
  const dir = resolve(REPO_ROOT, config.specs, modulo);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.spec.ts'))
    .filter((f) => (modo === 'integration' ? f.startsWith('CI-') : true))
    .sort();
}

for (const modulo of modules) {
  const baseEvidencia = resolve(REPO_ROOT, config.pruebas, modulo);
  mkdirSync(join(baseEvidencia, 'logs'), { recursive: true });
  mkdirSync(join(baseEvidencia, 'json'), { recursive: true });

  for (const spec of specsDe(modulo)) {
    const caso = spec.replace(/\.spec\.ts$/, '');
    const jsonPath = join(baseEvidencia, 'json', `${caso}.json`);
    const logPath = join(baseEvidencia, 'logs', `${caso}.log`);
    const args = ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js'];
    if (config.jestConfig) args.push('--config', config.jestConfig);
    args.push('--runInBand', '--forceExit', `${config.specs}/${modulo}/${spec}`);
    args.push('--json', `--outputFile=${jsonPath}`);

    console.log(`\n=== ${modo}/${modulo}/${caso} ===`);
    const inicio = Date.now();
    // Sin pipes: el hijo escribe directo al archivo de log (stdio heredado).
    // En entornos con sandbox, capturar la salida por pipe puede fallar con EPERM.
    const logFd = openSync(logPath, 'w');
    let res;
    try {
      res = spawnSync(process.execPath, args, {
        cwd: REPO_ROOT,
        timeout: 20 * 60 * 1000,
        env: process.env,
        stdio: ['ignore', logFd, logFd],
      });
    } finally {
      closeSync(logFd);
    }
    const duracion = ((Date.now() - inicio) / 1000).toFixed(1);

    let pruebas = 0;
    let aprobadas = 0;
    let omitidas = 0;
    let fallidas = 0;
    let estado = res.status === 0 ? 'APROBADO' : 'FALLIDO';

    if (existsSync(jsonPath)) {
      try {
        const data = JSON.parse(readFileSync(jsonPath, 'utf8'));
        pruebas = data.numTotalTests ?? 0;
        aprobadas = data.numPassedTests ?? 0;
        fallidas = data.numFailedTests ?? 0;
        omitidas = (data.numPendingTests ?? 0) + (data.numTodoTests ?? 0);
        if (aprobadas === 0 && omitidas > 0) estado = 'OMITIDA';
      } catch {
        estado = 'SIN_JSON';
      }
    } else {
      estado = 'SIN_JSON';
    }

    resumen.casos.push({
      modulo,
      caso,
      estado,
      pruebas,
      aprobadas,
      fallidas,
      omitidas,
      duracionSegundos: Number(duracion),
      json: `${config.pruebas}/${modulo}/json/${caso}.json`,
      log: `${config.pruebas}/${modulo}/logs/${caso}.log`,
    });
    console.log(`${estado} · ${aprobadas}/${pruebas} pruebas · ${duracion}s`);
  }
}

const destino = resolve(REPO_ROOT, config.pruebas, 'resumen-ejecucion.json');
writeFileSync(destino, JSON.stringify(resumen, null, 2), 'utf8');

const total = resumen.casos.reduce((acc, c) => acc + c.pruebas, 0);
const ok = resumen.casos.reduce((acc, c) => acc + c.aprobadas, 0);
console.log(`\nResumen: ${ok}/${total} pruebas aprobadas en ${resumen.casos.length} casos.`);
console.log(`Resumen escrito en ${destino}`);



