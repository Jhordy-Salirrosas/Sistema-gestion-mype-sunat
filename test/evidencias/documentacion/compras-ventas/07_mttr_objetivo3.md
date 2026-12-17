# MTTR — Objetivo 3 del Project Charter

| Campo | Valor |
|---|---|
| Objetivo | **Objetivo 3:** Implementar mecanismos de reintento y recuperación para restablecer el procesamiento después de una falla |
| Indicadores | MTTR · tasa de recuperación · número promedio de reintentos |
| Metas | Recuperar en ≤ 60 s tras restablecerse el servicio · recuperar ≥ 95 % de operaciones pendientes · ≤ 3 reintentos antes de clasificar una operación como fallida |
| Definición | MTTR = tiempo desde el restablecimiento del servicio hasta que la cola queda vacía (spec M2) |
| Entorno | Local · Node 24.24.0 · SUT de laboratorio con `CircuitBreaker` real compilado de `dist/` y SUNAT falso · k6 2.4.0 |
| Fecha | 17/12/2026 (04:34 UTC) |
| Resultado | **PASE** — MTTR 0,44 s · recuperación 100 % · 0 pendientes |

## Corrida de verificación (TA-15, smoke)

Parámetros: `OUTAGE_SECONDS=30`, `WARMUP_SECONDS=2`, `RECOVERY_SECONDS=40`, `RATE=10`; duración k6 74 s.

| Métrica | Valor | Umbral | Estado |
|---|---:|---:|---|
| MTTR | **0,44 s (438 ms)** | ≤ 60 s | ✅ |
| Tasa de recuperación | **100 %** (304/304) | ≥ 95 % | ✅ |
| Encolados durante la caída | 304 | — | — |
| Procesados al cierre | 304 | — | — |
| Pendientes al cierre | 0 | — | — |
| Fallos de envío antes de abrir el circuito | 5 | — | — |
| Latencia media / P95 | 0,06 ms / 0,50 ms | ≤ 500 ms / ≤ 1000 ms | ✅ |
| Throughput | 10,00 ops/s | ≥ 5 ops/s | ✅ |
| Estado final del circuito | CLOSED | — | — |

## Línea base anterior (5/12/2026)

Caída de 120 s, 1 204 encolados y 1 204 procesados, 0 pendientes; **MTTR 0,47 s**, recuperación 100 %, P95 0,68 ms. Corrida original conservada en `test/evidencias/carga/mttr/linea-base-2026-12-05/`.

## Criterio de reintentos (≤ 3)

- `test/integration/resilience/ta34Retry.spec.ts`: con 503 sostenido el envío se llama **4 veces** (1 intento inicial + 3 reintentos), con esperas 5 s / 15 s / 45 s; tras agotar los reintentos queda en DLQ y `MAX_REINTENTOS`. **3/3 pruebas pasaron en la reejecución (TA-34 retry + recovery)**.
- Suite de caos: **12 pruebas** (3 suites) en verde; incluye apertura del circuito con 5 errores, fast-fail y recuperación OPEN → HALF_OPEN → CLOSED dentro de 60 s. **Advertencia:** en esta corrida `dlqChaos.spec.ts` avisó que la prueba de DLQ fue **omitida** por no haber PostgreSQL en `postgresql://postgres:test@localhost:5435/ta13_test`; no se usa para sustentar DLQ.

## Evidencia

- `test/evidencias/carga/mttr/ta15-2026-12-17/report.md`, `metrics.json`, `summary.json`, `log-ejecucion.txt`.
- `test/evidencias/carga/mttr/linea-base-2026-12-05/`.
- `test/evidencias/carga/mttr/chaos-run.log` y `ta34-run.log`.
- `test/load/ta15/README.md`, `run-ta15.mjs`, `sut.mjs`, `k6-load-chaos.js`.

## Placeholders

> 📷 **CAPTURA MTTR-01** — captura de la tabla de `report.md` con MTTR 0,44 s y recuperación 100 %.
> 📷 **CAPTURA MTTR-02** — captura de la línea final de la terminal: `[TA-15] avg=0.1ms p95=0.5ms rate=10.00/s mttr=0.44s recovery=100.0% => PASS`.
> 🎬 **VIDEO OPCIONAL** — grabar la terminal ejecutando `run-ta15.mjs` y la línea final; no es necesario repetir una caída larga.

## Reproducción

```powershell
cd Sistema-gestion-mype-sunat
npm run build
$env:K6_BIN='…\k6.exe'
$env:OUTAGE_SECONDS='30'; $env:WARMUP_SECONDS='2'; $env:RECOVERY_SECONDS='40'; $env:RATE='10'
node test/load/ta15/run-ta15.mjs
```

El arnés mide la política de resiliencia de forma aislada y reproducible (Circuito real compilado + SUNAT falso). No sustituye una prueba de caos sobre el sistema desplegado.
