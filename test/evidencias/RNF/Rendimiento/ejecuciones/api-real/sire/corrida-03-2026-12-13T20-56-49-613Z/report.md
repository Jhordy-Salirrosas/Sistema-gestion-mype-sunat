# Prueba reproducible de rutas API reales

- **Resultado de latencia/throughput:** PASS (la memoria se reporta por separado; no es un dictamen global del Project Charter).
- **Escenario:** sire
- **Scope:** API NestJS real + PostgreSQL 16 efímero; SUNAT y SIRE externos desactivados.
- **Fecha UTC:** 2026-12-13T20:56:49.620Z
- **Carga:** 5 operaciones/s durante 60s; calentamiento 15s.
- **Solicitudes medidas:** 300 / 300 esperadas.
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica | Resultado | Umbral |
|---|---:|---:|
| Latencia promedio HTTP | 38.03838066666671 ms | <= 500 ms |
| Latencia HTTP P95 | 51.6428 ms | <= 1.000 ms |
| Throughput medido | 5.00 op/s | >= 5 op/s |
| Solicitudes fallidas | 0.00 % | 0 % |
| Checks aprobados | 100.00 % | 100 % |
| Iteraciones descartadas | 0 | 0 |
| RSS promedio / pico | 225813720 / 251219968 bytes | Informativo |
| Heap usado promedio / pico | 104962959 / 122228616 bytes | Informativo |
| RSS pico frente a 80 MB | 251.22 MB | ≥ 80 MB |
| Heap usado pico frente a 80 MB | 122.23 MB | ≥ 80 MB |
| CPU proceso Node | 8.47 % de un núcleo | Informativo |

## Fixture y límites

- PLE usa 10 asientos balanceados fijos del período 2026-11 y valida 20 líneas exportadas.
- SIRE usa 10 registros sintéticos fijos, sin registros SUNAT externos; cada reconciliación crea su evidencia en la DB temporal.
- La carga mixta mantiene 3 op/s PLE y 2 op/s SIRE (5 op/s totales).
- Cada corrida inicia con reset, migraciones y fixtures en PostgreSQL efímero.
- Las latencias pueden variar entre ejecuciones; carga, fixtures y criterios sí quedan fijos.
- Los escenarios invoice y validation cubren POST /api/v1/invoices; validation envía datos inválidos y no persiste registros.
- La confirmación de encolamiento se mide como latencia de respuesta HTTP 202; incluye validación y transacción/outbox.
- XML/firma/envío a SUNAT no se afirma como medido por estos escenarios.
