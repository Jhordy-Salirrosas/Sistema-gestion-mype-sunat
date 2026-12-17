# Evidencias de rendimiento

Las ejecuciones del benchmark local se guardan en:

```text
ejecuciones/local-controlada/sire-reconciliation/corrida-<fecha-UTC>/
```

Cada corrida contiene:

- `manifest.json`: parámetros reproducibles, versión de herramientas, entorno y checksums de los scripts y de los datos.
- `k6-summary.json`: resumen de métricas y thresholds de k6.
- `k6-raw.json`: puntos crudos emitidos por k6.
- `node-memory.csv`: muestreo de RSS, heap y CPU del proceso de laboratorio.
- `node-metrics-summary.json`: resumen calculado desde las muestras del proceso Node.
- `sut.log`, `k6.stdout.log` y `k6.stderr.log`: logs de la corrida.
- `report.md` y `result.json`: dictamen y resultados calculados.

## Alcance actual

El primer benchmark utiliza la regla real compilada `ReconciliationMatcherRule`, con registros sintéticos y deterministas, servida por un proceso HTTP local. No requiere `.env`, credenciales, base de datos ni conexión a SUNAT. Solo escucha en `127.0.0.1`.

Esta primera medición caracteriza la regla de conciliación y la serialización/respuesta del arnés. No representa todavía la API NestJS completa, Prisma/PostgreSQL, XML/PLE ni el tiempo de respuesta de SUNAT Beta. Un resultado PASS no equivale por sí solo a aprobar el objetivo integral del Project Charter.

## Estado

El escenario aislado SIRE completó tres corridas válidas y pasó sus umbrales en las tres. Consulta el [consolidado de las repeticiones](./resumen/resultados-tres-repeticiones-sire.md) y las [notas de ejecución](./NOTAS-DE-EJECUCION.md). Los escenarios de XML, PLE, API con base de datos de prueba y carga mixta siguen pendientes; no se debe declarar aprobado el objetivo integral hasta ejecutarlos.

El runner `test:load:api` mide las rutas NestJS reales de exportación PLE y conciliación SIRE con PostgreSQL efímero. Antes de cada corrida restaura migraciones y fixtures deterministas. La carga mixta se fija en 3 op/s PLE y 2 op/s SIRE. Los resultados se guardan bajo `ejecuciones/api-real/`. Este runner no mide generación/emisión XML ni llama a SUNAT.

Para una comprobación corta del runner real (no válida como aceptación):

* **Opción A (Con Docker Desktop abierto — por defecto):**
  ```powershell
  $env:SCENARIOS = 'ple,sire,mixed'
  $env:RUNS = '1'
  $env:DURATION = '10s'
  $env:WARMUP_DURATION = '2s'
  npm run test:load:api
  ```

* **Opción B (Sin Docker — usando PostgreSQL local existente):**
  ```powershell
  $env:TEST_DATABASE_URL = 'postgresql://postgres:<TU_PASSWORD>@127.0.0.1:5432/ta13_test?schema=public'
  $env:SCENARIOS = 'ple,sire,mixed'
  $env:RUNS = '1'
  $env:DURATION = '10s'
  $env:WARMUP_DURATION = '2s'
  npm run test:load:api
  ```

La ejecución de aceptación usa por defecto tres repeticiones por escenario, 5 op/s durante 10 minutos y 60 segundos de calentamiento. Para ejecutarla, omite los overrides de smoke anteriores.

## Ejecución

Desde `Sistema-gestion-mype-sunat`:

```powershell
npm run test:load:reproducible
```

La corrida predeterminada usa 5 operaciones por segundo durante 10 minutos, 60 segundos de calentamiento y 1.000 registros por lado.
El throughput informado se calcula como las solicitudes medidas divididas por los 600 segundos configurados para el escenario; el `rate` agregado de k6 incluye también el calentamiento. El runner verifica además el conteo y el intervalo entre la primera y última solicitud medida.

Parámetros opcionales:

```powershell
$env:K6_BIN = 'C:\Program Files\k6\k6.exe'
$env:RATE = '5'
$env:DURATION = '10m'
$env:WARMUP_DURATION = '60s'
$env:RECORDS = '1000'
npm run test:load:reproducible
```

Para una comprobación corta del arnés (no válida como aceptación del objetivo):

```powershell
$env:K6_BIN = 'C:\Program Files\k6\k6.exe'
$env:RATE = '5'
$env:DURATION = '10s'
$env:WARMUP_DURATION = '2s'
$env:RECORDS = '100'
npm run test:load:reproducible
```

No ejecutar el benchmark de carga contra SUNAT Beta. La verificación Beta requiere un procedimiento aparte, de baja frecuencia y con datos autorizados para homologación.
