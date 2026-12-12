# Prueba reproducible de rutas API reales

- **Resultado:** PASS
- **Escenario:** ple
- **Scope:** API NestJS real + PostgreSQL 16 efímero; SUNAT y SIRE externos desactivados.
- **Fecha UTC:** 2026-12-12T07:21:33.260Z
- **Carga:** 5 operaciones/s durante 10s; calentamiento 2s.
- **Solicitudes medidas:** 50 / 50 esperadas.
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica | Resultado | Umbral |
|---|---:|---:|
| Latencia promedio HTTP | 22.035851999999995 ms | <= 500 ms |
| Latencia HTTP P95 | 31.356289999999998 ms | <= 1.000 ms |
| Throughput medido | 5.00 op/s | >= 5 op/s |
| Solicitudes fallidas | 0 | 0 |
| Checks aprobados | 1 | 100 % |
| Iteraciones descartadas | 0 | 0 |
| RSS promedio / pico | 262573807 / 273993728 bytes | Informativo |
| Heap usado promedio / pico | 112762850 / 136674840 bytes | Informativo |
| CPU proceso Node | 4.82 % de un núcleo | Informativo |

## Fixture y límites

- PLE usa 10 asientos balanceados fijos del período 2026-11 y valida 20 líneas exportadas.
- SIRE usa 10 registros sintéticos fijos, sin registros SUNAT externos; cada reconciliación crea su evidencia en la DB temporal.
- La carga mixta mantiene 3 op/s PLE y 2 op/s SIRE (5 op/s totales).
- Cada corrida inicia con reset, migraciones y fixtures en PostgreSQL efímero.
- Las latencias pueden variar entre ejecuciones; carga, fixtures y criterios sí quedan fijos.
- XML/emisión no forma parte de este escenario; no se atribuye este resultado a esa ruta.
