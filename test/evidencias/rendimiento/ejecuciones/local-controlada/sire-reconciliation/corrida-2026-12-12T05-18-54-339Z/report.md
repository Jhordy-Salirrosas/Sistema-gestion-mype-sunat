# Benchmark reproducible de conciliación SIRE

- **Resultado de esta corrida:** FAIL
- **Alcance:** isolated-sire-reconciliation-rule; no incluye NestJS, PostgreSQL, SUNAT Beta ni XML/PLE.
- **Fecha UTC:** 2026-12-12T05:18:54.368Z
- **Tasa objetivo:** 5 operaciones/s
- **Duración medida:** 10s
- **Calentamiento:** 2s
- **Registros por lado:** 100
- **SHA-256 del dataset:** `2259a0c4896e5419a4a5c947b0af89abbd17939ef7722e296b87b735439f9bf9`
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica medida | Resultado | Umbral |
|---|---:|---:|
| Latencia HTTP promedio | no disponible ms | < 500 ms |
| Latencia HTTP P95 | no disponible ms | < 1.000 ms |
| Throughput HTTP | no disponible op/s | >= 5 op/s |
| Procesamiento de la regla promedio | no disponible ms | < 500 ms |
| Procesamiento de la regla P95 | no disponible ms | < 1.000 ms |
| Solicitudes fallidas | no disponible | 0 |
| Iteraciones descartadas | no disponible | 0 |
| Checks aprobados | no disponible | 100 % |

## Evidencia y limitaciones

- `k6-summary.json`: resumen de k6 y thresholds.
- `k6-raw.json`: puntos de métricas exportados por k6.
- `node-memory.csv`: muestreo de memoria y CPU del SUT local.
- `sut.log`, `k6.stdout.log` y `k6.stderr.log`: logs de la ejecución.
- Esta es una medición aislada de la regla real `ReconciliationMatcherRule` compilada desde `dist/`.
- No representa la ruta HTTP de NestJS, persistencia Prisma/PostgreSQL, firma XML, PLE ni conexión real con Beta.
- Un PASS aquí no demuestra por sí solo el cumplimiento integral del Project Charter.
