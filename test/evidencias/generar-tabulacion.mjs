import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..', '..');

const CAPAS = [
  {
    clave: 'unitaria',
    titulo: 'Unitaria (M1)',
    jsonRelativo: 'test/evidencias/unitaria/resultados.json',
    principal: true,
  },
  {
    clave: 'integracion',
    titulo: 'Integración (M1)',
    jsonRelativo: 'test/evidencias/integracion/resultados.json',
    principal: true,
  },
  {
    clave: 'e2e',
    titulo: 'E2E (M1)',
    jsonRelativo: 'test/evidencias/e2e/resultados.json',
    principal: true,
  },
  {
    clave: 'blackbox',
    titulo: 'Blackbox API (M1)',
    jsonRelativo: 'test/evidencias/blackbox/resultados.json',
    principal: false,
  },
];

const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

function stripAnsi(texto) {
  return String(texto ?? '').replace(ANSI_RE, '');
}

function toRelPath(rawPath) {
  if (!rawPath) return '';
  const rel = relative(REPO_ROOT, rawPath);
  if (!rel.startsWith('..')) {
    return rel.replace(/\\/g, '/');
  }
  return String(rawPath).replace(/\\/g, '/');
}

function sanitizeMessage(msg) {
  const clean = stripAnsi(msg).replaceAll(REPO_ROOT, '.').replace(/\\/g, '/');
  const lines = clean
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        Boolean(l) &&
        !l.startsWith('at ') &&
        !/^(?:>?\s*\d+\s*\||\|)/.test(l),
    );
  return (lines.slice(0, 3).join(' · ') || 'Sin detalle')
    .slice(0, 240)
    .replace(/\|/g, '\\|');
}

function formatPct(passed, total) {
  if (!total) return '0.00%';
  return `${((passed / total) * 100).toFixed(2)}%`;
}

function formatSec(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms) || ms < 0) return 'N/D';
  return `${(ms / 1000).toFixed(2)} s`;
}

function summarizeReport(capa) {
  const absPath = join(REPO_ROOT, capa.jsonRelativo);
  if (!existsSync(absPath)) {
    return {
      ...capa,
      disponible: false,
    };
  }

  const raw = JSON.parse(readFileSync(absPath, 'utf8'));
  const testResults = Array.isArray(raw.testResults) ? raw.testResults : [];

  const startTime = typeof raw.startTime === 'number' ? raw.startTime : null;
  const endTimes = testResults
    .map((s) => (typeof s.endTime === 'number' ? s.endTime : null))
    .filter((v) => v !== null);
  const maxEnd = endTimes.length > 0 ? Math.max(...endTimes) : null;
  const durationMs =
    startTime !== null && maxEnd !== null ? Math.max(0, maxEnd - startTime) : null;

  const suitesTotal = Number(raw.numTotalTestSuites ?? testResults.length ?? 0);
  const suitesPassed = Number(raw.numPassedTestSuites ?? 0);
  const suitesFailed = Number(raw.numFailedTestSuites ?? 0);
  const suitesPending = Number(raw.numPendingTestSuites ?? 0);

  const testsTotal = Number(raw.numTotalTests ?? 0);
  const testsPassed = Number(raw.numPassedTests ?? 0);
  const testsFailed = Number(raw.numFailedTests ?? 0);
  const testsPending = Number(raw.numPendingTests ?? 0);
  const testsTodo = Number(raw.numTodoTests ?? 0);

  const suites = testResults.map((suite) => {
    const assertions = Array.isArray(suite.assertionResults)
      ? suite.assertionResults
      : [];
    const passed = assertions.filter((a) => a.status === 'passed').length;
    const failed = assertions.filter((a) => a.status === 'failed').length;
    const pending = assertions.filter(
      (a) => a.status === 'pending' || a.status === 'skipped' || a.status === 'disabled',
    ).length;
    const suiteDur =
      typeof suite.startTime === 'number' && typeof suite.endTime === 'number'
        ? Math.max(0, suite.endTime - suite.startTime)
        : null;

    return {
      file: toRelPath(suite.name),
      status: suite.status ?? 'unknown',
      passed,
      failed,
      pending,
      total: assertions.length,
      durationMs: suiteDur,
      runtimeError: suite.status === 'failed' && assertions.length === 0 ? suite.message : null,
      assertions: assertions.map((a) => ({
        fullName: a.fullName || [...(a.ancestorTitles ?? []), a.title].filter(Boolean).join(' › '),
        title: a.title ?? '',
        ancestorTitles: a.ancestorTitles ?? [],
        status: a.status ?? 'unknown',
        duration: typeof a.duration === 'number' ? a.duration : null,
        failureMessages: Array.isArray(a.failureMessages) ? a.failureMessages : [],
      })),
    };
  });

  return {
    ...capa,
    disponible: true,
    success: Boolean(raw.success),
    startTimeIso: startTime !== null ? new Date(startTime).toISOString() : 'N/D',
    durationMs,
    suitesTotal,
    suitesPassed,
    suitesFailed,
    suitesPending,
    testsTotal,
    testsPassed,
    testsFailed,
    testsPending,
    testsTodo,
    suites,
  };
}

