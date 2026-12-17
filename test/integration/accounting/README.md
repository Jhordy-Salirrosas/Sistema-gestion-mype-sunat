# Pruebas de integración — Contabilidad

Costuras de persistencia, períodos y concurrencia (`CI-CON-01` a `CI-CON-08`).
Usan PostgreSQL real y se **omiten** si no existe `TEST_DATABASE_URL`.

## Ejecución

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm test -- test/integration/accounting
```

Resultado esperado: **8 suites, 22 pruebas aprobadas**.

## Requisitos

* Node.js 24.
* PostgreSQL 16 con las migraciones aplicadas (`npx prisma migrate deploy`).
* No hace falta ejecutar el seed del PCGE: cada suite siembra las cuentas que necesita.
* `test/jest-integration.json` incluye `accounting` en su `testRegex`.

Evidencias por caso: [`test/evidencias/integracion/README-accounting.md`](../../evidencias/integracion/README-accounting.md).
