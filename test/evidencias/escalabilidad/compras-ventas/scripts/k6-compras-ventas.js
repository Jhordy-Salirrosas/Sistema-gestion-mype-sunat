import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3300';
const MODE = (__ENV.MODE || 'constant').toLowerCase();
const RATE = Number(__ENV.RATE || 50);
const DURATION = __ENV.DURATION || '2m';
const VUS = Number(__ENV.VUS || 100);
const POOL = Number(__ENV.POOL || 30);
const STAGES = (__ENV.STAGES || '10:30s,50:30s,100:1m,200:1m,300:2m')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => {
    const [target, duration] = s.split(':');
    return { target: Number(target), duration };
  });

const actionDuration = new Trend('action_duration');
const actionErrors = new Counter('action_errors');
const actionRequests = new Counter('action_requests');
const status2xx = new Counter('action_status_2xx');
const status4xx = new Counter('action_status_4xx');
const status5xx = new Counter('action_status_5xx');
const statusOther = new Counter('action_status_other');
const actionNames = [
  'purchases_list', 'purchase_detail', 'purchases_payables', 'quotes_list',
  'cash_summary', 'purchase_orders_list', 'supplier_statement', 'cash_closure_list',
  'purchase_create', 'purchase_order_create', 'purchase_lifecycle_create',
  'purchase_receive', 'purchase_pay', 'quote_create', 'quote_status',
];
const actionTrends = {};
const actionErrorCounters = {};
for (const action of actionNames) {
  actionTrends[action] = new Trend(`${action}_duration`);
  actionErrorCounters[action] = new Counter(`${action}_errors`);
}

export const options = MODE === 'ramp'
  ? {
      scenarios: {
        ramp: {
          executor: 'ramping-vus',
          startVUs: 0,
          stages: STAGES,
          gracefulRampDown: '10s',
        },
      },
    }
  : {
      scenarios: {
        constant: {
          executor: 'constant-arrival-rate',
          rate: RATE,
          timeUnit: '1s',
          duration: DURATION,
          preAllocatedVUs: VUS,
          maxVUs: Math.max(VUS, Math.ceil(RATE * 2)),
        },
      },
    };