function sumGroup(items) {
  const disponibles = items.filter((i) => i.disponible);
  return {
    suitesTotal: disponibles.reduce((acc, i) => acc + i.suitesTotal, 0),
    suitesPassed: disponibles.reduce((acc, i) => acc + i.suitesPassed, 0),
    suitesFailed: disponibles.reduce((acc, i) => acc + i.suitesFailed, 0),
    suitesPending: disponibles.reduce((acc, i) => acc + i.suitesPending, 0),
    testsTotal: disponibles.reduce((acc, i) => acc + i.testsTotal, 0),
    testsPassed: disponibles.reduce((acc, i) => acc + i.testsPassed, 0),
    testsFailed: disponibles.reduce((acc, i) => acc + i.testsFailed, 0),
    testsPending: disponibles.reduce((acc, i) => acc + i.testsPending, 0),
    durationMs: disponibles.reduce((acc, i) => acc + (i.durationMs ?? 0), 0),
  };
}

function buildMarkdown(resumenes) {
  const lines = [];
  lines.push('# Tabulación de Evidencias — Módulo M1 (`invoices`)');
  lines.push('');
  lines.push(
    '> Documento generado automáticamente por `test/evidencias/generar-tabulacion.mjs` únicamente a partir de los archivos `resultados.json` emitidos por Jest.',
  );
  lines.push('');
  lines.push('## 1. Resumen por tipo de prueba');
  lines.push('');
  lines.push(
    '| Tipo de prueba | Fuente JSON | Ejecución (UTC) | Suites (Total / Pasadas / Fallidas / Omitidas) | Casos (Total / Pasados / Fallidos / Omitidos) | Tasa de éxito (casos) | Duración | Estado |',
  );
  lines.push(
    '| --- | --- | --- | --- | --- | ---: | ---: | --- |',
  );

  for (const r of resumenes) {
    if (!r.disponible) {
      lines.push(
        `| ${r.titulo} | \`${r.jsonRelativo}\` | N/D | N/D | N/D | N/D | N/D | NO EJECUTADA |`,
      );
      continue;
    }
    const estado = r.success ? 'PASS' : 'FAIL';
    lines.push(
      `| ${r.titulo} | \`${r.jsonRelativo}\` | \`${r.startTimeIso}\` | ${r.suitesTotal} / ${r.suitesPassed} / ${r.suitesFailed} / ${r.suitesPending} | ${r.testsTotal} / ${r.testsPassed} / ${r.testsFailed} / ${r.testsPending} | ${formatPct(r.testsPassed, r.testsTotal)} | ${formatSec(r.durationMs)} | **${estado}** |`,
    );
  }

  const principales = resumenes.filter((r) => r.principal);
  const subPrincipales = sumGroup(principales);
  const subTodos = sumGroup(resumenes);

  lines.push(
    `| **Subtotal (Unitaria + Integración + E2E)** | — | — | **${subPrincipales.suitesTotal} / ${subPrincipales.suitesPassed} / ${subPrincipales.suitesFailed} / ${subPrincipales.suitesPending}** | **${subPrincipales.testsTotal} / ${subPrincipales.testsPassed} / ${subPrincipales.testsFailed} / ${subPrincipales.testsPending}** | **${formatPct(subPrincipales.testsPassed, subPrincipales.testsTotal)}** | **${formatSec(subPrincipales.durationMs)}** | **${subPrincipales.suitesFailed === 0 && subPrincipales.testsFailed === 0 ? 'PASS' : 'FAIL'}** |`,
  );

  if (resumenes.some((r) => !r.principal && r.disponible)) {
    lines.push(
      `| **Total General (incluyendo Blackbox API)** | — | — | **${subTodos.suitesTotal} / ${subTodos.suitesPassed} / ${subTodos.suitesFailed} / ${subTodos.suitesPending}** | **${subTodos.testsTotal} / ${subTodos.testsPassed} / ${subTodos.testsFailed} / ${subTodos.testsPending}** | **${formatPct(subTodos.testsPassed, subTodos.testsTotal)}** | **${formatSec(subTodos.durationMs)}** | **${subTodos.suitesFailed === 0 && subTodos.testsFailed === 0 ? 'PASS' : 'FAIL'}** |`,
    );
  }

  lines.push('');

  const blackbox = resumenes.find((r) => r.clave === 'blackbox');
  if (blackbox?.disponible) {
    lines.push('## 2. Desglose de Casos Blackbox API (Sanitización M1)');
    lines.push('');
    lines.push('| Categoría | Caso evaluado | Estado | Duración | Observación (salida real) |');
    lines.push('| --- | --- | --- | ---: | --- |');
    for (const suite of blackbox.suites) {
      for (const a of suite.assertions) {
        const categoria = (a.ancestorTitles[1] ?? a.ancestorTitles[0] ?? 'General').replace(/\|/g, '\\|');
        const caso = a.title.replace(/\|/g, '\\|');
        const estado = a.status === 'passed' ? 'PASS' : a.status === 'failed' ? '**FAIL**' : a.status.toUpperCase();
        const obs =
          a.status === 'failed'
            ? sanitizeMessage(a.failureMessages[0] ?? '')
            : 'Validado/rechazado correctamente por el backend';
        lines.push(
          `| ${categoria} | ${caso} | ${estado} | ${a.duration !== null ? `${a.duration} ms` : 'N/D'} | ${obs} |`,
        );
      }
    }
    lines.push('');
  }

  lines.push('## 3. Detalle de fallos y omisiones por tipo de prueba');
  lines.push('');

  for (const r of resumenes) {
    lines.push(`### ${r.titulo}`);
    lines.push('');
    if (!r.disponible) {
      lines.push(`- No existe el archivo \`${r.jsonRelativo}\`.`);
      lines.push('');
      continue;
    }

    const failedSuites = r.suites.filter((s) => s.status === 'failed');
    const pendingSuites = r.suites.filter(
      (s) => s.status === 'pending' || s.status === 'skipped' || s.pending > 0,
    );

    if (failedSuites.length === 0 && pendingSuites.length === 0) {
      lines.push(`- Todas las suites (${r.suitesPassed}/${r.suitesTotal}) y casos (${r.testsPassed}/${r.testsTotal}) aprobaron sin omisiones.`);
      lines.push('');
      continue;
    }

    if (failedSuites.length > 0) {
      lines.push(`- **Suites con fallos (${failedSuites.length}):**`);
      lines.push('');
      lines.push('| Archivo de suite | Casos (Pasados / Fallidos / Omitidos) | Primer fallo registrado |');
      lines.push('| --- | --- | --- |');
      for (const s of failedSuites) {
        const firstFailed = s.assertions.find((a) => a.status === 'failed');
        const detail = firstFailed
          ? `${firstFailed.title}: ${sanitizeMessage(firstFailed.failureMessages[0] ?? '')}`
          : sanitizeMessage(s.runtimeError ?? 'Error de ejecución de suite');
        lines.push(
          `| \`${s.file}\` | ${s.passed} / ${s.failed} / ${s.pending} | ${detail} |`,
        );
      }
      lines.push('');
    }

    if (pendingSuites.length > 0) {
      lines.push(`- **Suites con casos omitidos (${pendingSuites.length}):**`);
      for (const s of pendingSuites) {
        lines.push(`  - \`${s.file}\`: ${s.pending} omitido(s) de ${s.total}`);
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}

function main() {
  const resumenes = CAPAS.map(summarizeReport);
  const markdown = buildMarkdown(resumenes);
  const outputPath = join(__dirname, 'tabulacion.md');
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, markdown, 'utf8');
  console.log(`Tabulación generada en ${toRelPath(outputPath)}`);
}

main();
