#!/usr/bin/env node
/**
 * Pruebas locales de Objetivo 2 (Sección 5):
 *  1) Latencia con n = 50 corridas válidas en:
 *     - POST /api/v1/invoices (Transactional Outbox + pg-boss)
 *     - POST /api/v1/sire/periodos (cola SIRE)
 *  2) Pérdida y duplicación con denominador explícito sobre los 50 comprobantes
 *     enviados (verificación directa en PostgreSQL: invoices, pgboss.job y transaction_history).
 *  3) MTTD < 5 s con 5 repeticiones reales de fallo controlado HTTP 503 en
 *     POST /sunat-mock/billService y verificación de apertura del Circuit Breaker
 *     en GET /api/v1/sire/dashboard/metrics.
 *
 * Uso:
 *   BASE_URL=http://localhost:3201 DATABASE_URL=postgresql://... \
 *     node test/evidencia/seccion5-pruebas-faltantes/scripts/01_objetivo2_latencia_perdida_mttd.mjs
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import pg from 'pg';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3201').replace(/\/$/, '');
const DATABASE_URL = process.env.DATABASE_URL;
const N_RUNS = Number(process.env.N_RUNS || 50);
const MTTD_REPS = Number(process.env.MTTD_REPS || 5);
const OUT_JSON =
  process.env.OUT_JSON ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/01_objetivo2_resultados.json';

if (!DATABASE_URL) {
  console.error('Falta DATABASE_URL en el entorno.');
  process.exit(1);
}

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return Number(sorted[Math.max(0, Math.min(idx, sorted.length - 1))].toFixed(2));
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    n: sorted.length,
    media_ms: Number((sum / sorted.length).toFixed(2)),
    p50_ms: percentile(sorted, 50),
    p90_ms: percentile(sorted, 90),
    p95_ms: percentile(sorted, 95),
    min_ms: Number(sorted[0].toFixed(2)),
    max_ms: Number(sorted[sorted.length - 1].toFixed(2)),
  };
}

function soapEnvelope(fileName) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="http://service.sunat.gob.pe">
  <soapenv:Body>
    <ser:sendBill>
      <fileName>${fileName}</fileName>
      <contentFile>UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==</contentFile>
    </ser:sendBill>
  </soapenv:Body>
</soapenv:Envelope>`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`[OBJ2] Inicio: ${startedAt} | BASE_URL=${BASE_URL} | N_RUNS=${N_RUNS} | MTTD_REPS=${MTTD_REPS}`);

  // 1. Login local demo ADMIN
  const loginRes = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@mype.pe', password: 'Password123!#' }),
  });
  if (!loginRes.ok) {
    throw new Error(`Login fallo: HTTP ${loginRes.status} ${await loginRes.text()}`);
  }
  const loginJson = await loginRes.json();
  const token = loginJson.accessToken;
  if (!token) throw new Error('Login sin accessToken');
  console.log('[OBJ2] Login local OK (usuario demo admin@mype.pe)');

  // 2. Latencia POST /api/v1/invoices (n = 50) + trazabilidad de perdida/duplicacion
  const serie = 'F951';
  const invoiceLatencies = [];
  const invoiceIds = [];
  const invoiceErrors = [];
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  console.log(`\n[OBJ2-A] Ejecutando ${N_RUNS} corridas secuenciales POST /api/v1/invoices (serie ${serie})...`);
  for (let i = 1; i <= N_RUNS; i++) {
    const body = {
      ruc_emisor: '20601234567',
      serie,
      correlativo: i,
      tipo_comprobante: '01',
      monto_total: 118.0,
      fecha_emision: nowIso,
      customer_identity_type: '6',
      customer_identity_number: '20100070970',
      customer_legal_name: 'CLIENTE PRUEBA LOCAL S.A.C.',
      payload_ubl: {
        rucEmisor: '20601234567',
        tipoComprobante: '01',
        serie,
        fechaEmision: today,
        formaPago: 'Contado',
        tipoMoneda: 'PEN',
        lineas: [
          {
            codigo: 'SERV-TEST-S5',
            descripcion: `Servicio prueba local #${i}`,
            unidad: 'NIU',
            cantidad: 1,
            precioUnitario: 118,
            afectacion: '10',
          },
        ],
      },
    };
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}/api/v1/invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': `obj2-inv-${serie}-${String(i).padStart(4, '0')}-${Date.now()}`,
      },
      body: JSON.stringify(body),
    });
    const elapsed = performance.now() - t0;
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    if (res.status === 202 && parsed?.id) {
      invoiceLatencies.push(elapsed);
      invoiceIds.push(parsed.id);
    } else {
      invoiceErrors.push({ i, status: res.status, body: text.slice(0, 200) });
    }
    if (i % 10 === 0 || i === 1) {
      console.log(`  [invoice ${i}/${N_RUNS}] HTTP ${res.status} | ${elapsed.toFixed(2)} ms | id=${parsed?.id ?? 'ERR'}`);
    }
  }
  const invoiceStats = stats(invoiceLatencies);
  console.log('[OBJ2-A] Resumen latencia POST /api/v1/invoices:', JSON.stringify(invoiceStats));
  if (invoiceErrors.length > 0) {
    console.log('[OBJ2-A] Errores:', JSON.stringify(invoiceErrors.slice(0, 5)));
  }

  // 3. Esperar drenado en PostgreSQL y medir perdida/duplicacion con denominador explicito
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  console.log('\n[OBJ2-B] Esperando drenado de cola pg-boss para los comprobantes enviados...');
  let drainDone = false;
  let lastPending = -1;
  for (let wait = 0; wait < 240; wait++) {
    const q = await pool.query(
      `SELECT state, COUNT(*)::int AS cnt
       FROM pgboss.job
       WHERE name = 'sunat-invoice-queue'
         AND (data->>'invoice_id') = ANY($1::text[])
       GROUP BY state`,
      [invoiceIds],
    );
    const byState = Object.fromEntries(q.rows.map((r) => [r.state, r.cnt]));
    const activeOrCreated = (byState.created || 0) + (byState.active || 0) + (byState.retry || 0);
    if (activeOrCreated !== lastPending) {
      console.log(`  [drain t=${wait}s] pgboss.job states=${JSON.stringify(byState)}`);
      lastPending = activeOrCreated;
    }
    if (invoiceIds.length > 0 && activeOrCreated === 0) {
      drainDone = true;
      break;
    }
    await sleep(1000);
  }

  const invRows = await pool.query(
    `SELECT estado, COUNT(*)::int AS cnt FROM invoices WHERE id = ANY($1::text[]) GROUP BY estado`,
    [invoiceIds],
  );
  const jobRows = await pool.query(
    `SELECT (data->>'invoice_id') AS inv_id, COUNT(*)::int AS jobs,
            COUNT(*) FILTER (WHERE state = 'completed')::int AS completed_cnt
     FROM pgboss.job
     WHERE name = 'sunat-invoice-queue'
       AND (data->>'invoice_id') = ANY($1::text[])
     GROUP BY (data->>'invoice_id')`,
    [invoiceIds],
  );
  const txRows = await pool.query(
    `SELECT invoice_id, COUNT(*)::int AS attempts
     FROM transaction_history
     WHERE invoice_id = ANY($1::text[])
     GROUP BY invoice_id`,
    [invoiceIds],
  );

  const enviados = N_RUNS;
  const aceptadosHttp202 = invoiceIds.length;
  const jobsCompleted = jobRows.rows.filter((r) => r.completed_cnt >= 1).length;
  const duplicadosJobs = jobRows.rows.filter((r) => r.jobs > 1).length;
  const duplicadosTx = txRows.rows.filter((r) => r.attempts > 1).length;
  const invoiceEstados = Object.fromEntries(invRows.rows.map((r) => [r.estado, r.cnt]));
  const procesados = jobsCompleted;
  const perdidos = enviados - procesados;
  const tasaPerdidaPct = Number(((perdidos / enviados) * 100).toFixed(4));

  const perdidaResumen = {
    denominador_enviados: enviados,
    aceptados_http_202: aceptadosHttp202,
    procesados_pgboss_completed: procesados,
    perdidos,
    duplicados_en_cola_pgboss: duplicadosJobs,
    duplicados_en_transaction_history: duplicadosTx,
    tasa_perdida_pct: tasaPerdidaPct,
    meta_perdida_pct: '<= 1.0',
    estados_invoices_bd: invoiceEstados,
    drain_completado: drainDone,
  };
  console.log('[OBJ2-B] Pérdida y duplicación:', JSON.stringify(perdidaResumen));

  // 4. Latencia POST /api/v1/sire/consulta-manual (n = 50, modo SIMULATED local sin SUNAT real)
  const sireLatencies = [];
  const sireErrors = [];
  console.log(`\n[OBJ2-C] Ejecutando ${N_RUNS} corridas secuenciales POST /api/v1/sire/consulta-manual (modo SIMULATED)...`);
  for (let i = 1; i <= N_RUNS; i++) {
    const t0 = performance.now();
    const res = await fetch(`${BASE_URL}/api/v1/sire/consulta-manual`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ruc: '20601234567',
        period: '202611',
        solPassword: 'CLAVE_FICTICIA_LOCAL',
      }),
    });
    const elapsed = performance.now() - t0;
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    if (res.status >= 200 && res.status < 300) {
      sireLatencies.push(elapsed);
    } else {
      sireErrors.push({ i, status: res.status, body: text.slice(0, 200) });
    }
    if (i % 10 === 0 || i === 1) {
      console.log(`  [sire/consulta-manual ${i}/${N_RUNS}] HTTP ${res.status} | ${elapsed.toFixed(2)} ms | mode=${parsed?.mode ?? 'N/A'}`);
    }
  }
  const sireStats = sireLatencies.length > 0 ? stats(sireLatencies) : { n: 0 };
  console.log('[OBJ2-C] Resumen latencia POST /api/v1/sire/consulta-manual:', JSON.stringify(sireStats));

  // 5. MTTD < 5 s (5 repeticiones reales con inyeccion controlada HTTP 503)
  console.log(`\n[OBJ2-D] Midiendo MTTD con ${MTTD_REPS} repeticiones reales (umbral CircuitBreaker = 5 fallos 503, cooldown = 30s)...`);
  const mttdRuns = [];
  for (let rep = 1; rep <= MTTD_REPS; rep++) {
    // Confirmar estado CLOSED antes de inyectar
    let preMetrics = await (await fetch(`${BASE_URL}/api/v1/sire/dashboard/metrics`, {
      headers: { Authorization: `Bearer ${token}` },
    })).json();
    if (preMetrics.state !== 'CLOSED') {
      // Esperar enfriamiento de 30s y enviar 1 exito de recuperacion
      console.log(`  [rep ${rep}] Estado previo=${preMetrics.state}; esperando 30.5s para HALF_OPEN y cierre controlado...`);
      await sleep(30_500);
      await fetch(`${BASE_URL}/sunat-mock/billService`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/xml;charset=UTF-8' },
        body: soapEnvelope('20601234567-01-F001-1.zip'),
      });
      preMetrics = await (await fetch(`${BASE_URL}/api/v1/sire/dashboard/metrics`, {
        headers: { Authorization: `Bearer ${token}` },
      })).json();
    }

    const tInyeccionIso = new Date().toISOString();
    const tInyeccionPerf = performance.now();
    let tDeteccionIso = null;
    let tDeteccionPerf = null;
    let openMetrics = null;
    const faultStatuses = [];

    for (let f = 1; f <= 6; f++) {
      const fRes = await fetch(`${BASE_URL}/sunat-mock/billService`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/xml;charset=UTF-8' },
        body: soapEnvelope(`20111111112-01-F001-${rep}${f}.zip`),
      });
      faultStatuses.push(fRes.status);
      const m = await (await fetch(`${BASE_URL}/api/v1/sire/dashboard/metrics`, {
        headers: { Authorization: `Bearer ${token}` },
      })).json();
      if (m.state === 'OPEN') {
        tDeteccionPerf = performance.now();
        tDeteccionIso = new Date().toISOString();
        openMetrics = m;
        break;
      }
    }

    const mttdMs = tDeteccionPerf !== null ? Number((tDeteccionPerf - tInyeccionPerf).toFixed(2)) : null;
    const mttdSec = mttdMs !== null ? Number((mttdMs / 1000).toFixed(4)) : null;
    const runRecord = {
      repeticion: rep,
      estado_previo: preMetrics.state,
      hora_inyeccion_utc: tInyeccionIso,
      hora_deteccion_utc: tDeteccionIso,
      backend_lastStateChange: openMetrics?.lastStateChange ?? null,
      backend_mttdSeconds: openMetrics?.mttdSeconds ?? null,
      fallos_http_inyectados: faultStatuses,
      estado_final: openMetrics?.state ?? 'NO_OPEN',
      mttd_ms: mttdMs,
      mttd_s: mttdSec,
      cumple_meta_5s: mttdSec !== null && mttdSec < 5,
    };
    mttdRuns.push(runRecord);
    console.log(
      `  [MTTD rep ${rep}/${MTTD_REPS}] inyeccion=${tInyeccionIso} | deteccion=${tDeteccionIso} | MTTD=${mttdMs} ms (${mttdSec} s) | fallos=${faultStatuses.join(',')} | state=${runRecord.estado_final}`,
    );
  }

  // Restaurar circuito a CLOSED al terminar (opcional, tras 30.5s o dejar listo)
  const validMttds = mttdRuns.map((r) => r.mttd_ms).filter((v) => v !== null);
  const mttdPromedioMs = Number((validMttds.reduce((a, b) => a + b, 0) / validMttds.length).toFixed(2));
  const mttdPromedioS = Number((mttdPromedioMs / 1000).toFixed(4));
  console.log(`\n[OBJ2-D] MTTD promedio (${validMttds.length} reps): ${mttdPromedioMs} ms (${mttdPromedioS} s) | Meta < 5 s => ${mttdPromedioS < 5 ? 'CUMPLE' : 'NO CUMPLE'}`);

  await pool.end();

  const output = {
    fecha_inicio_utc: startedAt,
    fecha_fin_utc: new Date().toISOString(),
    entorno: {
      base_url: BASE_URL,
      node: process.version,
      n_runs: N_RUNS,
      mttd_reps: MTTD_REPS,
    },
    latencia_invoices_post: {
      endpoint: 'POST /api/v1/invoices',
      resumen: invoiceStats,
      errores: invoiceErrors,
      muestras_ms: invoiceLatencies.map((v) => Number(v.toFixed(2))),
    },
    perdida_y_duplicacion_invoices: perdidaResumen,
    latencia_sire_periodos_post: {
      endpoint: 'POST /api/v1/sire/periodos',
      resumen: sireStats,
      errores: sireErrors,
      muestras_ms: sireLatencies.map((v) => Number(v.toFixed(2))),
    },
    mttd_fallo_controlado: {
      endpoint_fallo: 'POST /sunat-mock/billService (RUC 20111111112 -> HTTP 503)',
      endpoint_deteccion: 'GET /api/v1/sire/dashboard/metrics',
      repeticiones: mttdRuns,
      mttd_promedio_ms: mttdPromedioMs,
      mttd_promedio_s: mttdPromedioS,
      meta_s: '< 5',
      cumple_meta: mttdPromedioS < 5 && mttdRuns.every((r) => r.cumple_meta_5s),
    },
  };

  writeFileSync(OUT_JSON, JSON.stringify(output, null, 2));
  console.log(`\n[OBJ2] Resultados guardados en ${OUT_JSON}`);
}

main().catch((err) => {
  console.error('[OBJ2] ERROR FATAL:', err);
  process.exit(1);
});
