#!/usr/bin/env node
/**
 * Prueba local de Escalabilidad (Sección 5):
 *  - Dos instancias independientes del backend NestJS (ej. :3201 y :3202)
 *    conectadas a la MISMA base de datos PostgreSQL local y compartiendo pg-boss.
 *  - Carga conocida de N comprobantes (defecto N=60) repartida alternadamente
 *    entre ambas instancias (30 a instancia 1, 30 a instancia 2).
 *  - Verificación en PostgreSQL (pgboss.job, invoices, transaction_history) de:
 *    trabajos encolados, procesados, duplicados, errores, tiempo total y throughput.
 *  - No se infiere ni afirma ningún factor de escalado no sostenido por los datos.
 *
 * Uso:
 *   INSTANCE_1=http://localhost:3201 INSTANCE_2=http://localhost:3202 \
 *     DATABASE_URL=postgresql://... \
 *     node test/evidencia/seccion5-pruebas-faltantes/scripts/02_escalabilidad_dos_instancias.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import pg from 'pg';

const INSTANCE_1 = (process.env.INSTANCE_1 || 'http://localhost:3201').replace(/\/$/, '');
const INSTANCE_2 = (process.env.INSTANCE_2 || 'http://localhost:3202').replace(/\/$/, '');
const DATABASE_URL = process.env.DATABASE_URL;
const TOTAL_JOBS = Number(process.env.TOTAL_JOBS || 60);
const CONCURRENCY = Number(process.env.CONCURRENCY || 10);
const LOG_1 = process.env.LOG_1 || '/tmp/backend-3201.log';
const LOG_2 = process.env.LOG_2 || '/tmp/backend-3202.log';
const OUT_JSON =
  process.env.OUT_JSON ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/02_escalabilidad_dos_instancias.json';

if (!DATABASE_URL) {
  console.error('Falta DATABASE_URL.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(baseUrl) {
  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@mype.pe', password: 'Password123!#' }),
  });
  if (!res.ok) throw new Error(`Login fallo en ${baseUrl}: HTTP ${res.status}`);
  const j = await res.json();
  return j.accessToken;
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`[ESCALAB] Inicio: ${startedAt}`);
  console.log(`[ESCALAB] Instancia 1: ${INSTANCE_1} | Instancia 2: ${INSTANCE_2}`);
  console.log(`[ESCALAB] Carga conocida: TOTAL_JOBS=${TOTAL_JOBS} | CONCURRENCY=${CONCURRENCY}`);

  // Verificar /health de ambas instancias
  const h1 = await (await fetch(`${INSTANCE_1}/health`)).json();
  const h2 = await (await fetch(`${INSTANCE_2}/health`)).json();
  console.log('[ESCALAB] Health instancia 1:', JSON.stringify(h1));
  console.log('[ESCALAB] Health instancia 2:', JSON.stringify(h2));

  const token = await login(INSTANCE_1);

  const serie = 'F952';
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const runId = Date.now();

  const tasks = Array.from({ length: TOTAL_JOBS }, (_, idx) => {
    const i = idx + 1;
    const targetUrl = i % 2 === 1 ? INSTANCE_1 : INSTANCE_2;
    const targetName = i % 2 === 1 ? 'instancia_1_3201' : 'instancia_2_3202';
    return { i, targetUrl, targetName };
  });

  const acceptedIds = [];
  const errors = [];
  const byInstanceSent = { instancia_1_3201: 0, instancia_2_3202: 0 };
  const byInstanceAccepted = { instancia_1_3201: 0, instancia_2_3202: 0 };
  const enqueueLatencies = [];

  const tStartAll = performance.now();
  let cursor = 0;

  async function worker() {
    while (cursor < tasks.length) {
      const current = tasks[cursor++];
      byInstanceSent[current.targetName]++;
      const body = {
        ruc_emisor: '20601234567',
        serie,
        correlativo: current.i,
        tipo_comprobante: '01',
        monto_total: 118.0,
        fecha_emision: nowIso,
        customer_identity_type: '6',
        customer_identity_number: '20100070970',
        customer_legal_name: 'CLIENTE ESCALABILIDAD LOCAL S.A.C.',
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
              descripcion: `Comprobante escalabilidad #${current.i}`,
              unidad: 'NIU',
              cantidad: 1,
              precioUnitario: 118,
              afectacion: '10',
            },
          ],
        },
      };
      const t0 = performance.now();
      try {
        const res = await fetch(`${current.targetUrl}/api/v1/invoices`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            'Idempotency-Key': `esc-2inst-${serie}-${String(current.i).padStart(4, '0')}-${runId}`,
          },
          body: JSON.stringify(body),
        });
        const elapsed = performance.now() - t0;
        enqueueLatencies.push(elapsed);
        const text = await res.text();
        let parsed = null;
        try { parsed = JSON.parse(text); } catch {}
        if (res.status === 202 && parsed?.id) {
          acceptedIds.push(parsed.id);
          byInstanceAccepted[current.targetName]++;
        } else {
          errors.push({ i: current.i, target: current.targetName, status: res.status, body: text.slice(0, 200) });
        }
      } catch (err) {
        errors.push({ i: current.i, target: current.targetName, error: String(err) });
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const tEnqueueDone = performance.now();
  const enqueueTotalMs = Number((tEnqueueDone - tStartAll).toFixed(2));
  console.log(
    `[ESCALAB] Ingesta completada en ${enqueueTotalMs} ms | aceptados=${acceptedIds.length}/${TOTAL_JOBS} | errores=${errors.length} | reparto=${JSON.stringify(byInstanceAccepted)}`,
  );

  // Esperar a que pg-boss (consumido por ambas instancias) procese todos los trabajos
  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  let drainDone = false;
  let lastSnapshot = '';
  for (let w = 0; w < 240; w++) {
    const q = await pool.query(
      `SELECT state, COUNT(*)::int AS cnt
       FROM pgboss.job
       WHERE name = 'sunat-invoice-queue'
         AND (data->>'invoice_id') = ANY($1::text[])
       GROUP BY state`,
      [acceptedIds],
    );
    const byState = Object.fromEntries(q.rows.map((r) => [r.state, r.cnt]));
    const snap = JSON.stringify(byState);
    if (snap !== lastSnapshot) {
      console.log(`  [drain t=${w}s] pgboss.job states=${snap}`);
      lastSnapshot = snap;
    }
    const remaining = (byState.created || 0) + (byState.active || 0) + (byState.retry || 0);
    if (acceptedIds.length > 0 && remaining === 0) {
      drainDone = true;
      break;
    }
    await sleep(1000);
  }
  const tDrainDone = performance.now();
  const totalEndToEndMs = Number((tDrainDone - tStartAll).toFixed(2));

  // Auditoria de unicidad y conteos reales en PostgreSQL
  const jobsPerInvoice = await pool.query(
    `SELECT (data->>'invoice_id') AS inv_id,
            COUNT(*)::int AS total_jobs,
            COUNT(*) FILTER (WHERE state = 'completed')::int AS completed_jobs,
            COUNT(*) FILTER (WHERE state = 'failed')::int AS failed_jobs
     FROM pgboss.job
     WHERE name = 'sunat-invoice-queue'
       AND (data->>'invoice_id') = ANY($1::text[])
     GROUP BY (data->>'invoice_id')`,
    [acceptedIds],
  );

  const txPerInvoice = await pool.query(
    `SELECT invoice_id, COUNT(*)::int AS attempts
     FROM transaction_history
     WHERE invoice_id = ANY($1::text[])
     GROUP BY invoice_id`,
    [acceptedIds],
  );

  const invStates = await pool.query(
    `SELECT estado, COUNT(*)::int AS cnt
     FROM invoices
     WHERE id = ANY($1::text[])
     GROUP BY estado`,
    [acceptedIds],
  );

  // Revisar en logs de ambas instancias cuantos invoiceIds proceso cada instancia
  let processedBy1 = 0;
  let processedBy2 = 0;
  let overlapBetweenInstances = 0;
  try {
    const log1 = readFileSync(LOG_1, 'utf8');
    const log2 = readFileSync(LOG_2, 'utf8');
    for (const id of acceptedIds) {
      const in1 = log1.includes(id);
      const in2 = log2.includes(id);
      if (in1) processedBy1++;
      if (in2) processedBy2++;
      if (in1 && in2) overlapBetweenInstances++;
    }
  } catch (e) {
    console.warn('[ESCALAB] Aviso leyendo logs de instancias:', e.message);
  }

  const encolados = jobsPerInvoice.rows.reduce((acc, r) => acc + r.total_jobs, 0);
  const procesados = jobsPerInvoice.rows.filter((r) => r.completed_jobs >= 1).length;
  const duplicadosPgBoss = jobsPerInvoice.rows.filter((r) => r.total_jobs > 1).length;
  const duplicadosProcesamientoTx = txPerInvoice.rows.filter((r) => r.attempts > 1).length;
  const failedJobs = jobsPerInvoice.rows.filter((r) => r.failed_jobs > 0).length;

  const throughputIngestaOpsS = Number((acceptedIds.length / (enqueueTotalMs / 1000)).toFixed(2));
  const throughputEndToEndOpsS = Number((procesados / (totalEndToEndMs / 1000)).toFixed(2));

  const resumen = {
    fecha_inicio_utc: startedAt,
    fecha_fin_utc: new Date().toISOString(),
    instancias: [INSTANCE_1, INSTANCE_2],
    carga_enviada: TOTAL_JOBS,
    concurrencia_envio: CONCURRENCY,
    reparto_http_enviado: byInstanceSent,
    reparto_http_aceptado_202: byInstanceAccepted,
    trabajos_encolados_pgboss: encolados,
    trabajos_procesados_completed: procesados,
    trabajos_fallidos_pgboss: failedJobs,
    duplicados_en_pgboss: duplicadosPgBoss,
    duplicados_en_transaction_history: duplicadosProcesamientoTx,
    errores_http: errors.length,
    errores_detalle: errors.slice(0, 10),
    drain_completado: drainDone,
    tiempo_ingesta_ms: enqueueTotalMs,
    tiempo_total_end_to_end_ms: totalEndToEndMs,
    throughput_ingesta_ops_s: throughputIngestaOpsS,
    throughput_end_to_end_ops_s: throughputEndToEndOpsS,
    estados_invoices_bd: Object.fromEntries(invStates.rows.map((r) => [r.estado, r.cnt])),
    trazas_ids_en_logs: {
      instancia_1_3201: processedBy1,
      instancia_2_3202: processedBy2,
      coincidencias_en_ambos_logs: overlapBetweenInstances,
      nota: 'Un ID puede aparecer en el log de ingesta de una instancia y en el log de worker de la otra si la instancia contraria consumio el job.',
    },
  };

  console.log('\n[ESCALAB] RESUMEN:', JSON.stringify(resumen, null, 2));
  writeFileSync(OUT_JSON, JSON.stringify(resumen, null, 2));
  await pool.end();
}

main().catch((err) => {
  console.error('[ESCALAB] ERROR FATAL:', err);
  process.exit(1);
});
