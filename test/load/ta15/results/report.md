# TA-15 · Reporte de carga, caos y MTTR

- **Fecha:** 2026-12-17T15:50:15.014Z
- **Modo:** smoke
- **Tasa objetivo:** 10 req/s
- **Caída controlada:** 5 s
- **Calentamiento:** 2 s
- **Ventana de recuperación:** 15 s
- **Duración total K6:** 24 s

| Métrica | Valor | Umbral | Estado |
|---|---:|---:|---|
| Latencia promedio | 0.88 ms | ≤ 500 ms | ✅ |
| P95 | 1.28 ms | ≤ 1000 ms | ✅ |
| Throughput | 10.00 ops/s | ≥ 5 ops/s | ✅ |
| MTTR | 0.00 s | ≤ 60 s | ❌ |
| Recuperación | 0.00% | ≥ 95% | ❌ |

## Detalle del SUT

- Estado final del circuito: **OPEN**
- Encolados durante la caída: **221**
- Procesados al cierre: **0**
- Pendientes al cierre: **221**
- Fallos de envío registrados: **5**
- Peticiones aceptadas después de recuperar: **0**

**Resultado global:** ❌ FAIL

> El SUT ejercita el `CircuitBreaker` real compilado en `dist/`. El worker
> pg-boss de producción es TA-57; este arnés mide la política de forma
> aislada y reproducible.
