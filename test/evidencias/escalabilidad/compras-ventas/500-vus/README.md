# Escalabilidad — 4 instancias / 500 VUs

**Configuración:** 4 procesos NestJS, extensión a 500 VUs, rampa `300:20s,500:45s`, `POOL=20`, `BASE_URL=http://localhost:3300`.
**Resultado:** 297,18 req/s · 271,08 iteraciones/s · p95 3,344 s · 0 fallos · media 1,065 s.
**Log:** [`resumen-k6.json`](resumen-k6.json).
**Script:** [`../scripts/k6-compras-ventas.js`](../scripts/k6-compras-ventas.js).

Comando de carga:

```powershell
$env:BASE_URL='http://localhost:3300'; $env:MODE='ramp'; $env:STAGES='300:20s,500:45s'; $env:VUS='100'; $env:POOL='20'; $env:LOG_ERRORS='0'
k6 run --summary-export .\test\evidencias\escalabilidad\compras-ventas\500-vus\resumen-k6.json .\test\evidencias\escalabilidad\compras-ventas\scripts\k6-compras-ventas.js
```

Es el punto de saturación observado: el throughput baja frente a 300 VUs, aunque no hubo errores. El p95 y la media superan los umbrales de 1 s y 500 ms respectivamente.
