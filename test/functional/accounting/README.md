# Pruebas funcionales — Contabilidad

Recorridos por HTTP de los casos de uso del módulo contable (`CF-CON-01` a `CF-CON-07`).
Usan PostgreSQL real y se **omiten** si no existe `TEST_DATABASE_URL`.

## Ejecución

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm test -- test/functional/accounting
```

Resultado esperado: **7 suites, 30 pruebas aprobadas**.

## Requisitos

* Node.js 24.
* PostgreSQL 16 con las migraciones aplicadas (`npx prisma migrate deploy`).
* No hace falta ejecutar el seed del PCGE: cada suite siembra las cuentas que necesita.

Cuentas: `121`, `1212`, `12121`, `70111`, `401111`, entre otras; se crean con `upsert` y solo se
borran las cuentas que la suite dio de alta.

Evidencias por caso: [`test/evidencias/functional/README-accounting.md`](../../evidencias/functional/README-accounting.md).
