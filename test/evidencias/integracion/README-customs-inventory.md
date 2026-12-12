# Evidencias de pruebas Integración — Importaciones e Inventario / Kardex

Resultado de la corrida: **34/34 pruebas aprobadas** en 13 casos (3.9 min).

## Estructura

```
test/evidencias/integracion/
├── customs/logs/<CASO>.log   Salida completa de Jest por caso
├── customs/json/<CASO>.json  Resultado JSON de Jest por caso
├── inventory/logs|json/      Idem para inventario
└── resumen-ejecucion.json    Consolidado con estado y duración por caso
```

## Cómo se generan

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm run test:evidencias:integration
```

Cada caso se ejecuta por separado con `--json --outputFile`, de modo que el `.json` y el `.log` corresponden exactamente a ese caso.

## Índice de casos

| Caso | Escenarios | Resultado | Duración | Evidencias |
|---|---|---|---|---|
| `CI-IMP-01` | 3 | APROBADO (3/3) | 18.7s | [json](customs/json/CI-IMP-01.json) · [log](customs/logs/CI-IMP-01.log) |
| `CI-IMP-02` | 3 | APROBADO (3/3) | 17.7s | [json](customs/json/CI-IMP-02.json) · [log](customs/logs/CI-IMP-02.log) |
| `CI-IMP-03` | 3 | APROBADO (3/3) | 20.6s | [json](customs/json/CI-IMP-03.json) · [log](customs/logs/CI-IMP-03.log) |
| `CI-IMP-04` | 3 | APROBADO (3/3) | 17.4s | [json](customs/json/CI-IMP-04.json) · [log](customs/logs/CI-IMP-04.log) |
| `CI-IMP-05` | 3 | APROBADO (3/3) | 18.5s | [json](customs/json/CI-IMP-05.json) · [log](customs/logs/CI-IMP-05.log) |
| `CI-IMP-06` | 3 | APROBADO (3/3) | 18.3s | [json](customs/json/CI-IMP-06.json) · [log](customs/logs/CI-IMP-06.log) |
| `CI-INV-01` | 2 | APROBADO (2/2) | 17.3s | [json](inventory/json/CI-INV-01.json) · [log](inventory/logs/CI-INV-01.log) |
| `CI-INV-02` | 2 | APROBADO (2/2) | 17.9s | [json](inventory/json/CI-INV-02.json) · [log](inventory/logs/CI-INV-02.log) |
| `CI-INV-03` | 2 | APROBADO (2/2) | 17.5s | [json](inventory/json/CI-INV-03.json) · [log](inventory/logs/CI-INV-03.log) |
| `CI-INV-04` | 2 | APROBADO (2/2) | 17.3s | [json](inventory/json/CI-INV-04.json) · [log](inventory/logs/CI-INV-04.log) |
| `CI-INV-05` | 3 | APROBADO (3/3) | 17.9s | [json](inventory/json/CI-INV-05.json) · [log](inventory/logs/CI-INV-05.log) |
| `CI-INV-06` | 2 | APROBADO (2/2) | 18.4s | [json](inventory/json/CI-INV-06.json) · [log](inventory/logs/CI-INV-06.log) |
| `CI-INV-07` | 3 | APROBADO (3/3) | 18.9s | [json](inventory/json/CI-INV-07.json) · [log](inventory/logs/CI-INV-07.log) |

## Requisitos del entorno

* PostgreSQL 16 local con la base de pruebas migrada (96 migraciones).
* `TEST_DATABASE_URL` apuntando a esa base; sin la variable las suites se auto-omiten.
* Si aparece `ColumnNotFound`/P2022, ejecutar `node test/functional/support/alignTestSchema.cjs` (alinea el esquema con `prisma/schema`).
* Las suites crean y eliminan su propia empresa; si una corrida se interrumpe, `node test/functional/support/purgeTestCompanies.cjs` borra los restos de empresas de prueba.

Documento principal: [Documentacion-Pruebas-Integracion.md](../../../Documentacion-Pruebas-Integracion.md)
