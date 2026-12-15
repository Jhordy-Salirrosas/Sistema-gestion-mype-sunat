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
import { mkdirSync, openSync, closeSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const backend = resolve(process.env.BACKEND_DIR || process.cwd());
const logDir = resolve(process.env.LOG_DIR || join(backend, '.cache/escalabilidad/logs'));
const pidDir = join(logDir, 'pids');
const port = process.env.PORT || '3201';
mkdirSync(logDir, { recursive: true });
mkdirSync(pidDir, { recursive: true });

const out = openSync(join(logDir, `backend-${port}.out.log`), 'a');
const err = openSync(join(logDir, `backend-${port}.err.log`), 'a');
const child = spawn(process.execPath, ['dist/main.js'], {
  cwd: backend,
  detached: true,
  stdio: ['ignore', out, err],
  env: { ...process.env, PORT: port },
});
child.unref();
writeFileSync(join(pidDir, `backend-${port}.pid`), String(child.pid));
closeSync(out);
closeSync(err);
console.log(`started ${port} pid=${child.pid}`);
