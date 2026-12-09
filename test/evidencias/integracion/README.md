# Evidencia de Pruebas de Integración — Módulo M1 (`invoices`)

## Escenario

Ejecución secuencial (`--runInBand`) de las suites de integración del módulo M1 (`test/integration/invoices`) sobre la base actualizada de `main` contra PostgreSQL 18.3 local (`127.0.0.1:5432`, base `ta13_test` migrada con las 91 migraciones de Prisma y configurada en `TimeZone = America/Lima`) con el validador SFS Python operativo en Windows.

## Datos técnicos

- **Módulo evaluado:** M1 (`test/integration/invoices`)
- **Comando de ejecución:** `npm run test:evidencias:integracion`
  - Expansión en `package.json`: `node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/integration/invoices --json --outputFile=test/evidencias/integracion/resultados.json`
- **Variables de entorno locales aplicadas en la sesión:**
  - `TEST_DATABASE_URL`, `DATABASE_URL`, `PG_BOSS_URL` y `M1_AGGREGATE_TEST_DATABASE_URL` hacia `postgresql://postgres@127.0.0.1:5432/ta13_test`
- **Base de datos y runtime:** Node.js `v26.13.0`, Jest `30.5.2`, PostgreSQL `18.3 on x86_64-windows` (`TimeZone: America/Lima`)
- **Timestamp de inicio (UTC):** `2026-12-09T17:14:11.163Z`
- **Archivo JSON generado:** `test/evidencias/integracion/resultados.json`
- **Tabulación derivada:** `test/evidencias/tabulacion.md`

## Salidas

- **Suites ejecutadas:** 20 totales — **18 pasadas**, **2 fallidas**, **0 omitidas**
- **Casos ejecutados:** 116 totales — **99 pasados**, **17 fallidos**, **0 omitidos** (tasa de aprobación de casos: **85.34%**)
- **Duración registrada:** 114.75 s
- **Código de salida del proceso:** `1` (`success: false`)

### Suites aprobadas al 100% (18/20)

- `test/integration/invoices/aggregates.integration.spec.ts` (20/20)
- `test/integration/invoices/8c-summary-polling.integration.spec.ts` (7/7)
- `test/integration/invoices/detractionDeposits.integration.spec.ts` (6/6)
- `test/integration/invoices/batch-retry.integration.spec.ts` (2/2)
- `test/integration/invoices/cueva-debit-balance.integration.spec.ts` (3/3)
- `test/integration/invoices/rcCancellation.integration.spec.ts` (2/2)
- `test/integration/invoices/consolidado-inventory-classification.integration.spec.ts` (4/4)
- `test/integration/invoices/cueva-commercial-defaults.integration.spec.ts` (3/3)
- `test/integration/invoices/issuer-config.integration.spec.ts` (10/10)
- `test/integration/invoices/8b-ter-physical-02.integration.spec.ts` (6/6)
- `test/integration/invoices/8c-ra-reversal.integration.spec.ts` (4/4)
- `test/integration/invoices/8c-bridge-omission.integration.spec.ts` (4/4)
- `test/integration/invoices/parte7-concurrencia.integration.spec.ts` (12/12)
- `test/integration/invoices/8d-free-stock.integration.spec.ts` (7/7)
- `test/integration/invoices/pulidoDlq.integration.spec.ts` (1/1)
- `test/integration/invoices/8f-lengths.integration.spec.ts` (2/2)
- `test/integration/invoices/prevalidation.integration.spec.ts` (2/2)
- `test/integration/invoices/8f-series-limit.integration.spec.ts` (2/2)

### Detalle de los 2 fallos reales persistentes (no enmascarados)

1. `test/integration/invoices/outbox.integration.spec.ts` (2 pasados / **1 fallido**):
   - El caso de latencia concurrente (`con SUNAT caído, 9 de 10 facturas responden 202 en menos de 500 ms`) registró `4/10` respuestas bajo `800 ms` (rango observado: `531.6 ms` a `1170.6 ms`) en el entorno PostgreSQL local Windows.
2. `test/integration/invoices/notasSaldoHttp.integration.spec.ts` (0 pasados / **16 fallidos**):
   - El `beforeAll` crea una base temporal nueva (`notas_http_*`) y ejecuta `prisma migrate deploy`, fallando en la migración `20261118000100_roles_expansion_adoption` debido a que PostgreSQL 18 registra restricciones `NOT NULL` en `pg_constraint` (`contype = 'n'`), rompiendo la igualdad exacta de `pg_constraint` declarada en dicha migración histórica. No se modificó la migración ni la prueba.

## Resultado

- **Estado reportado por Jest:** **FAIL** (`18/20` suites aprobadas; `99/116` casos aprobados).
- Tanto `aggregates.integration.spec.ts` (`20/20`) como `8c-summary-polling.integration.spec.ts` (`7/7`) aprobaron íntegramente con PostgreSQL en `America/Lima` y SFS operativo; los 2 fallos restantes (`outbox` latencia local y `notasSaldoHttp` por `prisma migrate deploy` en PG 18) quedan documentados fielmente.
