#!/usr/bin/env node
/**
 * Verificación reproducible de los seis casos funcionales de Ventas y Compras
 * ejecutados en la producción de pruebas de SYNC-SUNAT.
 *
 * No crea comprobantes: usa los registros de la ejecución del 16/12/2026.
 * El único POST es el caso 3.2 (RUC inválido), que debe responder 400 y no
 * debe persistir un comprobante.
 *
 * Variables obligatorias:
 *   FUNC_BASE_URL                 por defecto https://syncsunat.tech
 *   FUNC_FACTURADOR_EMAIL / PASSWORD
 *   FUNC_CONTADOR_EMAIL / PASSWORD
 *   FUNC_ADMIN_EMAIL / PASSWORD   para verificar los asientos contables
 */
const BASE = (process.env.FUNC_BASE_URL ?? 'https://syncsunat.tech').replace(/\/$/, '');

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

const credentials = {
  facturador: { email: required('FUNC_FACTURADOR_EMAIL'), password: required('FUNC_FACTURADOR_PASSWORD') },
  contador: { email: required('FUNC_CONTADOR_EMAIL'), password: required('FUNC_CONTADOR_PASSWORD') },
  admin: { email: required('FUNC_ADMIN_EMAIL'), password: required('FUNC_ADMIN_PASSWORD') },
};

async function login({ email, password }) {
  const res = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status !== 200) throw new Error(`Login falló para ${email}: ${res.status}`);
  return body.accessToken ?? body.data?.accessToken;
}

async function request(token, method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let payload;
  try { payload = JSON.parse(text); } catch { payload = text; }
  return { status: res.status, body: payload };
}

async function download(token, path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, bytes: bytes.length, contentType: res.headers.get('content-type') };
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

const log = (caseId, text) => console.log(`[${caseId}] ${text}`);
const results = {};
const t0 = Date.now();

