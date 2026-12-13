# Prueba reproducible de rutas API reales

- **Resultado de latencia/throughput:** PASS (la memoria se reporta por separado; no es un dictamen global del Project Charter).
- **Escenario:** invoice
- **Scope:** API NestJS real + PostgreSQL 16 efímero; SUNAT y SIRE externos desactivados.
- **Fecha UTC:** 2026-12-13T19:00:25.832Z
- **Carga:** 5 operaciones/s durante 10s; calentamiento 5s.
- **Solicitudes medidas:** 51 / 50 esperadas.
- **k6:** k6.exe v1.2.3 (commit/e4a5a88f7c, go1.24.6, windows/amd64)
- **Node.js:** v24.19.0

| Métrica | Resultado | Umbral |
|---|---:|---:|
| Latencia promedio HTTP | 259.0152431372548 ms | <= 500 ms |
| Latencia HTTP P95 | 885.4792500000001 ms | <= 1.000 ms |
| Throughput medido | 5.10 op/s | >= 5 op/s |
| Solicitudes fallidas | 0 | 0 |
| Checks aprobados | 1 | 100 % |
| Iteraciones descartadas | 0 | 0 |
| RSS promedio / pico | 272819996 / 303026176 bytes | Informativo |
| Heap usado promedio / pico | 122585361 / 142607352 bytes | Informativo |
| RSS pico frente a 80 MB | 303.03 MB | SUPERA 80 MB |
| Heap usado pico frente a 80 MB | 142.61 MB | SUPERA 80 MB |
| CPU proceso Node | 28.01 % de un núcleo | Informativo |
| Confirmación de encolamiento promedio / P95 / máximo | 259.0152431372548 / 885.4792500000001 / 955.6613 ms | máximo ≤ 3.000 ms |

## Fixture y límites

- PLE usa 10 asientos balanceados fijos del período 2026-11 y valida 20 líneas exportadas.
- SIRE usa 10 registros sintéticos fijos, sin registros SUNAT externos; cada reconciliación crea su evidencia en la DB temporal.
- La carga mixta mantiene 3 op/s PLE y 2 op/s SIRE (5 op/s totales).
- Cada corrida inicia con reset, migraciones y fixtures en PostgreSQL efímero.
- Las latencias pueden variar entre ejecuciones; carga, fixtures y criterios sí quedan fijos.
- Los escenarios invoice y validation cubren POST /api/v1/invoices; validation envía datos inválidos y no persiste registros.
- La confirmación de encolamiento se mide como latencia de respuesta HTTP 202; incluye validación y transacción/outbox.
- XML/firma/envío a SUNAT no se afirma como medido por estos escenarios.
