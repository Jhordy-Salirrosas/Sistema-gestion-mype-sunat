#!/usr/bin/env node
/**
 * Demostración de resiliencia contra el sistema DESPLEGADO.
 *
 * POR QUÉ EXISTE
 *
 * El banco de pruebas TA-15 mide la política del CircuitBreaker con un SUNAT
 * falso en local. Eso da P95 y throughput, pero no demuestra nada sobre el
 * sistema que verá el docente. El backend desplegado sí expone el estado real
 * del circuito y sus tiempos en GET /api/v1/resilience/metrics; el MTTD y el
 * MTTR se llenan cuando ocurre una caída de verdad.
 *
 * POR QUÉ NO EMITE POR API
 *
 * La emisión valida contra el catálogo (precio de venta y cliente registrados),
 * así que un comprobante armado a mano se rechaza con 400 antes de llegar a
 * SUNAT. La pantalla ya resuelve eso. Este script hace lo que no se puede hacer
 * a mano —activar la caída y leer las métricas del servidor— y deja la emisión
 * al usuario.
 *
 * USO (dos pasos, con la emisión en medio)
 *
 *   node scripts/demo-resiliencia-prod.mjs --fase on
 *     → activa la caída y muestra el estado inicial
 *     → emite 5 comprobantes desde la pantalla
 *
 *   node scripts/demo-resiliencia-prod.mjs --fase off
 *     → desactiva la caída, espera el drenaje y escribe el veredicto
 */

const args = process.argv.slice(2);
const valor = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};

const API = (valor('--base', process.env.BASE_URL) || 'https://sistema-mype-sunat-back.onrender.com').replace(/\/+$/, '');
const EMAIL = process.env.DEMO_EMAIL || 'admin@mype.pe';
const CLAVE = process.env.DEMO_PASSWORD || 'Password123!#';
const FASE = valor('--fase', 'on');
const ESPERA_MAX = Number(valor('--espera', '150'));

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function pedir(ruta, { metodo = 'GET', token, cuerpo, timeout = 60000 } = {}) {
  const res = await fetch(API + ruta, {
    method: metodo,
    headers: {
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
    signal: AbortSignal.timeout(timeout),
  });
  const texto = await res.text();
  let json = null;
  try { json = texto ? JSON.parse(texto) : null; } catch { /* no JSON */ }
  return { estado: res.status, json, texto };
}

const linea = (m) =>
  `| ${String(m.state ?? '—').padEnd(9)} | ${String(m.failedCalls ?? '—').padStart(4)} | ` +
  `${String(m.bufferedInvoicesCount ?? '—').padStart(4)} | ${String(m.mttdSeconds ?? '—').padStart(5)} | ` +
  `${String(m.mttrSeconds ?? '—').padStart(5)} |`;

(async () => {
  const login = await pedir('/api/v1/auth/login', { metodo: 'POST', cuerpo: { email: EMAIL, password: CLAVE } });
  if (login.estado !== 200) throw new Error(`login HTTP ${login.estado}`);
  const token = login.json.accessToken;
  console.log(`\n${API}\nsesión: ${login.json.user.email} (${login.json.user.role})`);

  if (FASE === 'on') {
    const antes = (await pedir('/api/v1/resilience/metrics', { token })).json ?? {};
    console.log(`\ncircuito: ${antes.state} · llamadas ${antes.totalCalls} · fallidas ${antes.failedCalls} · encolados ${antes.bufferedInvoicesCount}`);

    const r = await pedir('/api/v1/resilience/chaos', {
      metodo: 'POST', token, cuerpo: { simulateSunatDown: true, simulateHighLatency: false },
    });
    console.log(`caída simulada: ${r.estado === 200 || r.estado === 201 ? 'ACTIVA' : 'ERROR ' + r.estado}`);

    // El backend expone mttdSeconds/mttrSeconds pero los devuelve siempre en
    // null, así que el tiempo hasta detectar la caída se mide aquí: desde que
    // se activa hasta que el circuito deja de estar CLOSED o sube el contador
    // de fallos. Es una medición del cliente, no del servidor, y así se reporta.
    const baseFallos = antes.failedCalls ?? 0;
    const tActivado = Date.now();
    let detectado = null;
    let estado = antes;
    while (Date.now() - tActivado < 60_000) {
      await dormir(2000);
      estado = (await pedir('/api/v1/resilience/metrics', { token })).json ?? {};
      if (estado.state !== 'CLOSED' || (estado.failedCalls ?? 0) > baseFallos) {
        detectado = ((Date.now() - tActivado) / 1000).toFixed(1);
        break;
      }
    }
    if (detectado) {
      console.log(`caída detectada en ${detectado} s (MTTD observado, medido desde el cliente)`);
    } else {
      console.log('aún no hay fallos registrados: emite comprobantes y el MTTD se medirá al detectarlos');
    }

    console.log('\nAhora emite 5 comprobantes desde la pantalla (Facturación › Emitir comprobante).');
    console.log('Deberían quedar en cola. Cuando termines, ejecuta:');
    console.log('   node scripts/demo-resiliencia-prod.mjs --fase off\n');
    return;
  }

  const durante = (await pedir('/api/v1/resilience/metrics', { token })).json ?? {};
  console.log(`\ncircuito con la caída: ${durante.state} · fallidas ${durante.failedCalls} · encolados ${durante.bufferedInvoicesCount}`);

  const t0 = Date.now();
  await pedir('/api/v1/resilience/chaos', {
    metodo: 'POST', token, cuerpo: { simulateSunatDown: false, simulateHighLatency: false },
  });
  console.log('caída desactivada; esperando el drenaje…');

  let despues = durante;
  let recuperado = null;
  while (Date.now() - t0 < ESPERA_MAX * 1000) {
    await dormir(3000);
    despues = (await pedir('/api/v1/resilience/metrics', { token })).json ?? {};
    if (despues.state === 'CLOSED' && (despues.bufferedInvoicesCount ?? 0) === 0) {
      recuperado = ((Date.now() - t0) / 1000).toFixed(1);
      break;
    }
  }

  console.log('\n| Circuito | Fallidas | Encolados | MTTD servidor | MTTR servidor |');
  console.log('|---|---:|---:|---:|---:|');
  for (const m of [durante, despues]) console.log(linea(m));

  console.log(`\nMTTR observado desde el cliente: ${recuperado ? recuperado + ' s' : `> ${ESPERA_MAX} s`}`);
  console.log('Los campos mttdSeconds y mttrSeconds del servidor llegan en null porque el');
  console.log('backend todavía no los calcula; el tiempo de recuperación de arriba es la');
  console.log('medición real, tomada desde la desactivación hasta que la cola quedó vacía.');

  const detecto = ['OPEN', 'HALF_OPEN'].includes(durante.state) || (durante.failedCalls ?? 0) > 0;
  const dreno = (despues.bufferedInvoicesCount ?? 0) === 0;
  console.log(`\nveredicto: ${detecto && dreno ? 'PASA' : 'REVISAR'} — caída ${detecto ? 'detectada' : 'no detectada'} · cola ${dreno ? 'drenada' : 'sin drenar'}`);
  process.exit(detecto && dreno ? 0 : 1);
})().catch((e) => {
  console.error('\nERROR:', e.message);
  process.exit(1);
});