try {
  const fact = await login(credentials.facturador);
  const cont = await login(credentials.contador);
  const admin = await login(credentials.admin);

  // 3.1 Factura F001-00000134
  const invoices = await request(fact, 'GET', '/api/v1/invoices?serie=F001&page=1&page_size=100');
  check(invoices.status === 200, `Listado de facturas respondió ${invoices.status}`);
  const invoice = (invoices.body.data ?? []).find((x) => x.numero === 'F001-00000134');
  check(invoice, 'No se encontró F001-00000134');
  const invoiceDetail = await request(fact, 'GET', `/api/v1/invoices/${invoice.id}`);
  check(invoiceDetail.status === 200, `Detalle de factura respondió ${invoiceDetail.status}`);
  const d = invoiceDetail.body;
  check(d.estado === 'ACEPTADO', `Factura no aceptada: ${d.estado}`);
  check(d.cliente_documento === '20481234566', 'Cliente de factura incorrecto');
  check(d.base_imponible === 100 && d.total_igv === 18 && d.monto_total === 118, 'Importes de factura incorrectos');
  check(d.cdr?.codigo === '0', `CDR de factura incorrecto: ${d.cdr?.codigo}`);
  const downloads = {
    xml: await download(fact, `/api/v1/invoices/${invoice.id}/xml`),
    cdr: await download(fact, `/api/v1/invoices/${invoice.id}/cdr`),
    pdf: await download(fact, `/api/v1/invoices/${invoice.id}/pdf`),
  };
  for (const [kind, file] of Object.entries(downloads)) {
    check(file.status === 200 && file.bytes > 0, `${kind} no descargado (${file.status}, ${file.bytes} bytes)`);
  }
  results['3.1'] = { estatus: 'PASE', factura: d.numero, estado: d.estado, base: d.base_imponible, igv: d.total_igv, total: d.monto_total, cdr: d.cdr, descargas: downloads };
  log('3.1', `${d.numero} ACEPTADO; base ${d.base_imponible}, IGV ${d.total_igv}, total ${d.monto_total}; XML/CDR/PDF descargados.`);

  // 3.2 RUC inválido: debe rechazar sin persistir
  const invalid = await request(fact, 'POST', '/api/v1/invoices/emitir', {
    tipo_comprobante: '01', serie: 'F001', fecha_emision: '2026-12-16', forma_pago: 'Contado', medio_pago: 'EFECTIVO',
    almacen: 'ALM-01', customer_identity_type: '6', customer_identity_number: '1234567890',
    customer_legal_name: 'CLIENTE PRUEBA RUC INVALIDO',
    items: [{ codigo: 'SRV-GRAV-01', descripcion: 'Servicio gravado de prueba para certificacion M1', unidad: 'ZZ', cantidad: 1, valorUnitario: 100, precioUnitario: 118, afectacion: '10' }],
  }, { 'Idempotency-Key': `evid-funcional-3-2-${Date.now()}` });
  check(invalid.status === 400, `RUC inválido no fue rechazado: ${invalid.status}`);
  check(String(invalid.body.detail ?? invalid.body.message ?? '').includes('Módulo 11'), 'El rechazo no corresponde a la validación de RUC');
  results['3.2'] = { estatus: 'PASE', httpStatusCode: invalid.status, detalle: invalid.body.detail ?? invalid.body.message };
  log('3.2', `HTTP ${invalid.status}: ${invalid.body.detail ?? invalid.body.message}`);

  // 3.3 Nota de crédito FC01-00000031
  const notes = await request(fact, 'GET', '/api/v1/invoices?serie=FC01&tipo=07&page=1&page_size=100');
  check(notes.status === 200, `Listado de notas respondió ${notes.status}`);
  const note = (notes.body.data ?? []).find((x) => x.numero === 'FC01-00000031');
  check(note, 'No se encontró FC01-00000031');
  const noteDetail = await request(fact, 'GET', `/api/v1/invoices/${note.id}`);
  const n = noteDetail.body;
  check(n.estado === 'ACEPTADO', `Nota no aceptada: ${n.estado}`);
  check(n.documento_afectado === 'F001-00000134', `Origen de nota incorrecto: ${n.documento_afectado}`);
  check(n.credit_debit_reason_code === '07', `Motivo de nota incorrecto: ${n.credit_debit_reason_code}`);
  check(n.monto_total === 82.6 && n.cdr?.codigo === '0', 'Importe o CDR de nota incorrecto');
  const saldo = await request(fact, 'GET', `/api/v1/invoices/${invoice.id}/saldo`);
  check(saldo.status === 200 && saldo.body.disponible === 35.4, `Saldo de origen inesperado: ${saldo.body?.disponible}`);
  results['3.3'] = { estatus: 'PASE', nota: n.numero, estado: n.estado, origen: n.documento_afectado, motivo: n.credit_debit_reason_code, total: n.monto_total, cdr: n.cdr, saldoOrigen: saldo.body.disponible };
  log('3.3', `${n.numero} ACEPTADO; origen ${n.documento_afectado}; motivo ${n.credit_debit_reason_code}; S/ ${n.monto_total}; saldo origen S/ ${saldo.body.disponible}.`);

  // 3.4 Archivos de la factura ya descargados arriba
  results['3.4'] = { estatus: 'PASE', comprobante: d.numero, archivos: downloads };
  log('3.4', `XML (${downloads.xml.bytes} B), CDR (${downloads.cdr.bytes} B) y PDF (${downloads.pdf.bytes} B) descargados.`);

  // 5.1 y 5.2 Estado de cuenta del proveedor y compra
  const statement = await request(cont, 'GET', '/api/v1/purchases/suppliers/20481234566/statement?limit=100&offset=0');
  check(statement.status === 200, `Estado de cuenta respondió ${statement.status}`);
  const purchase = (statement.body.purchases ?? []).find((x) => x.number === 'COM-97409185');
  check(purchase, 'La compra COM-97409185 no aparece en el estado de cuenta');
  check(purchase.document === 'F001-1234' && purchase.total === 1180 && purchase.balance === 1180, 'Datos de compra inesperados');
  check(statement.body.totals?.total === 1180 && statement.body.totals?.balance === 1180, 'Totales de estado de cuenta inesperados');
  results['5.1'] = { estatus: 'PASE', compra: purchase.number, documento: purchase.document, total: purchase.total, saldo: purchase.balance, estado: purchase.status };
  results['5.2'] = { estatus: 'PASE', proveedor: '20481234566', total: statement.body.totals?.total, pagado: statement.body.totals?.paid, saldo: statement.body.totals?.balance, compras: statement.body.purchases?.length };
  log('5.1', `${purchase.number} REGISTRADA; total S/ ${purchase.total}; saldo S/ ${purchase.balance}.`);
  log('5.2', `Estado de cuenta: total S/ ${statement.body.totals?.total}, pagado S/ ${statement.body.totals?.paid}, saldo S/ ${statement.body.totals?.balance}.`);

  // Asientos contables 44 (factura), 45 (nota) y 46 (compra)
  const entries = await request(admin, 'GET', '/api/v1/accounting/entries?period=2026-12');
  check(entries.status === 200, `Asientos respondieron ${entries.status}`);
  const list = entries.body.data ?? entries.body;
  const entryFor = (id) => (list ?? []).find((e) => e.sourceReferenceId === id);
  const entryInvoice = entryFor(invoice.id);
  const entryNote = entryFor(note.id);
  const entryPurchase = entryFor('COM-97409185');
  check(entryInvoice?.entryNumber === 44 && entryInvoice?.status === 'ASENTADO', 'Asiento 44 de factura no encontrado');
  check(entryNote?.entryNumber === 45 && entryNote?.status === 'ASENTADO', 'Asiento 45 de nota no encontrado');
  check(entryPurchase?.entryNumber === 46 && entryPurchase?.status === 'ASENTADO', 'Asiento 46 de compra no encontrado');
  results['contabilidad'] = {
    factura: { entryNumber: entryInvoice.entryNumber, estado: entryInvoice.status },
    nota: { entryNumber: entryNote.entryNumber, estado: entryNote.status },
    compra: { entryNumber: entryPurchase.entryNumber, estado: entryPurchase.status },
  };
  log('contabilidad', `Asientos ${entryInvoice.entryNumber}, ${entryNote.entryNumber} y ${entryPurchase.entryNumber} ASENTADOS.`);

  console.log(JSON.stringify({ ok: true, base: BASE, generadoEn: new Date().toISOString(), duracionMs: Date.now() - t0, resultados: results }, null, 2));
} catch (error) {
  console.error(`FALLO: ${error.message}`);
  console.log(JSON.stringify({ ok: false, base: BASE, generadoEn: new Date().toISOString(), duracionMs: Date.now() - t0, resultados: results, error: error.message }, null, 2));
  process.exitCode = 1;
}
