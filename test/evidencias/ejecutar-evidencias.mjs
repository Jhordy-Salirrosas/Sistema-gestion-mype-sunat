import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const pasos = [
  {
    nombre: 'unitaria',
    script: 'test:evidencias:unitaria',
    json: 'test/evidencias/unitaria/resultados.json',
  },
  {
    nombre: 'integracion',
    script: 'test:evidencias:integracion',
    json: 'test/evidencias/integracion/resultados.json',
  },
  {
    nombre: 'e2e',
    script: 'test:evidencias:e2e',
    json: 'test/evidencias/e2e/resultados.json',
  },
  {
    nombre: 'blackbox',
    script: 'test:evidencias:blackbox',
    json: 'test/evidencias/blackbox/resultados.json',
  },
];

let huboFallo = false;
for (const paso of pasos) {
  console.log(`\n=== Ejecutando ${paso.nombre} (npm run ${paso.script}) ===`);
  const res = spawnSync(npmBin, ['run', paso.script], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    huboFallo = true;
  }
  if (!existsSync(resolve(REPO_ROOT, paso.json))) {
    console.error(`No se generó ${paso.json}`);
    process.exitCode = 1;
  }
}

console.log('\n=== Generando tabulación desde los JSON ===');
const tab = spawnSync(process.execPath, ['test/evidencias/generar-tabulacion.mjs'], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
});
if (tab.status !== 0) {
  process.exitCode = 1;
} else if (huboFallo) {
  console.log('\nAl menos una suite reportó pruebas fallidas; consulte test/evidencias/tabulacion.md.');
}
