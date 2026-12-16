#!/usr/bin/env node
/**
 * Lanza una instancia del backend compilado en segundo plano para las pruebas
 * de escalabilidad de Compras y Ventas.
 *
 * Requiere ejecutarse desde la raíz del backend, con `npm run build` ya hecho.
 * Hereda las variables de entorno del proceso (DATABASE_URL local, JWT_SECRET,
 * SUNAT_* desactivado, etc.).
 *
 * Uso: $env:PORT="3201"; node test/load/compras-ventas/start-instance.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const backend = resolve(process.env.BACKEND_DIR || process.cwd());
const logDir = resolve(process.env.LOG_DIR || join(backend, '.cache/escalabilidad/logs'));
const pidDir = join(logDir, 'pids');
const port = process.env.PORT || '3201';
const supervisor = join(dirname(fileURLToPath(import.meta.url)), 'supervise-instance.mjs');
const pidFile = join(pidDir, `backend-${port}.pid`);
mkdirSync(logDir, { recursive: true });
mkdirSync(pidDir, { recursive: true });
rmSync(pidFile, { force: true });
const parent = spawn(process.execPath, [supervisor], {
  cwd: backend,
  detached: true,
  stdio: 'ignore',
  env: { ...process.env, PORT: port },
});
parent.unref();
for (let i = 0; i < 100; i += 1) {
  if (existsSync(pidFile)) break;
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 30));
}
const pid = existsSync(pidFile) ? readFileSync(pidFile, 'utf8').trim() : `supervisor=${parent.pid}`;
console.log(`started ${port} pid=${pid}`);
