#!/usr/bin/env node
/**
 * Pruebas locales de Seguridad (§3.2.2 — solo casos parciales/no verificados):
 *  - 3.3 Formato de errores RFC 7807 (Problem Details):
 *        Verifica estructura RFC 7807 (type, title, status, detail, instance)
 *        Y encabezado HTTP Content-Type: application/problem+json en 404, 401, 400 y 403.
 *  - 3.4 Firma digital, soporte PKCS#12:
 *        Verifica carga, validación de vigencia/RUC/contraseña y firma XMLDSig UBL 2.1
 *        usando un certificado PKCS#12 de prueba generado localmente (sin cert real ni clave SOL).
 *
 * Uso:
 *   BASE_URL=http://localhost:3201 \
 *     node test/evidencia/seccion5-pruebas-faltantes/scripts/03_seguridad_3_3_rfc7807_y_3_4_pkcs12.mjs
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const forge = require('node-forge');
const { SignedXml } = require('xml-crypto');
const { DOMParser } = require('@xmldom/xmldom');

const { CertificateService } = require(resolve('dist/modules/sunat/certificate.service.js'));
const { SignatureService } = require(resolve('dist/modules/sunat/signature.service.js'));

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3201').replace(/\/$/, '');
const OUT_JSON =
  process.env.OUT_JSON ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/03_seguridad_3_3_y_3_4.json';

function generateLocalTestPkcs12(ruc, password) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const attrs = [
    { name: 'commonName', value: 'EMPRESA PRUEBA LOCAL PKCS12' },
    { name: 'countryName', value: 'PE' },
    { shortName: 'ST', value: 'Lima' },
    { name: 'localityName', value: 'Lima' },
    { name: 'organizationName', value: 'SYNC-SUNAT TEST LOCAL' },
    { name: 'description', value: ruc },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    generateLocalKeyId: true,
    friendlyName: 'cert-prueba-local',
  });
  const der = forge.asn1.toDer(asn1).getBytes();
  return forge.util.encode64(der);
}

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login fallo para ${email}: HTTP ${res.status}`);
  return (await res.json()).accessToken;
}

async function runCase33() {
  console.log('=== CASO 3.3: Formato de errores RFC 7807 (Problem Details) ===');
  const adminToken = await login('admin@mype.pe', 'Password123!#');
  const contadorToken = await login('contador@mype.pe', 'Password123!#');

  const probes = [
    {
      nombre: '404 Ruta inexistente',
      method: 'GET',
      path: '/api/v1/sire/error-test',
      headers: {},
      expectedStatus: 404,
    },
    {
      nombre: '401 Acceso sin token',
      method: 'GET',
      path: '/api/v1/sire/configuracion/status',
      headers: {},
      expectedStatus: 401,
    },
    {
      nombre: '400 Validacion de entrada',
      method: 'POST',
      path: '/api/v1/invoices',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({}),
      expectedStatus: 400,
    },
    {
      nombre: '403 Rol no autorizado (CONTADOR -> /sire/mapeo-contable)',
      method: 'GET',
      path: '/api/v1/sire/mapeo-contable',
      headers: { Authorization: `Bearer ${contadorToken}` },
      expectedStatus: 403,
    },
  ];

  const requiredFields = ['type', 'title', 'status', 'detail', 'instance'];
  const results = [];

  for (const p of probes) {
    const res = await fetch(`${BASE_URL}${p.path}`, {
      method: p.method,
      headers: p.headers,
      body: p.body,
    });
    const contentType = res.headers.get('content-type') || '';
    const rawBody = await res.text();
    let json = null;
    try { json = JSON.parse(rawBody); } catch {}
    const presentFields = json ? requiredFields.filter((f) => json[f] !== undefined && json[f] !== null) : [];
    const hasProblemJsonMediaType = contentType.toLowerCase().includes('application/problem+json');
    const structureOk = res.status === p.expectedStatus && presentFields.length === requiredFields.length;

    const item = {
      escenario: p.nombre,
      request: `${p.method} ${p.path}`,
      expected_status: p.expectedStatus,
      actual_status: res.status,
      content_type: contentType,
      uses_application_problem_json: hasProblemJsonMediaType,
      rfc7807_fields_present: presentFields,
      structure_ok: structureOk,
      body: json ?? rawBody.slice(0, 300),
    };
    results.push(item);
    console.log(
      `  [${p.nombre}] HTTP=${res.status} | Content-Type="${contentType}" | application/problem+json=${hasProblemJsonMediaType} | fields=${presentFields.join(',')}`,
    );
  }

  const allStructureOk = results.every((r) => r.structure_ok);
  const allMediaTypeOk = results.every((r) => r.uses_application_problem_json);
  const veredicto = allStructureOk && allMediaTypeOk ? 'PASS' : allStructureOk ? 'PARCIAL' : 'FAIL';

  console.log(
    `[3.3] Veredicto: ${veredicto} (estructura_RFC7807=${allStructureOk}, media_type_problem_json=${allMediaTypeOk})\n`,
  );

  return {
    caso: '3.3 Formato de errores RFC 7807 (Problem Details)',
    definicion_informe:
      'Parcial en §3.2.2: estructura RFC 7807 (type, title, status, detail, instance) y encabezado Content-Type: application/problem+json.',
    veredicto,
    estructura_rfc7807_completa: allStructureOk,
    media_type_application_problem_json: allMediaTypeOk,
    sondas: results,
  };
}

async function runCase34() {
  console.log('=== CASO 3.4: Firma digital, soporte PKCS#12 (certificado local de prueba) ===');
  const testRuc = '20601234567';
  const testPass = 'ClavePruebaLocalPkcs12_2026!';
  const p12Base64 = generateLocalTestPkcs12(testRuc, testPass);

  const certService = new CertificateService();
  const sigService = new SignatureService(certService);

  // 1) Carga y validacion de PKCS#12 de prueba
  const loaded = certService.validarYCargarCertificado(p12Base64, testPass, testRuc);
  console.log(
    `  [3.4.1] PKCS#12 cargado OK | issuerRuc=${loaded.issuerRuc} | validFrom=${loaded.validFrom.toISOString()} | validTo=${loaded.validTo.toISOString()} | daysRemaining=${loaded.daysRemaining}`,
  );

  // 2) Inspeccion (sin exponer clave privada)
  const inspected = certService.inspectCertificate({
    companyId: 'test-local-company',
    ruc: testRuc,
    version: 1,
    certificate: { base64: p12Base64, password: testPass },
  });
  console.log(
    `  [3.4.2] inspectCertificate OK | identificador=${inspected.identificador.slice(0, 25)}... | daysRemaining=${inspected.daysRemaining}`,
  );

  // 3) Rechazo de contraseña incorrecta
  let wrongPassRejected = false;
  let wrongPassMsg = '';
  try {
    certService.validarYCargarCertificado(p12Base64, 'contrasena_incorrecta', testRuc);
  } catch (err) {
    wrongPassRejected = true;
    wrongPassMsg = err instanceof Error ? err.message : String(err);
  }
  console.log(`  [3.4.3] Contraseña incorrecta rechazada=${wrongPassRejected} | msg="${wrongPassMsg}"`);

  // 4) Rechazo de RUC distinto al certificado
  let wrongRucRejected = false;
  let wrongRucMsg = '';
  try {
    certService.validarYCargarCertificado(p12Base64, testPass, '20100070970');
  } catch (err) {
    wrongRucRejected = true;
    wrongRucMsg = err instanceof Error ? err.message : String(err);
  }
  console.log(`  [3.4.4] RUC no coincidente rechazado=${wrongRucRejected} | msg="${wrongRucMsg}"`);

  // 5) Firma XMLDSig de comprobante UBL 2.1 de prueba y verificacion criptografica
  const sampleXmlPath = resolve('fixtures/sunat-invoice/factura-ubl21.xml');
  const sampleXml = readFileSync(sampleXmlPath, 'utf8');
  const signResult = sigService.signXml(sampleXml, {
    companyId: 'test-local-company',
    ruc: testRuc,
    version: 1,
    certificate: { base64: p12Base64, password: testPass },
  });

  const signedDoc = new DOMParser().parseFromString(signResult.signedXml, 'text/xml');
  const sigNode =
    signedDoc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0] ||
    signedDoc.getElementsByTagName('ds:Signature')[0] ||
    signedDoc.getElementsByTagName('Signature')[0];

  let xmlSigValid = false;
  let verifyError = null;
  try {
    const verifier = new SignedXml({ publicCert: loaded.certificatePem });
    verifier.loadSignature(sigNode);
    xmlSigValid = verifier.checkSignature(signResult.signedXml);
  } catch (err) {
    verifyError = err instanceof Error ? err.message : String(err);
  }

  console.log(
    `  [3.4.5] Firma XMLDSig UBL 2.1 | signatureId=${signResult.signatureId} | digestLen=${signResult.digestValue?.length} | sigLen=${signResult.signatureValue?.length} | checkSignature=${xmlSigValid}`,
  );
  if (verifyError) console.log(`  [3.4.5] verifyError=${verifyError}`);

  const allOk =
    Boolean(loaded.certificatePem) &&
    Boolean(loaded.privateKeyPem) &&
    loaded.issuerRuc === testRuc &&
    wrongPassRejected &&
    wrongRucRejected &&
    Boolean(signResult.digestValue) &&
    Boolean(signResult.signatureValue) &&
    xmlSigValid;

  const veredicto = allOk ? 'PASS' : 'FAIL';
  console.log(`[3.4] Veredicto: ${veredicto}\n`);

  return {
    caso: '3.4 Firma digital, soporte PKCS#12',
    definicion_informe:
      'No verificada en §3.2.2: verificación de soporte PKCS#12 (carga X.509/RSA, controles de contraseña y RUC, y firma XMLDSig UBL 2.1) con certificado de prueba local sin certificado real ni clave SOL.',
    veredicto,
    certificado_usado: 'Autofirmado RSA-2048 generado en memoria para prueba local (RUC ficticio 20601234567)',
    validacion_carga_pkcs12: {
      ok: Boolean(loaded.certificatePem && loaded.privateKeyPem),
      issuerRuc: loaded.issuerRuc,
      validFrom: loaded.validFrom.toISOString(),
      validTo: loaded.validTo.toISOString(),
      daysRemaining: loaded.daysRemaining,
      fingerprint_sha256_prefix: inspected.identificador.slice(0, 32),
    },
    control_contrasena_incorrecta: {
      rechazada: wrongPassRejected,
      mensaje: wrongPassMsg,
    },
    control_ruc_no_coincidente: {
      rechazado: wrongRucRejected,
      mensaje: wrongRucMsg,
    },
    firma_xmldsig_ubl21: {
      fixture_xml: 'fixtures/sunat-invoice/factura-ubl21.xml',
      signature_id: signResult.signatureId,
      digest_value_presente: Boolean(signResult.digestValue),
      signature_value_presente: Boolean(signResult.signatureValue),
      verificacion_criptografica_checkSignature: xmlSigValid,
      verify_error: verifyError,
    },
  };
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`[SEG] Inicio: ${startedAt} | BASE_URL=${BASE_URL}\n`);
  const case33 = await runCase33();
  const case34 = await runCase34();

  const report = {
    fecha_inicio_utc: startedAt,
    fecha_fin_utc: new Date().toISOString(),
    base_url: BASE_URL,
    caso_3_3_rfc7807: case33,
    caso_3_4_pkcs12: case34,
  };
  writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log(`[SEG] Resultados guardados en ${OUT_JSON}`);
}

main().catch((err) => {
  console.error('[SEG] ERROR FATAL:', err);
  process.exit(1);
});
