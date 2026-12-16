#!/usr/bin/env node
/**
 * Balanceador local mínimo para la prueba de escalabilidad de Compras y Ventas.
 * - Reparte por round-robin entre instancias sanas.
 * - Consulta /health cada segundo y retira temporalmente una instancia caída.
 * - Reintenta una vez las lecturas idempotentes (GET/HEAD) si la conexión falla.
 *
 * Uso: INSTANCES=3201,3202,3203,3204 PORT=3300 node test/load/compras-ventas/lb.mjs
 */
import http from 'node:http';

const ports = (process.env.INSTANCES || '3201,3202,3203,3204')
  .split(',')
  .map((p) => Number(p.trim()))
  .filter((p) => Number.isFinite(p) && p > 0);
const listenPort = Number(process.env.PORT || 3300);
const agent = new http.Agent({ keepAlive: true, maxSockets: 2000 });
const healthy = new Set(ports);
let cursor = 0;

const checkHealth = async (port) => {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (!healthy.has(port)) console.log(`[LB] instancia ${port} recuperada`);
    healthy.add(port);
  } catch {
    if (healthy.has(port)) console.log(`[LB] instancia ${port} retirada`);
    healthy.delete(port);
  }
};
for (const port of ports) void checkHealth(port);
setInterval(() => { for (const port of ports) void checkHealth(port); }, 1000).unref();

const nextPort = () => {
  const active = ports.filter((p) => healthy.has(p));
  if (active.length === 0) return null;
  const port = active[cursor % active.length];
  cursor += 1;
  return port;
};

const proxy = (req, res, retriesLeft = 1) => {
  const port = nextPort();
  if (!port) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'No hay instancias sanas' }));
    return;
  }
  const upstream = http.request(
    { host: '127.0.0.1', port, path: req.url, method: req.method, headers: req.headers, agent },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    healthy.delete(port);
    console.error(`[LB] error en ${port}: ${err.code || err.message}`);
    const idempotent = req.method === 'GET' || req.method === 'HEAD';
    if (idempotent && retriesLeft > 0 && !res.headersSent) {
      proxy(req, res, retriesLeft - 1);
    } else if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Instancia no disponible', port }));
    }
  });
  req.pipe(upstream);
};

const server = http.createServer((req, res) => {
  if (req.url === '/__lb/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ports, healthy: [...healthy], cursor }));
    return;
  }
  proxy(req, res);
});
server.listen(listenPort, () => {
  console.log(`[LB] escuchando ${listenPort}; instancias=${ports.join(',')}`);
});
