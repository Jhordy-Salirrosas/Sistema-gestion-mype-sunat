#!/usr/bin/env node
/**
 * Pruebas de integridad bajo concurrencia para Compras y Ventas.
 * Se ejecutan contra el sistema levantado; cada escenario usa datos únicos.
 *
 * Uso:
 *  BASE_URL=http://localhost:3300 \
 *  DATABASE_URL=postgresql://postgres:test@localhost:5435/escalabilidad_cv \
 *  PGSSLMODE=disable \
 *  node test/load/compras-ventas/integrity-concurrency.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';

const BASE = process.env.BASE_URL || 'http://localhost:3300';
const DATABASE_URL = process.env.DATABASE_URL;
const OUT = process.env.OUT || 'test/evidencia/escalabilidad-compras-ventas/resultados/concurrency-integrity.json';
if (!DATABASE_URL) throw new Error('Falta DATABASE_URL');

const pool = new pg.Pool({ connectionString: DATABASE_URL, ssl: false });
const runId = Date.now();
const companyId = process.env.COMPANY_ID || '5eaccb4e-a6ec-4f23-9909-85fe7fc9a87e';

const login = async () => {
  const r = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: process.env.EMAIL || 'admin@mype.pe', password: process.env.PASSWORD || 'Password123!#' }),
  });
  if (!r.ok) throw new Error(`Login ${r.status}: ${await r.text()}`);
  return (await r.json()).accessToken;
};

const token = await login();
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const countStatuses = (rows) => rows.reduce((acc, row) => {
  const key = String(row.status);
  acc[key] = (acc[key] || 0) + 1;
  return acc;
}, {});
const post = (path, body) => fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
const patch = (path, body) => fetch(`${BASE}${path}`, { method: 'PATCH', headers, body: JSON.stringify(body) });
const jsonSafe = async (r) => { try { return await r.json(); } catch { return null; } };
const results = { runId, baseUrl: BASE, generatedAt: new Date().toISOString(), scenarios: {} };

// 1. 30 cotizaciones concurrentes
{
  const rows = await Promise.all(Array.from({ length: 30 }, (_, i) => post('/api/v1/sales/quotes', {
    kind: 'COTIZACION', customerDocType: '6', customerDocNumber: '20100070970',
    customerName: `CLIENTE CONCURRENCIA ${runId} ${i}`,
    items: [{ sku: 'CEM-SOL-01', description: 'Cemento', quantity: 1, unitPrice: 118 }],
  }).then(async (r) => ({ status: r.status, body: r.status < 300 ? await jsonSafe(r) : null }))));
  const numbers = rows.filter((x) => x.body?.quoteNumber).map((x) => x.body.quoteNumber);
  results.scenarios.quote_create = {
    requests: rows.length, statusCounts: countStatuses(rows), uniqueQuoteNumbers: new Set(numbers).size,
    ok: rows.every((x) => x.status === 201) && new Set(numbers).size === rows.length,
  };
}

// 2. 15 cierres de caja concurrentes para el mismo día
{
  const date = new Date(Date.UTC(2040, 0, 1) + (runId % 3000) * 86400000).toISOString().slice(0, 10);
  const rows = await Promise.all(Array.from({ length: 15 }, () => post('/api/v1/sales/cash-closures', {
    date, countedCash: 0, notes: `concurrencia ${runId}`,
  }).then((r) => ({ status: r.status }))));
  const db = await pool.query(`SELECT count(*)::int AS c FROM cash_closures WHERE company_id = $1 AND closure_date = $2::date`, [companyId, date]);
  results.scenarios.cash_close = {
    date, requests: rows.length, statusCounts: countStatuses(rows), closuresInDb: db.rows[0].c,
    ok: rows.filter((x) => x.status === 201).length === 1 && rows.filter((x) => x.status === 409).length === 14 && db.rows[0].c === 1,
  };
}

// 3. 15 compras concurrentes con el mismo comprobante
{
  const doc = `C${runId}`;
  const body = {
    supplierDocNumber: '20100070970', supplierName: 'PROVEEDOR CONCURRENCIA S.A.C.',
    documentTypeCode: '01', documentSerial: 'F001', documentNumber: doc,
    issueDate: '2026-12-15', warehouseCode: 'ALM-01', currencyCode: 'PEN', pricesIncludeIgv: false,
    items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  };
  const rows = await Promise.all(Array.from({ length: 15 }, () => post('/api/v1/purchases', body).then((r) => ({ status: r.status }))));
  const db = await pool.query(
    `SELECT count(*)::int AS c FROM national_purchases
     WHERE company_id=$1 AND supplier_doc_number='20100070970' AND document_type_code='01' AND document_serial='F001' AND document_number=$2`,
    [companyId, doc],
  );
  results.scenarios.purchase_duplicate = {
    documentNumber: doc, requests: rows.length, statusCounts: countStatuses(rows), purchasesInDb: db.rows[0].c,
    ok: countStatuses(rows)['201'] === 1 && countStatuses(rows)['409'] === 14 && db.rows[0].c === 1,
  };
}

// 4. 20 órdenes de compra concurrentes
{
  const rows = await Promise.all(Array.from({ length: 20 }, (_, i) => post('/api/v1/purchase-orders', {
    supplierDocNumber: '20100070970', supplierName: `PROVEEDOR OC CONCURRENCIA ${runId} ${i}`,
    issueDate: '2026-12-15', items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  }).then(async (r) => ({ status: r.status, body: r.status < 300 ? await jsonSafe(r) : null }))));
  const numbers = rows.filter((x) => x.body?.orderNumber).map((x) => x.body.orderNumber);
  results.scenarios.purchase_order_create = {
    requests: rows.length, statusCounts: countStatuses(rows), uniqueOrderNumbers: new Set(numbers).size,
    ok: rows.every((x) => x.status === 201) && new Set(numbers).size === rows.length,
  };
}

// 5. 10 recepciones concurrentes de la misma compra
{
  const purchase = await (await post('/api/v1/purchases', {
    supplierDocNumber: '20100070970', supplierName: 'PROVEEDOR RECEPCION CONCURRENCIA S.A.C.',
    documentTypeCode: '01', documentSerial: 'F001', documentNumber: `R${runId}`,
    issueDate: '2026-12-15', warehouseCode: 'ALM-01', currencyCode: 'PEN', pricesIncludeIgv: false,
    items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  })).json();
  const rows = await Promise.all(Array.from({ length: 10 }, () => post(`/api/v1/purchases/${purchase.id}/receive`, {}).then((r) => ({ status: r.status }))));
  const db = await pool.query(
    `SELECT p.purchase_number, COALESCE(SUM(i.received_quantity),0)::float AS received
     FROM national_purchases p LEFT JOIN national_purchase_items i ON i.purchase_id=p.id WHERE p.id=$1 GROUP BY p.purchase_number`,
    [purchase.id],
  );
  const movements = await pool.query(
    `SELECT count(*)::int AS c FROM inventory_movements WHERE company_id=$1 AND source_reference_id LIKE $2`,
    [companyId, `${purchase.purchaseNumber}:%`],
  );
  results.scenarios.receive_concurrency = {
    purchaseNumber: purchase.purchaseNumber, requests: rows.length, statusCounts: countStatuses(rows),
    receivedQuantity: db.rows[0]?.received ?? 0, inventoryMovements: movements.rows[0].c,
    ok: countStatuses(rows)['200'] === 1 && countStatuses(rows)['400'] === 9 && (db.rows[0]?.received ?? 0) === 1 && movements.rows[0].c === 1,
  };
}

// 6. 10 pagos concurrentes de la misma compra
{
  const purchase = await (await post('/api/v1/purchases', {
    supplierDocNumber: '20100070970', supplierName: 'PROVEEDOR PAGO CONCURRENCIA S.A.C.',
    documentTypeCode: '01', documentSerial: 'F001', documentNumber: `Y${runId}`,
    issueDate: '2026-12-15', warehouseCode: 'ALM-01', currencyCode: 'PEN', pricesIncludeIgv: false,
    items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  })).json();
  const rows = await Promise.all(Array.from({ length: 10 }, () => post(`/api/v1/purchases/${purchase.id}/pay`, {
    amount: 118, paymentDate: '2026-12-15', paymentMethod: 'EFECTIVO',
  }).then((r) => ({ status: r.status }))));
  const paid = await pool.query(`SELECT paid_amount::float AS paid, status FROM national_purchases WHERE id=$1`, [purchase.id]);
  const treasury = await pool.query(
    `SELECT count(*)::int AS c, COALESCE(SUM(amount),0)::float AS total FROM treasury_movements WHERE company_id=$1 AND source_reference_id=$2`,
    [companyId, purchase.purchaseNumber],
  );
  const entries = await pool.query(
    `SELECT count(*)::int AS c FROM accounting_entries WHERE company_id=$1 AND source_reference_id LIKE $2`,
    [companyId, `PAGO-${purchase.purchaseNumber}-%`],
  );
  results.scenarios.payment_concurrency = {
    purchaseNumber: purchase.purchaseNumber, requests: rows.length, statusCounts: countStatuses(rows),
    paidAmount: paid.rows[0]?.paid ?? 0, treasuryMovements: treasury.rows[0].c, treasuryTotal: treasury.rows[0].total,
    paymentAccountingEntries: entries.rows[0].c,
    ok: countStatuses(rows)['200'] === 1 && countStatuses(rows)['400'] === 9 && (paid.rows[0]?.paid ?? 0) === 118
      && treasury.rows[0].c === 1 && treasury.rows[0].total === 118 && entries.rows[0].c === 1,
  };
}

// 7. 20 compras concurrentes de documentos distintos
{
  const rows = await Promise.all(Array.from({ length: 20 }, (_, i) => post('/api/v1/purchases', {
    supplierDocNumber: '20100070970', supplierName: `PROVEEDOR MASIVO ${runId} ${i}`,
    documentTypeCode: '01', documentSerial: 'F001', documentNumber: `M${runId}${i}`,
    issueDate: '2026-12-15', warehouseCode: 'ALM-01', currencyCode: 'PEN', pricesIncludeIgv: false,
    items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  }).then(async (r) => ({ status: r.status, body: r.status < 300 ? await jsonSafe(r) : null }))));
  const numbers = rows.filter((x) => x.body?.purchaseNumber).map((x) => x.body.purchaseNumber);
  results.scenarios.purchase_create_many = {
    requests: rows.length, statusCounts: countStatuses(rows), uniquePurchaseNumbers: new Set(numbers).size,
    ok: rows.every((x) => x.status === 201) && new Set(numbers).size === rows.length,
  };
}

// 8. 10 notas de crédito concurrentes sobre la misma compra
{
  const purchase = await (await post('/api/v1/purchases', {
    supplierDocNumber: '20100070970', supplierName: 'PROVEEDOR NOTA CONCURRENCIA S.A.C.',
    documentTypeCode: '01', documentSerial: 'F001', documentNumber: `N${runId}`,
    issueDate: '2026-12-15', warehouseCode: 'ALM-01', currencyCode: 'PEN', pricesIncludeIgv: false,
    items: [{ sku: 'CEM-SOL-01', quantity: 1, unitCost: 100 }],
  })).json();
  const rows = await Promise.all(Array.from({ length: 10 }, () => post(`/api/v1/purchases/${purchase.id}/credit-notes`, {
    amount: 60, reason: 'Prueba de concurrencia',
  }).then((r) => ({ status: r.status }))));
  const notes = await pool.query(
    `SELECT count(*)::int AS c, COALESCE(SUM(amount),0)::float AS total,
            count(DISTINCT note_number)::int AS numbers
     FROM supplier_credit_notes WHERE company_id=$1 AND purchase_id=$2`,
    [companyId, purchase.id],
  );
  const updated = await pool.query(`SELECT credit_amount::float AS credit, status FROM national_purchases WHERE id=$1`, [purchase.id]);
  results.scenarios.credit_note_concurrency = {
    purchaseNumber: purchase.purchaseNumber, requests: rows.length, statusCounts: countStatuses(rows),
    notesInDb: notes.rows[0].c, noteNumbers: notes.rows[0].numbers, creditedAmount: notes.rows[0].total,
    purchaseCredit: updated.rows[0]?.credit ?? null, purchaseStatus: updated.rows[0]?.status ?? null,
    ok: countStatuses(rows)['201'] === 1 && countStatuses(rows)['400'] === 9 && notes.rows[0].c === 1
      && notes.rows[0].numbers === 1 && notes.rows[0].total === 60 && updated.rows[0]?.credit === 60
      && updated.rows[0]?.status === 'PAGO_PARCIAL',
  };
}

// 9. Estado de los datos del tenant al cierre
{
  const db = await pool.query(
    `SELECT (SELECT count(*)::int FROM national_purchases WHERE company_id=$1) AS purchases,
            (SELECT count(DISTINCT purchase_number)::int FROM national_purchases WHERE company_id=$1) AS purchase_numbers,
            (SELECT count(*)::int FROM sales_quotes WHERE company_id=$1) AS quotes,
            (SELECT count(DISTINCT quote_number)::int FROM sales_quotes WHERE company_id=$1) AS quote_numbers,
            (SELECT count(*)::int FROM accounting_entries WHERE company_id=$1) AS entries,
            (SELECT count(DISTINCT (period || ':' || entry_number))::int FROM accounting_entries WHERE company_id=$1) AS entry_numbers`,
    [companyId],
  );
  results.globalData = db.rows[0];
}
results.ok = Object.values(results.scenarios).every((s) => s.ok) && results.globalData.purchases === results.globalData.purchase_numbers
  && results.globalData.quotes === results.globalData.quote_numbers && results.globalData.entries === results.globalData.entry_numbers;
results.generatedAt = new Date().toISOString();

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
await pool.end();
