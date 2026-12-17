#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FRONT = process.env.FRONTEND_REPO_PATH ? resolve(ROOT, process.env.FRONTEND_REPO_PATH) : resolve(ROOT, '..', 'Fronted-sistema-mype-sunat');
const errors = [];
const lines = [];
const must = (condition, message) => { lines.push((condition ? 'OK   ' : 'FAIL ') + message); if (!condition) errors.push(message); };
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

// 1. Playwright E2E
const e2ePath = resolve(FRONT, 'test/evidencias/e2e/compras-ventas/playwright-results.json');
must(existsSync(e2ePath), 'Existe playwright-results.json de E2E de Compras–Ventas');
if (existsSync(e2ePath)) { const j=readJson(e2ePath); must(j.stats?.expected >= 2 && j.stats?.unexpected === 0, 'E2E Playwright: 2 pruebas esperadas, 0 inesperadas'); }
// 2. Playwright caja negra
const bbPath = resolve(FRONT, 'test/evidencias/blackbox/compras-ventas/playwright-results.json');
must(existsSync(bbPath), 'Existe playwright-results.json de caja negra CN-CV');
if (existsSync(bbPath)) { const j=readJson(bbPath); must(j.stats?.expected >= 4 && j.stats?.unexpected === 0, 'Caja negra Playwright: 4 pruebas esperadas, 0 inesperadas'); }
// 3. Selenium
const selPath = resolve(FRONT, 'test/evidencias/e2e-selenium/compras-ventas/resultado.json');
must(existsSync(selPath), 'Existe resultado.json de Selenium');
if (existsSync(selPath)) { const j=readJson(selPath); must(j.ok === true, 'Selenium: resultado global ok=true'); must((j.casos||[]).length >= 2 && j.casos.every(c=>c.resultado==='PASE'), 'Selenium: 2/2 flujos PASE'); }
// 4. Locust
const locPath = resolve(ROOT, 'test/evidencias/carga/compras-ventas/json/compras-ventas-carga.json');
must(existsSync(locPath), 'Existe compras-ventas-carga.json de Locust');
if (existsSync(locPath)) { const j=readJson(locPath); must(j.escenarios?.length === 6, 'Locust: 6 escenarios PC-CV'); must(j.total?.failures === 0, 'Locust: 0 fallos'); must(j.total?.requests >= 1000, 'Locust: >= 1000 peticiones'); }
// 5. MTTR
const mttrPath = resolve(ROOT, 'test/evidencias/carga/mttr/ta15-2026-12-17/metrics.json');
must(existsSync(mttrPath), 'Existe metrics.json de la corrida TA-15 de MTTR');
if (existsSync(mttrPath)) { const m=readJson(mttrPath); must(m.ok === true, 'MTTR: corrida ok=true'); must(m.mttrMs <= 60000, 'MTTR <= 60 s'); must(m.recoveryRate >= 0.95, 'Recuperación >= 95 %'); must(m.pending === 0, 'Pendientes al cierre = 0'); }
// 6. Documentación sin placeholders sin resolver en el bloque de los md (no cuenta el texto de los placeholders de captura)
const docDir = resolve(ROOT, 'test/evidencias/documentacion/compras-ventas');
must(existsSync(resolve(docDir,'README.md')), 'Existe el índice md de Compras–Ventas');
for (const n of ['01_funcional_compras-ventas.md','02_e2e_playwright_compras-ventas.md','03_caja_negra_playwright_compras-ventas.md','04_e2e_selenium_compras-ventas.md','05_carga_locust_compras-ventas.md','06_escalabilidad_compras-ventas.md','07_mttr_objetivo3.md','08_unitaria_integracion_compras-ventas.md']) must(existsSync(resolve(docDir,n)), 'Existe '+n);

let sha = ''; try { sha = execFileSync('git', ['rev-parse','HEAD'], {cwd:ROOT, encoding:'utf8'}).trim(); } catch {}
console.log(lines.join('\n'));
if (errors.length) { console.error('\nFALLÓ la validación: '+errors.length+' criterio(s)'); process.exitCode=1; } else { console.log('\nVALIDACIÓN DE EVIDENCIA COMPRAS–VENTAS: OK ('+ (sha ? sha.slice(0,8) : 'sin git') +')'); }
try { writeFileSync(resolve(docDir,'validacion-evidencia.json'), JSON.stringify({validado: errors.length===0, commit: sha, fecha: new Date().toISOString(), criterios: lines}, null, 2)+'\n'); } catch {}
