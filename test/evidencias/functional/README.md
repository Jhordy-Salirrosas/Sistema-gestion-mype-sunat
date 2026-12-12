# Evidencias de pruebas Funcionales — Importaciones e Inventario / Kardex

Resultado de la corrida: **75/75 pruebas aprobadas** en 25 casos (6.9 min).

## Estructura

```
test/evidencias/functional/
├── customs/logs/<CASO>.log   Salida completa de Jest por caso
├── customs/json/<CASO>.json  Resultado JSON de Jest por caso
├── inventory/logs|json/      Idem para inventario
└── resumen-ejecucion.json    Consolidado con estado y duración por caso
```

## Cómo se generan

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm run test:evidencias:functional
```

Cada caso se ejecuta por separado con `--json --outputFile`, de modo que el `.json` y el `.log` corresponden exactamente a ese caso.

## Índice de casos

| Caso | Escenarios | Resultado | Duración | Evidencias |
|---|---|---|---|---|
| `CF-IMP-01` | 3 | APROBADO (3/3) | 14.5s | [json](customs/json/CF-IMP-01.json) · [log](customs/logs/CF-IMP-01.log) |
| `CF-IMP-02` | 3 | APROBADO (3/3) | 18.5s | [json](customs/json/CF-IMP-02.json) · [log](customs/logs/CF-IMP-02.log) |
| `CF-IMP-03` | 3 | APROBADO (3/3) | 15.3s | [json](customs/json/CF-IMP-03.json) · [log](customs/logs/CF-IMP-03.log) |
| `CF-IMP-04` | 3 | APROBADO (3/3) | 18.5s | [json](customs/json/CF-IMP-04.json) · [log](customs/logs/CF-IMP-04.log) |
| `CF-IMP-05` | 3 | APROBADO (3/3) | 17.7s | [json](customs/json/CF-IMP-05.json) · [log](customs/logs/CF-IMP-05.log) |
| `CF-IMP-06` | 3 | APROBADO (3/3) | 17.8s | [json](customs/json/CF-IMP-06.json) · [log](customs/logs/CF-IMP-06.log) |
| `CF-IMP-07` | 3 | APROBADO (3/3) | 16.4s | [json](customs/json/CF-IMP-07.json) · [log](customs/logs/CF-IMP-07.log) |
| `CF-IMP-08` | 3 | APROBADO (3/3) | 16s | [json](customs/json/CF-IMP-08.json) · [log](customs/logs/CF-IMP-08.log) |
| `CF-IMP-09` | 3 | APROBADO (3/3) | 16.1s | [json](customs/json/CF-IMP-09.json) · [log](customs/logs/CF-IMP-09.log) |
| `CF-IMP-10` | 3 | APROBADO (3/3) | 15s | [json](customs/json/CF-IMP-10.json) · [log](customs/logs/CF-IMP-10.log) |
| `CF-IMP-11` | 3 | APROBADO (3/3) | 15.6s | [json](customs/json/CF-IMP-11.json) · [log](customs/logs/CF-IMP-11.log) |
| `CF-IMP-12` | 3 | APROBADO (3/3) | 18.7s | [json](customs/json/CF-IMP-12.json) · [log](customs/logs/CF-IMP-12.log) |
| `CF-IMP-13` | 3 | APROBADO (3/3) | 16.5s | [json](customs/json/CF-IMP-13.json) · [log](customs/logs/CF-IMP-13.log) |
| `CF-IMP-14` | 3 | APROBADO (3/3) | 17.1s | [json](customs/json/CF-IMP-14.json) · [log](customs/logs/CF-IMP-14.log) |
| `CF-INV-01` | 3 | APROBADO (3/3) | 15.8s | [json](inventory/json/CF-INV-01.json) · [log](inventory/logs/CF-INV-01.log) |
| `CF-INV-02` | 3 | APROBADO (3/3) | 15.3s | [json](inventory/json/CF-INV-02.json) · [log](inventory/logs/CF-INV-02.log) |
| `CF-INV-03` | 3 | APROBADO (3/3) | 16.3s | [json](inventory/json/CF-INV-03.json) · [log](inventory/logs/CF-INV-03.log) |
| `CF-INV-04` | 3 | APROBADO (3/3) | 16.1s | [json](inventory/json/CF-INV-04.json) · [log](inventory/logs/CF-INV-04.log) |
| `CF-INV-05` | 3 | APROBADO (3/3) | 16.5s | [json](inventory/json/CF-INV-05.json) · [log](inventory/logs/CF-INV-05.log) |
| `CF-INV-06` | 3 | APROBADO (3/3) | 16.3s | [json](inventory/json/CF-INV-06.json) · [log](inventory/logs/CF-INV-06.log) |
| `CF-INV-07` | 3 | APROBADO (3/3) | 17.2s | [json](inventory/json/CF-INV-07.json) · [log](inventory/logs/CF-INV-07.log) |
| `CF-INV-08` | 3 | APROBADO (3/3) | 17.1s | [json](inventory/json/CF-INV-08.json) · [log](inventory/logs/CF-INV-08.log) |
| `CF-INV-09` | 3 | APROBADO (3/3) | 16.3s | [json](inventory/json/CF-INV-09.json) · [log](inventory/logs/CF-INV-09.log) |
| `CF-INV-10` | 3 | APROBADO (3/3) | 16.3s | [json](inventory/json/CF-INV-10.json) · [log](inventory/logs/CF-INV-10.log) |
| `CF-INV-11` | 3 | APROBADO (3/3) | 18.4s | [json](inventory/json/CF-INV-11.json) · [log](inventory/logs/CF-INV-11.log) |

## Requisitos del entorno

* PostgreSQL 16 local con la base de pruebas migrada (96 migraciones).
* `TEST_DATABASE_URL` apuntando a esa base; sin la variable las suites se auto-omiten.
* Si aparece `ColumnNotFound`/P2022, ejecutar `node test/functional/support/alignTestSchema.cjs` (alinea el esquema con `prisma/schema`).
* Las suites crean y eliminan su propia empresa; si una corrida se interrumpe, `node test/functional/support/purgeTestCompanies.cjs` borra los restos de empresas de prueba.

Documento principal: [Documentacion-Pruebas-Funcional.md](../../../Documentacion-Pruebas-Funcional.md)
