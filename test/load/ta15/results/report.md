# TA-15 · Reporte de carga, caos y MTTR

- **Fecha:** 2026-12-05T04:35:38.491Z
- **Modo:** smoke
- **Tasa objetivo:** 10 req/s
- **Caída controlada:** 120 s
- **Calentamiento:** 5 s
- **Ventana de recuperación:** 45 s
- **Duración total K6:** 172 s

| Métrica | Valor | Umbral | Estado |
|---|---:|---:|---|
| Latencia promedio | 0.15 ms | ≤ 500 ms | ✅ |
| P95 | 0.70 ms | ≤ 1000 ms | ✅ |
| Throughput | 10.00 ops/s | ≥ 5 ops/s | ✅ |
| MTTR | 0.51 s | ≤ 60 s | ✅ |
| Recuperación | 100.00% | ≥ 95% | ✅ |

## Detalle del SUT

- Estado final del circuito: **CLOSED**
- Encolados durante la caída: **1204**
- Procesados al cierre: **1204**
- Pendientes al cierre: **0**
- Fallos de envío registrados: **8**
- Peticiones aceptadas después de recuperar: **466**

**Resultado global:** ✅ PASS

> El SUT ejercita el `CircuitBreaker` real compilado en `dist/`. El worker
> pg-boss de producción es TA-57; este arnés mide la política de forma
> aislada y reproducible.
