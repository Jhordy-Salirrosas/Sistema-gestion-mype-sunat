# Evidencias de pruebas Funcionales — Contabilidad

Resultado de la corrida: **30/30 pruebas aprobadas** en 7 casos.

## Estructura

```
test/evidencias/functional/
├── customs/logs|json/       Importaciones (compañero)
├── inventory/logs|json/     Inventario y Kardex (compañero)
├── accounting/logs|json/    Contabilidad (este módulo)
└── resumen-ejecucion.json   Consolidado con estado y duración por caso
```

## Cómo ejecutar

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm test -- test/functional/accounting
```

Resultado esperado: **7 suites y 30 pruebas aprobadas**.

## Cómo se generan

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm run test:evidencias:functional
```

Cada caso se ejecuta por separado con `--json --outputFile`, de modo que el `.json` y el `.log`
corresponden exactamente a ese caso. El runner (`test/evidencias/ejecutar-evidencias-pruebas.mjs`)
incluye el módulo `accounting`.

## Índice de casos

| Caso | Escenarios | Resultado | Duración | Evidencias |
|---|---|---|---|---|
| `CF-CON-01` | 5 | APROBADO (5/5) | 4.5s | [json](accounting/json/CF-CON-01.json) · [log](accounting/logs/CF-CON-01.log) |
| `CF-CON-02` | 5 | APROBADO (5/5) | 4.4s | [json](accounting/json/CF-CON-02.json) · [log](accounting/logs/CF-CON-02.log) |
| `CF-CON-03` | 3 | APROBADO (3/3) | 4.2s | [json](accounting/json/CF-CON-03.json) · [log](accounting/logs/CF-CON-03.log) |
| `CF-CON-04` | 3 | APROBADO (3/3) | 4.4s | [json](accounting/json/CF-CON-04.json) · [log](accounting/logs/CF-CON-04.log) |
| `CF-CON-05` | 5 | APROBADO (5/5) | 4.6s | [json](accounting/json/CF-CON-05.json) · [log](accounting/logs/CF-CON-05.log) |
| `CF-CON-06` | 4 | APROBADO (4/4) | 4.3s | [json](accounting/json/CF-CON-06.json) · [log](accounting/logs/CF-CON-06.log) |
| `CF-CON-07` | 5 | APROBADO (5/5) | 4.5s | [json](accounting/json/CF-CON-07.json) · [log](accounting/logs/CF-CON-07.log) |

## Requisitos del entorno

* PostgreSQL 16 local con la base de pruebas migrada (`npx prisma migrate deploy`).
* La variable `TEST_DATABASE_URL` debe apuntar a esa base; sin ella las suites se omiten.
* No hace falta ejecutar el seed del PCGE: cada suite siembra las cuentas que usa y las limpia al
  terminar.
* Para regenerar las evidencias, además, las variables de entorno de pruebas (`API_KEY`, `JWT_SECRET`,
  `SOL_CREDENTIALS_ENCRYPTION_KEY`, `RUC_EMISOR`, `CERT_PASSWORD`, `CERT_BASE64`, `SUPABASE_URL`,
  `SUPABASE_KEY`) o el `.env` del repositorio.
