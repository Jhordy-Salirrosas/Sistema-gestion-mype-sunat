#!/usr/bin/env node
/**
 * Supervisor de una instancia del backend para las pruebas de carga.
 * Mantiene el proceso hijo vivo, captura su código de salida y registra
 * muestras de memoria. Solo se usa en el arnés local, no en producción.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, openSync, closeSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const backend = resolve(process.env.BACKEND_DIR || process.cwd());
const logDir = resolve(process.env.LOG_DIR || join(backend, '.cache/escalabilidad/logs'));
const pidDir = join(logDir, 'pids');
const port = process.env.PORT || '3201';
mkdirSync(logDir, { recursive: true });
mkdirSync(pidDir, { recursive: true });

const out = openSync(join(logDir, `backend-${port}.out.log`), 'a');
const err = openSync(join(logDir, `backend-${port}.err.log`), 'a');
const exitLog = join(logDir, `backend-${port}.exit.log`);
const child = spawn(process.execPath, ['dist/main.js'], {
  cwd: backend,
  env: { ...process.env, PORT: port },
  stdio: ['ignore', out, err],
});
writeFileSync(join(pidDir, `backend-${port}.pid`), String(child.pid));

const log = (event) => {
  try {
    appendFileSync(exitLog, `${JSON.stringify({ time: new Date().toISOString(), port, event, childPid: child.pid, supervisorPid: process.pid })}\n`);
  } catch {
    // El log de salida no debe tumbar la instancia.
  }
};
log('spawn');
const sampler = setInterval(() => {
  const m = process.memoryUsage();
  try {
    appendFileSync(exitLog, `${JSON.stringify({
      time: new Date().toISOString(),
      port,
      event: 'sample',
      childPid: child.pid,
      supervisorRssMb: Math.round(m.rss / 1048576),
    })}\n`);
  } catch {
    // Idem.
  }
}, 15000);
child.on('exit', (code, signal) => {
  clearInterval(sampler);
  try {
    appendFileSync(exitLog, `${JSON.stringify({
      time: new Date().toISOString(),
      port,
      event: 'exit',
      childPid: child.pid,
      code,
      signal,
    })}\n`);
  } catch {
    // Idem.
  }
  closeSync(out);
  closeSync(err);
  process.exit(0);
});
child.on('error', (error) => {
  try {
    appendFileSync(exitLog, `${JSON.stringify({
      time: new Date().toISOString(),
      port,
      event: 'error',
      childPid: child.pid,
      name: error.name,
    })}\n`);
  } catch {
    // Idem.
  }
});
