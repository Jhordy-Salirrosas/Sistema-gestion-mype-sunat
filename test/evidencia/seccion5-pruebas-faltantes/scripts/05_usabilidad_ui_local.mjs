#!/usr/bin/env node
/**
 * Pruebas locales automatizables de Usabilidad y Accesibilidad básica (Sección 5):
 *  - Ejecuta flujos críticos reales en la interfaz web local (Vite + React + Tailwind)
 *    contra el backend local usando Google Chrome headless vía Playwright.
 *  - Mide tiempos de carga/tarea automatizados, verifica retroalimentación visual
 *    (estado de cola/resiliencia, SIRE, emisión), verifica clases Tailwind aplicadas
 *    y ejecuta auditoría básica de accesibilidad DOM (landmarks, headings, labels,
 *    alt en imágenes, botones sin nombre accesible, atributo lang y título).
 *  - Toma capturas PNG reales en test/evidencia/seccion5-pruebas-faltantes/capturas/.
 *  - NO inventa puntajes SUS ni pruebas con usuarios reales (se declaran No demostrados).
 *
 * Uso:
 *   FRONTEND_URL=http://localhost:5173 CHROME_BIN=/usr/bin/google-chrome \
 *     NODE_PATH=/tmp/frontend-usabilidad/node_modules \
 *     node test/evidencia/seccion5-pruebas-faltantes/scripts/05_usabilidad_ui_local.mjs
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/frontend-usabilidad/node_modules/playwright');

const FRONTEND_URL = (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
const CHROME_BIN = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const CAP_DIR =
  process.env.CAP_DIR || 'test/evidencia/seccion5-pruebas-faltantes/capturas';
const OUT_JSON =
  process.env.OUT_JSON ||
  'test/evidencia/seccion5-pruebas-faltantes/datos/05_usabilidad_ui_local.json';

async function auditA11y(page, viewName) {
  return page.evaluate((view) => {
    const htmlLang = document.documentElement.getAttribute('lang') || '';
    const title = document.title || '';
    const headings = Array.from(document.querySelectorAll('h1, h2, h3')).map((h) => ({
      tag: h.tagName.toLowerCase(),
      text: (h.textContent || '').trim().slice(0, 80),
    }));
    const h1Count = document.querySelectorAll('h1').length;
    const landmarks = {
      main: document.querySelectorAll('main').length,
      nav: document.querySelectorAll('nav').length,
      header: document.querySelectorAll('header').length,
      aside: document.querySelectorAll('aside').length,
    };
    const imgs = Array.from(document.querySelectorAll('img'));
    const imgsMissingAlt = imgs.filter((img) => !img.hasAttribute('alt')).length;

    const buttons = Array.from(document.querySelectorAll('button'));
    const buttonsWithoutName = buttons.filter((btn) => {
      const txt = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || '').trim();
      const titleAttr = (btn.getAttribute('title') || '').trim();
      return !txt && !aria && !titleAttr;
    }).length;

    const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter(
      (el) => el.getAttribute('type') !== 'hidden',
    );
    const inputsWithoutLabel = inputs.filter((el) => {
      const id = el.getAttribute('id');
      const hasForLabel = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
      const wrappedInLabel = Boolean(el.closest('label'));
      const aria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
      const placeholder = Boolean(el.getAttribute('placeholder'));
      return !hasForLabel && !wrappedInLabel && !aria && !placeholder;
    }).length;

    // Verificar si Tailwind CSS esta activo (estilos computados no por defecto)
    const bodyStyle = window.getComputedStyle(document.body);
    const tailwindDetected =
      document.querySelectorAll('[class*="flex"], [class*="grid"], [class*="bg-"], [class*="text-"]').length > 10;

    return {
      vista: view,
      url: window.location.pathname,
      html_lang: htmlLang,
      document_title: title,
      h1_count: h1Count,
      headings_sample: headings.slice(0, 8),
      landmarks,
      total_imgs: imgs.length,
      imgs_sin_alt: imgsMissingAlt,
      total_buttons: buttons.length,
      buttons_sin_nombre_accesible: buttonsWithoutName,
      total_inputs: inputs.length,
      inputs_sin_etiqueta_o_aria: inputsWithoutLabel,
      tailwind_clases_detectadas: tailwindDetected,
      font_family: bodyStyle.fontFamily,
      overflow_horizontal_px: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    };
  }, viewName);
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log(`[USAB] Inicio: ${startedAt} | FRONTEND_URL=${FRONTEND_URL}`);

  const browser = await chromium.launch({
    executablePath: CHROME_BIN,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const failedNetwork = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200));
  });
  page.on('pageerror', (err) => pageErrors.push(String(err).slice(0, 200)));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon')) {
      failedNetwork.push(`${res.status()} ${res.url()}`);
    }
  });

  const flows = [];

  // Flujo 1: Carga de Login + Autenticacion real contra backend local
  const tLogin0 = performance.now();
  await page.goto(`${FRONTEND_URL}/login`, { waitUntil: 'networkidle', timeout: 30_000 });
  const loginLoadMs = Number((performance.now() - tLogin0).toFixed(2));
  const loginA11y = await auditA11y(page, 'Login');
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_01_login.png`, fullPage: false });
  console.log(`[USAB] Flujo 1 (Login render): ${loginLoadMs} ms | url=${page.url()}`);

  const tAuth0 = performance.now();
  const emailInput = page.locator('input[type="email"], input[name="email"]').first();
  const passInput = page.locator('input[type="password"], input[name="password"]').first();
  await emailInput.fill('admin@mype.pe');
  await passInput.fill('Password123!#');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
  const authTaskMs = Number((performance.now() - tAuth0).toFixed(2));
  const postLoginA11y = await auditA11y(page, 'Dashboard inicial');
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_02_dashboard.png`, fullPage: false });
  console.log(`[USAB] Flujo 1b (Login -> Dashboard): ${authTaskMs} ms | url=${page.url()}`);
  flows.push({
    flujo: 'Autenticación y acceso al panel principal',
    tiempo_carga_login_ms: loginLoadMs,
    tiempo_autenticacion_ms: authTaskMs,
    url_destino: new URL(page.url()).pathname,
    ok: !page.url().includes('/login'),
    capturas: ['capturas/usabilidad_01_login.png', 'capturas/usabilidad_02_dashboard.png'],
    accesibilidad_login: loginA11y,
    accesibilidad_dashboard: postLoginA11y,
  });

  // Helper de navegacion SPA (mantiene la sesion en memoria de Zustand sin recargar el documento)
  async function navigateSpa(targetPath, menuGroupTexts = []) {
    // 1) Intentar click directo si el enlace ya es visible
    const link = page.locator(`a[href="${targetPath}"]`).first();
    if (!(await link.isVisible().catch(() => false))) {
      for (const label of menuGroupTexts) {
        const groupBtn = page.locator('aside button, nav button').filter({ hasText: label }).first();
        if (await groupBtn.isVisible().catch(() => false)) {
          await groupBtn.click().catch(() => {});
          await page.waitForTimeout(250);
          if (await link.isVisible().catch(() => false)) break;
        }
      }
    }
    if (await link.isVisible().catch(() => false)) {
      await link.click();
    } else {
      // Fallback SPA pushState + popstate sin recargar el documento
      await page.evaluate((p) => {
        window.history.pushState({}, '', p);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, targetPath);
    }
    await page.waitForTimeout(1000);
    await page.waitForLoadState('networkidle').catch(() => {});
  }

  // Flujo 2: Monitor Outbox y CDR (/invoices/monitor)
  const tMon0 = performance.now();
  await navigateSpa('/invoices/monitor', ['Facturación', 'Comprobantes', 'Ventas']);
  const monMs = Number((performance.now() - tMon0).toFixed(2));
  const monA11y = await auditA11y(page, 'Monitor Outbox y CDR');
  const monText = await page.evaluate(() => (document.body.innerText || '').slice(0, 600));
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_03_monitor_outbox.png`, fullPage: false });
  console.log(`[USAB] Flujo 2 (Monitor Outbox y CDR): ${monMs} ms | url=${page.url()}`);
  flows.push({
    flujo: 'Monitor Outbox y CDR (/invoices/monitor)',
    tiempo_tarea_ms: monMs,
    url_destino: new URL(page.url()).pathname,
    ok: !page.url().includes('/login') && monText.length > 50,
    capturas: ['capturas/usabilidad_03_monitor_outbox.png'],
    accesibilidad: monA11y,
  });

  // Flujo 3: Panel de Resiliencia (/resiliencia)
  const tRes0 = performance.now();
  await navigateSpa('/resiliencia', ['Usuarios', 'Resiliencia', 'Administración', 'Seguridad']);
  const resMs = Number((performance.now() - tRes0).toFixed(2));
  const resA11y = await auditA11y(page, 'Panel de Resiliencia');
  const resText = await page.evaluate(() => (document.body.innerText || '').slice(0, 600));
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_04_panel_resiliencia.png`, fullPage: false });
  console.log(`[USAB] Flujo 3 (Panel de Resiliencia): ${resMs} ms | url=${page.url()}`);
  flows.push({
    flujo: 'Panel de Resiliencia (/resiliencia)',
    tiempo_tarea_ms: resMs,
    url_destino: new URL(page.url()).pathname,
    ok: !page.url().includes('/login') && resText.length > 50,
    capturas: ['capturas/usabilidad_04_panel_resiliencia.png'],
    accesibilidad: resA11y,
  });

  // Flujo 4: Emision de Comprobantes (/invoices/emision)
  const tEmi0 = performance.now();
  await navigateSpa('/invoices/emision', ['Facturación', 'Comprobantes']);
  const emiMs = Number((performance.now() - tEmi0).toFixed(2));
  const emiA11y = await auditA11y(page, 'Emisión de Comprobantes');
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_05_emision.png`, fullPage: false });
  console.log(`[USAB] Flujo 4 (Emisión de Comprobantes): ${emiMs} ms | url=${page.url()}`);
  flows.push({
    flujo: 'Emisión de Comprobantes (/invoices/emision)',
    tiempo_tarea_ms: emiMs,
    url_destino: new URL(page.url()).pathname,
    ok: !page.url().includes('/login'),
    capturas: ['capturas/usabilidad_05_emision.png'],
    accesibilidad: emiA11y,
  });

  // Flujo 5: Vista responsive movil (390x844) sobre Panel de Resiliencia
  await navigateSpa('/resiliencia', ['Usuarios', 'Resiliencia']);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const mobileA11y = await auditA11y(page, 'Resiliencia vista móvil 390x844');
  await page.screenshot({ path: `${CAP_DIR}/usabilidad_06_movil_resiliencia.png`, fullPage: false });
  console.log(`[USAB] Flujo 5 (Responsive móvil 390x844): url=${page.url()} | overflow_x=${mobileA11y.overflow_horizontal_px} px`);
  flows.push({
    flujo: 'Verificación responsive móvil (390x844)',
    url_destino: new URL(page.url()).pathname,
    overflow_horizontal_px: mobileA11y.overflow_horizontal_px,
    ok: !page.url().includes('/login') && mobileA11y.overflow_horizontal_px <= 2,
    capturas: ['capturas/usabilidad_06_movil_resiliencia.png'],
    accesibilidad: mobileA11y,
  });

  await browser.close();

  const report = {
    fecha_inicio_utc: startedAt,
    fecha_fin_utc: new Date().toISOString(),
    frontend_url: FRONTEND_URL,
    navegador: CHROME_BIN,
    flujos_automatizados: flows,
    errores_consola: consoleErrors.slice(0, 15),
    errores_pagina: pageErrors.slice(0, 15),
    respuestas_http_4xx_5xx: failedNetwork.slice(0, 15),
    limitaciones_declaradas: [
      'Puntaje SUS (>= 80) NO DEMOSTRADO: requiere aplicación del cuestionario System Usability Scale a usuarios humanos reales de MYPES; no se simulan ni inventan puntajes.',
      'Tasa de éxito 5/5 tareas con usuarios reales NO DEMOSTRADA: los tiempos medidos corresponden a navegación y ejecución automatizada en navegador headless sobre entorno local, no a pruebas moderadas con usuarios finales.',
    ],
  };

  writeFileSync(OUT_JSON, JSON.stringify(report, null, 2));
  console.log(`\n[USAB] Resultados guardados en ${OUT_JSON}`);
}

main().catch((err) => {
  console.error('[USAB] ERROR FATAL:', err);
  process.exit(1);
});
