# Prueba reproducible de rutas API reales

- **Resultado:** FAIL
- **Escenario:** sire
- **Scope:** API NestJS real + PostgreSQL 16 efímero; SUNAT y SIRE externos desactivados.
- **Fecha UTC:** 2026-12-12T07:07:06.947Z
- **Carga:** 5 operaciones/s durante 10s; calentamiento 2s.
- **Solicitudes medidas:** 51 / 50 esperadas.
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica | Resultado | Umbral |
|---|---:|---:|
| Latencia promedio HTTP | 90.96586470588234 ms | <= 500 ms |
| Latencia HTTP P95 | 128.5947 ms | <= 1.000 ms |
| Throughput medido | 5.10 op/s | >= 5 op/s |
| Solicitudes fallidas | N/D | 0 |
| Checks aprobados | N/D | 100 % |
| Iteraciones descartadas | 0 | 0 |
| RSS promedio / pico | 302764032 / 330776576 bytes | Informativo |
| Heap usado promedio / pico | 126798527 / 154468848 bytes | Informativo |
| CPU proceso Node | 17.14 % de un núcleo | Informativo |

## Fixture y límites

- PLE usa 10 asientos balanceados fijos del período 2026-11 y valida 20 líneas exportadas.
- SIRE usa 10 registros sintéticos fijos, sin registros SUNAT externos; cada reconciliación crea su evidencia en la DB temporal.
- La carga mixta mantiene 3 op/s PLE y 2 op/s SIRE (5 op/s totales).
- Cada corrida inicia con reset, migraciones y fixtures en PostgreSQL efímero.
- Las latencias pueden variar entre ejecuciones; carga, fixtures y criterios sí quedan fijos.
- XML/emisión no forma parte de este escenario; no se atribuye este resultado a esa ruta.
