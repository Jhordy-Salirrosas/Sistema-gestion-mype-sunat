# Evidencias de pruebas Integración — Importaciones e Inventario / Kardex

Resultado de la corrida: **34/34 pruebas aprobadas** en 13 casos (~2.7 min).

## Estructura

```
test/evidencias/integracion/
├── customs/logs/<CASO>.log   Salida completa de Jest por caso
├── customs/json/<CASO>.json  Resultado JSON de Jest por caso
├── inventory/logs|json/      Idem para inventario
└── resumen-ejecucion.json    Consolidado con estado y duración por caso
```

## Pasos para ejecutar las pruebas de integración

### Opción A: Con Docker Desktop (recomendado)

1. **Levantar PostgreSQL 16 de pruebas con Docker Desktop activo** (si aún no existe el contenedor):
   ```powershell
   docker run -d --name ta13_test_pg16 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=postgres -e POSTGRES_DB=ta13_test -p 127.0.0.1:5435:5432 postgres:16
   ```
   *(Si el contenedor ya fue creado anteriormente, solo ejecútalo con `docker start ta13_test_pg16`).*

2. **Configurar la variable de entorno y aplicar migraciones de Prisma (una sola vez):**
   ```powershell
   cd Sistema-gestion-mype-sunat
   $env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
   $env:DATABASE_URL=$env:TEST_DATABASE_URL
   $env:DIRECT_URL=$env:TEST_DATABASE_URL
   npx prisma migrate deploy
   ```

### Opción B: Sin Docker (usando PostgreSQL local instalado)

Si no cuentas con Docker Desktop, puedes usar una base de datos `ta13_test` en tu PostgreSQL local (puerto `5432` o el que corresponda):
```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres:<TU_PASSWORD>@127.0.0.1:5432/ta13_test?schema=public"
$env:DATABASE_URL=$env:TEST_DATABASE_URL
$env:DIRECT_URL=$env:TEST_DATABASE_URL
npx prisma migrate deploy
```

---

### Ejecución de las pruebas

> **Importante:** En **cada nueva terminal de PowerShell** debes definir `$env:TEST_DATABASE_URL` antes de correr los comandos; si no está definida, Jest auto-omiten las suites (`skipped`).

* **Ejecutar toda la suite y regenerar evidencias (`.json` y `.log`):**
  ```powershell
  $env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
  npm run test:evidencias:integration
  ```

* **Ejecutar un caso individual (ejemplo `CI-IMP-01`):**
  ```powershell
  $env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
  node --experimental-vm-modules node_modules/jest/bin/jest.js --config ./test/jest-integration.json --runInBand test/integration/customs/CI-IMP-01.integration.spec.ts
  ```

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

* PostgreSQL 16 en Docker (`ta13_test_pg16` en `127.0.0.1:5435/ta13_test`) con las 97 migraciones aplicadas.
* `TEST_DATABASE_URL` apuntando a esa base; sin la variable las suites se auto-omiten.
* Si aparece `ColumnNotFound`/P2022, ejecutar `node test/functional/support/alignTestSchema.cjs` (alinea el esquema con `prisma/schema`).
* Las suites crean y eliminan su propia empresa; si una corrida se interrumpe, `node test/functional/support/purgeTestCompanies.cjs` borra los restos de empresas de prueba.

Documento principal: [Documentacion-Pruebas-Integracion.md](../../../Documentacion-Pruebas-Integracion.md)