function login() {
  const res = http.post(
    `${BASE}/api/v1/auth/login`,
    JSON.stringify({ email: 'admin@mype.pe', password: 'Password123!#' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  if (res.status !== 200) throw new Error(`Login fallo: ${res.status} ${res.body}`);
  return res.json('accessToken');
}

function uniqueDoc(prefix) {
  // Los separadores evitan colisiones por concatenación (VU=1,ITER=11 vs
  // VU=11,ITER=1 dentro del mismo milisegundo).
  return `${prefix}${Date.now()}-${__VU}-${__ITER}`;
}

function call(method, path, body, action, expected = [200]) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const res = method === 'GET'
    ? http.get(`${BASE}${path}`, { headers, tags: { action } })
    : http.request(method, `${BASE}${path}`, body === undefined ? null : JSON.stringify(body), { headers, tags: { action } });
  actionRequests.add(1, { action });
  actionDuration.add(res.timings.duration, { action });
  if (res.status >= 200 && res.status < 300) status2xx.add(1);
  else if (res.status >= 400 && res.status < 500) status4xx.add(1);
  else if (res.status >= 500 && res.status < 600) status5xx.add(1);
  else statusOther.add(1);
  const ok = expected.includes(res.status);
  if (actionTrends[action]) actionTrends[action].add(res.timings.duration);
  if (!ok) {
    actionErrors.add(1, { action });
    if (actionErrorCounters[action]) actionErrorCounters[action].add(1);
    if (__ENV.LOG_ERRORS === '1') {
      console.error(`${action} status=${res.status} body=${String(res.body).slice(0, 300)}`);
    }
  }
  check(res, { [`${action} status`]: (r) => expected.includes(r.status) });
  return res;
}

export function setup() {
  const adminToken = login();
  const purchaseIds = [];
  const quoteIds = [];
  const base = Date.now();

  for (let i = 0; i < POOL; i++) {
    const purchase = http.post(
      `${BASE}/api/v1/purchases`,
      JSON.stringify({
        supplierDocNumber: '20100070970',
        supplierName: 'PROVEEDOR ESCALABILIDAD S.A.C.',
        documentTypeCode: '01',
        documentSerial: 'F001',
        documentNumber: `P${base}${i}`,
        issueDate: '2026-12-15',
        warehouseCode: 'ALM-01',
        currencyCode: 'PEN',
        pricesIncludeIgv: false,
        items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
      }),
      { headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' } },
    );
    if (purchase.status !== 201) throw new Error(`Seed compra ${i}: ${purchase.status} ${purchase.body}`);
    purchaseIds.push(purchase.json('id'));

    const quote = http.post(
      `${BASE}/api/v1/sales/quotes`,
      JSON.stringify({
        kind: 'COTIZACION',
        customerDocType: '6',
        customerDocNumber: '20100070970',
        customerName: `CLIENTE ESCALABILIDAD ${i}`,
        validUntil: '2027-01-15',
        items: [{ sku: 'CEM-SOL-01', description: 'Cemento', quantity: 1, unitPrice: 118 }],
      }),
      { headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' } },
    );
    if (quote.status !== 201) throw new Error(`Seed cotizacion ${i}: ${quote.status} ${quote.body}`);
    quoteIds.push(quote.json('id'));
  }

  return { token: adminToken, createdAt: Date.now(), purchaseIds, quoteIds };
}

let token = null;
let refreshAt = 0;

export default function (data) {
  if (!token) {
    token = data.token;
    refreshAt = data.createdAt + 10 * 60 * 1000 + (__VU % 120) * 1000;
  }
  if (Date.now() > refreshAt) {
    token = login();
    refreshAt = Date.now() + 10 * 60 * 1000 + (__VU % 120) * 1000;
  }

  const bucket = (__VU * 37 + __ITER) % 100;

  if (bucket < 20) {
    call('GET', '/api/v1/purchases', undefined, 'purchases_list');
    return;
  }
  if (bucket < 30) {
    const id = data.purchaseIds[(__VU + __ITER) % data.purchaseIds.length];
    call('GET', `/api/v1/purchases/${id}`, undefined, 'purchase_detail');
    return;
  }
  if (bucket < 40) {
    call('GET', '/api/v1/purchases/payables', undefined, 'purchases_payables');
    return;
  }
  if (bucket < 50) {
    call('GET', '/api/v1/sales/quotes', undefined, 'quotes_list');
    return;
  }
  if (bucket < 55) {
    call('GET', '/api/v1/sales/cash-closures/summary?date=2026-12-15', undefined, 'cash_summary');
    return;
  }
  if (bucket < 60) {
    call('GET', '/api/v1/purchase-orders', undefined, 'purchase_orders_list');
    return;
  }
  if (bucket < 65) {
    call('GET', '/api/v1/purchases/suppliers/20100070970/statement?limit=100&offset=0', undefined, 'supplier_statement');
    return;
  }
  if (bucket < 70) {
    call('GET', '/api/v1/sales/cash-closures', undefined, 'cash_closure_list');
    return;
  }
  if (bucket < 80) {
    call('POST', '/api/v1/purchases', {
      supplierDocNumber: '20100070970',
      supplierName: 'PROVEEDOR ESCALABILIDAD S.A.C.',
      documentTypeCode: '01',
      documentSerial: 'F001',
      documentNumber: uniqueDoc('T'),
      issueDate: '2026-12-15',
      warehouseCode: 'ALM-01',
      currencyCode: 'PEN',
      pricesIncludeIgv: false,
      items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
    }, 'purchase_create', [201]);
    return;
  }
  if (bucket < 85) {
    call('POST', '/api/v1/purchase-orders', {
      supplierDocNumber: '20100070970',
      supplierName: 'PROVEEDOR ESCALABILIDAD S.A.C.',
      issueDate: '2026-12-15',
      items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
    }, 'purchase_order_create', [201]);
    return;
  }
  if (bucket < 90) {
    const created = call('POST', '/api/v1/purchases', {
      supplierDocNumber: '20100070970',
      supplierName: 'PROVEEDOR ESCALABILIDAD S.A.C.',
      documentTypeCode: '01',
      documentSerial: 'F001',
      documentNumber: uniqueDoc('L'),
      issueDate: '2026-12-15',
      warehouseCode: 'ALM-01',
      currencyCode: 'PEN',
      pricesIncludeIgv: false,
      items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
    }, 'purchase_lifecycle_create', [201]);
    if (created.status !== 201) return;
    const id = created.json('id');
    const received = call('POST', `/api/v1/purchases/${id}/receive`, {}, 'purchase_receive', [200]);
    if (received.status !== 200) return;
    call('POST', `/api/v1/purchases/${id}/pay`, {
      amount: 118,
      paymentDate: '2026-12-15',
      paymentMethod: 'EFECTIVO',
    }, 'purchase_pay', [200]);
    return;
  }
  if (bucket < 95) {
    call('POST', '/api/v1/sales/quotes', {
      kind: 'COTIZACION',
      customerDocType: '6',
      customerDocNumber: '20100070970',
      customerName: 'CLIENTE ESCALABILIDAD S.A.C.',
      validUntil: '2027-01-15',
      items: [{ sku: 'CEM-SOL-01', description: 'Cemento', quantity: 1, unitPrice: 118 }],
    }, 'quote_create', [201]);
    return;
  }
  const quoteId = data.quoteIds[(__VU + __ITER) % data.quoteIds.length];
  call('PATCH', `/api/v1/sales/quotes/${quoteId}/status`, { status: 'ENVIADA' }, 'quote_status', [200]);
}
