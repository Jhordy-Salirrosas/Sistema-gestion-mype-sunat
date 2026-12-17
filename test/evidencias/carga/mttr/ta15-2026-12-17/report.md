# TA-15 · Reporte de carga, caos y MTTR

- **Fecha:** 2026-12-17T04:34:45.050Z
- **Modo:** smoke
- **Tasa objetivo:** 10 req/s
- **Caída controlada:** 30 s
- **Calentamiento:** 2 s
- **Ventana de recuperación:** 40 s
- **Duración total K6:** 74 s

| Métrica | Valor | Umbral | Estado |
|---|---:|---:|---|
| Latencia promedio | 0.06 ms | ≤ 500 ms | ✅ |
| P95 | 0.50 ms | ≤ 1000 ms | ✅ |
| Throughput | 10.00 ops/s | ≥ 5 ops/s | ✅ |
| MTTR | 0.44 s | ≤ 60 s | ✅ |
| Recuperación | 100.00% | ≥ 95% | ✅ |

## Detalle del SUT

- Estado final del circuito: **CLOSED**
- Encolados durante la caída: **304**
- Procesados al cierre: **304**
- Pendientes al cierre: **0**
- Fallos de envío registrados: **5**
- Peticiones aceptadas después de recuperar: **416**

**Resultado global:** ✅ PASS

> El SUT ejercita el `CircuitBreaker` real compilado en `dist/`. El worker
> pg-boss de producción es TA-57; este arnés mide la política de forma
> aislada y reproducible.
