# Benchmark reproducible de conciliación SIRE

- **Resultado de esta corrida:** PASS
- **Alcance:** isolated-sire-reconciliation-rule; no incluye NestJS, PostgreSQL, SUNAT Beta ni XML/PLE.
- **Fecha UTC:** 2026-12-12T05:21:23.086Z
- **Tasa objetivo:** 5 operaciones/s
- **Duración medida:** 10m
- **Calentamiento:** 60s
- **Registros por lado:** 1000
- **SHA-256 del dataset:** `06775e455b151864396af158b549735e8c8f0f3cd0a83aae9b9dbc1efa791efb`
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica medida | Resultado | Umbral |
|---|---:|---:|
| Latencia HTTP promedio | 6.53 ms | < 500 ms |
| Latencia HTTP P95 | 9.04 ms | < 1.000 ms |
| Throughput HTTP | 5.00 op/s | >= 5 op/s |
| Procesamiento de la regla promedio | 3.03 ms | < 500 ms |
| Procesamiento de la regla P95 | 4.41 ms | < 1.000 ms |
| Solicitudes fallidas | 0.0000 | 0 |
| Iteraciones descartadas | 0 | 0 |
| Checks aprobados | 1.0000 | 100 % |

## Evidencia y limitaciones

- `k6-summary.json`: resumen de k6 y thresholds.
- `k6-raw.json`: puntos de métricas exportados por k6.
- `node-memory.csv`: muestreo de memoria y CPU del SUT local.
- `sut.log`, `k6.stdout.log` y `k6.stderr.log`: logs de la ejecución.
- Esta es una medición aislada de la regla real `ReconciliationMatcherRule` compilada desde `dist/`.
- No representa la ruta HTTP de NestJS, persistencia Prisma/PostgreSQL, firma XML, PLE ni conexión real con Beta.
- Un PASS aquí no demuestra por sí solo el cumplimiento integral del Project Charter.
