# Benchmark reproducible de conciliación SIRE

- **Resultado de esta corrida:** PASS
- **Alcance:** isolated-sire-reconciliation-rule; no incluye NestJS, PostgreSQL, SUNAT Beta ni XML/PLE.
- **Fecha UTC:** 2026-12-12T05:54:37.560Z
- **Tasa objetivo:** 5 operaciones/s
- **Duración medida:** 10m
- **Calentamiento:** 60s
- **Registros por lado:** 1000
- **SHA-256 del dataset:** `06775e455b151864396af158b549735e8c8f0f3cd0a83aae9b9dbc1efa791efb`
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica medida | Resultado | Umbral |
|---|---:|---:|
| Latencia HTTP promedio | 5.65 ms | <= 500 ms |
| Latencia HTTP P95 | 8.54 ms | <= 1.000 ms |
| Throughput HTTP | 5.00 op/s | >= 5 op/s |
| Solicitudes medidas | 3001 | >= 3000 |
| Ventana entre primera y última solicitud | 599.999 s | 600 s (±2 s) |
| Procesamiento de la regla promedio | 2.48 ms | <= 500 ms |
| Procesamiento de la regla P95 | 3.80 ms | <= 1.000 ms |
| Solicitudes fallidas | 0.0000 | 0 |
| Iteraciones descartadas | 0 | 0 |
| Checks aprobados | 1.0000 | 100 % |
| RSS promedio / pico del SUT | 66.91 / 68.32 MiB | Informativo |
| Heap usado promedio / pico del SUT | 11.13 / 15.88 MiB | Informativo |
| CPU del proceso Node | 2.36 % de un núcleo | Informativo |

## Evidencia y limitaciones

- `k6-summary.json`: resumen de k6 y thresholds.
- `k6-raw.json`: puntos de métricas exportados por k6.
- `node-memory.csv`: muestreo de memoria y CPU del SUT local.
- `node-metrics-summary.json`: resumen de RSS, heap usado y CPU calculado desde el CSV.
- El throughput se calcula con las solicitudes medidas y la duración configurada del escenario; `http_reqs.rate` de k6 incluye también el calentamiento.
- `sut.log`, `k6.stdout.log` y `k6.stderr.log`: logs de la ejecución.
- Esta es una medición aislada de la regla real `ReconciliationMatcherRule` compilada desde `dist/`.
- No representa la ruta HTTP de NestJS, persistencia Prisma/PostgreSQL, firma XML, PLE ni conexión real con Beta.
- Un PASS aquí no demuestra por sí solo el cumplimiento integral del Project Charter.
