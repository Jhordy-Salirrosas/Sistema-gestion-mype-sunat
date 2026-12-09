# Evidencia de Pruebas E2E — Módulo M1 (`invoices`)

## Escenario

Ejecución secuencial (`--runInBand`) de las 3 suites End-to-End del módulo M1 (`test/e2e/invoices`) sobre la base sincronizada de `main`, mediante `test/jest-e2e.json` (`test/e2e/setupEnv.ts`) y PostgreSQL 18.3 local (`ta13_test`). Los mocks de `QueueService` en `invoiceQuery.e2e-spec.ts` e `invoices.e2e-spec.ts` ya incluyen `registerSirePeriodsWorker` y `registerSirePeriodsDlqWorker`.

## Datos técnicos

- **Módulo evaluado:** M1 (`test/e2e/invoices`)
- **Comando de ejecución:** `npm run test:evidencias:e2e`
  - Expansión en `package.json`: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config ./test/jest-e2e.json --runInBand test/e2e/invoices --json --outputFile=test/evidencias/e2e/resultados.json`
- **Configuración Jest:** `test/jest-e2e.json` (`setupFiles: ["<rootDir>/e2e/setupEnv.ts"]`)
- **Variables de entorno locales aplicadas:** `RUN_D1_DB_TESTS=1`, `TEST_DATABASE_URL`, `DATABASE_URL` y `D1_TEST_DATABASE_URL` hacia `postgresql://postgres@127.0.0.1:5432/ta13_test`
- **Runtime:** Node.js `v26.13.0`, Jest `30.5.2`, PostgreSQL `18.3`
- **Timestamp de inicio (UTC):** `2026-12-09T17:13:55.924Z`
- **Archivo JSON generado:** `test/evidencias/e2e/resultados.json`
- **Tabulación derivada:** `test/evidencias/tabulacion.md`

## Salidas

- **Suites ejecutadas:** 3 totales — **1 pasada**, **2 fallidas**, **0 omitidas**
- **Casos ejecutados:** 24 totales — **11 pasados**, **13 fallidos**, **0 omitidos** (tasa de aprobación de casos: **45.83%**)
- **Duración registrada:** 12.96 s
- **Código de salida del proceso:** `1` (`success: false`)

### Detalle por suite

1. `test/e2e/invoices/issuer-config.e2e-spec.ts` — **PASS** (**10 pasados / 0 fallidos**):
   - Valida configuración fiscal del emisor (`D1`) end-to-end contra PostgreSQL 18 local (`ta13_test`).
2. `test/e2e/invoices/invoiceQuery.e2e-spec.ts` — **FAIL** (**1 pasado / 9 fallidos**):
   - El caso `responde 401 sin token` aprueba; los 9 casos autenticados reciben HTTP `500` porque `AuthGuard` delega ahora en `SessionMembershipService.resolve`, el cual consulta `prisma.user.findFirst(...)` contra el doble en memoria `prismaDoble` que no declara el modelo `user` ni `companyRole`.
3. `test/e2e/invoices/invoices.e2e-spec.ts` — **FAIL** (**0 pasados / 4 fallidos**):
   - Falla al inicializar `NativeJwtAdapter` con `Error: JWT_SECRET no está configurada. La autenticación no puede arrancar sin un secreto propio.`, ya que el spec pasa `{ get: () => undefined }` como `ConfigService` en su `beforeAll`.
   - *Nota:* ambas suites preexistentes se dejaron intactas fuera de la verificación de `QueueService` para no enmascarar desfases reales respecto al endurecimiento actual de `AuthGuard` y `NativeJwtAdapter`.

## Resultado

- **Estado reportado por Jest:** **FAIL** (`1/3` suites aprobadas; `11/24` casos aprobados).
- Los resultados reales y las causas exactas en `invoiceQuery.e2e-spec.ts` e `invoices.e2e-spec.ts` quedan registrados sin alteraciones en `test/evidencias/e2e/resultados.json` y `test/evidencias/tabulacion.md`.
