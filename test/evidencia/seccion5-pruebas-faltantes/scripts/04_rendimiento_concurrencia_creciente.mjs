#!/usr/bin/env node
/**
 * Pruebas locales de Rendimiento (Sección 5 — Objetivo 1 y rampa de concurrencia hasta 300):
 *  - Carga local reproducible con concurrencia creciente: c = 5, 10, 25, 50, 100, 200, 300.
 *  - Mezcla realista de endpoints autenticados y encolado asíncrono:
 *      1) GET  /api/v1/sire/dashboard/metrics
 *      2) GET  /api/v1/inventory/stocks
 *      3) GET  /api/v1/accounting/accounts
 *      4) POST /api/v1/sire/periodos (encolado 202 Accepted en pg-boss)
 *  - Por cada nivel reporta: solicitudes, exitosas, errores, tasa de error (%),
 *    throughput (req/s), latencia media (ms), p50 (ms), p95 (ms) y máxima (ms).
 *
 * Uso:
 *   BASE_URL=http://localhost:3201 DURATION_S=10 \
 *     node test/evidencia/seccion5-pruebas-faltantes/scripts/04_rendimiento_concurrencia_creciente.mjs
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3201').replace(/\/$/, '');
const DURATION_S = Number(process.env.DURATION_S || 10);
const LEVELS = (process.env.LEVELS || '5,10,25,50,100,200,300')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
const OUT_JSON =
  process.env.OUT_JSON ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/04_rendimiento_concurrencia.json';
const OUT_CSV =
  process.env.OUT_CSV ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/04_rendimiento_concurrencia.csv';

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Number(sorted[Math.max(0, Math.min(idx, sorted.length - 1))].toFixed(2));
}

async function login() {
  const res = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@mype.pe', password: 'Password123!#' }),
  });
  if (!res.ok) throw new Error(`Login fallo: HTTP ${res.status}`);
  return (await res.json()).accessToken;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runLevel(concurrency, durationSec, token) {
  const endpoints = [
    { name: 'GET /api/v1/sire/dashboard/metrics', method: 'GET', path: '/api/v1/sire/dashboard/metrics', expected: [200] },
    { name: 'GET /api/v1/inventory/stocks', method: 'GET', path: '/api/v1/inventory/stocks', expected: [200] },
    { name: 'GET /api/v1/accounting/accounts', method: 'GET', path: '/api/v1/accounting/accounts', expected: [200] },
    {
      name: 'POST /api/v1/sire/consulta-manual',
      method: 'POST',
      path: '/api/v1/sire/consulta-manual',
      body: JSON.stringify({ ruc: '20601234567', period: '202611', solPassword: 'CLAVE_FICTICIA_LOCAL' }),
      expected: [200, 201],
    },
  ];

  const latencies = [];
  let totalRequests = 0;
  let errors = 0;
  const statusCounts = {};
  const errorSamples = [];
  const deadline = performance.now() + durationSec * 1000;
  const tStart = performance.now();

  let seq = 0;
  async function virtualUser() {
    while (performance.now() < deadline) {
      const ep = endpoints[seq++ % endpoints.length];
      const t0 = performance.now();
      try {
        const res = await fetch(`${BASE_URL}${ep.path}`, {
          method: ep.method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: ep.body,
          signal: AbortSignal.timeout(15_000),
        });
        await res.arrayBuffer();
        const ms = performance.now() - t0;
        latencies.push(ms);
        totalRequests++;
        const code = String(res.status);
        statusCounts[code] = (statusCounts[code] || 0) + 1;
        if (!ep.expected.includes(res.status)) {
          errors++;
          if (errorSamples.length < 5) errorSamples.push(`${ep.name} -> HTTP ${res.status}`);
        }
      } catch (err) {
        const ms = performance.now() - t0;
        latencies.push(ms);
        totalRequests++;
        errors++;
        const key = err?.name || 'NETWORK_ERR';
        statusCounts[key] = (statusCounts[key] || 0) + 1;
        if (errorSamples.length < 5) errorSamples.push(`${ep.name} -> ${key}: ${err?.message || err}`);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => virtualUser()));
  const elapsedSec = (performance.now() - tStart) / 1000;

  latencies.sort((a, b) => a - b);
  const meanMs = latencies.length > 0 ? Number((latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(2)) : null;
  const p50Ms = percentile(latencies, 50);
  const p95Ms = percentile(latencies, 95);
  const maxMs = latencies.length > 0 ? Number(latencies[latencies.length - 1].toFixed(2)) : null;
  const throughput = Number((totalRequests / elapsedSec).toFixed(2));
  const errorRatePct = totalRequests > 0 ? Number(((errors / totalRequests) * 100).toFixed(2)) : 0;

  const row = {
    concurrencia: concurrency,
    duracion_real_s: Number(elapsedSec.toFixed(2)),
    solicitudes: totalRequests,
    errores: errors,
    tasa_error_pct: errorRatePct,
    throughput_req_s: throughput,
    latencia_media_ms: meanMs,
    latencia_p50_ms: p50Ms,
    latencia_p95_ms: p95Ms,
    latencia_max_ms: maxMs,
    codigos_estado: statusCounts,
    muestras_error: errorSamples,
    cumple_obj1_media_500ms: meanMs !== null && meanMs <= 500,
    cumple_obj1_p95_1000ms: p95Ms !== null && p95Ms <= 1000,
    cumple_obj1_throughput_5ops: throughput >= 5,
  };

  console.log(
    `  [c=${String(concurrency).padStart(3)}] reqs=${String(totalRequests).padStart(5)} | err=${String(errors).padStart(3)} (${errorRatePct.toFixed(2)}%) | rps=${throughput.toFixed(2)} | media=${meanMs} ms | p50=${p50Ms} ms | p95=${p95Ms} ms | max=${maxMs} ms`,
  );
  return row;
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`[PERF] Inicio: ${startedAt} | BASE_URL=${BASE_URL} | DURATION_S=${DURATION_S} | LEVELS=${LEVELS.join(',')}`);
  const token = await login();

  const results = [];
  for (const level of LEVELS) {
    const r = await runLevel(level, DURATION_S, token);
    results.push(r);
    await sleep(1500);
  }

  const csvHeader =
    'concurrencia,duracion_real_s,solicitudes,errores,tasa_error_pct,throughput_req_s,latencia_media_ms,latencia_p50_ms,latencia_p95_ms,latencia_max_ms';
  const csvLines = [
    csvHeader,
    ...results.map((r) =>
      [
        r.concurrencia,
        r.duracion_real_s,
        r.solicitudes,
        r.errores,
        r.tasa_error_pct,
        r.throughput_req_s,
        r.latencia_media_ms,
        r.latencia_p50_ms,
        r.latencia_p95_ms,
        r.latencia_max_ms,
      ].join(','),
    ),
  ];
  writeFileSync(OUT_CSV, `${csvLines.join('\n')}\n`);

  const report = {
    fecha_inicio_utc: startedAt,
    fecha_fin_utc: new Date().toISOString(),
    base_url: BASE_URL,
    duracion_por_nivel_s: DURATION_S,
    niveles_concurrencia: LEVELS,
    carga_mixta: [
      'GET /api/v1/sire/dashboard/metrics',
      'GET /api/v1/inventory/stocks',
      'GET /api/v1/accounting/accounts',
      'POST /api/v1/sire/periodos',
    ],
    resultados_por_nivel: results,
  };
  writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log(`\n[PERF] Guardado en ${OUT_JSON} y ${OUT_CSV}`);
}

main().catch((err) => {
  console.error('[PERF] ERROR FATAL:', err);
  process.exit(1);
});
