# Escalabilidad — 2 instancias

**Configuración:** 2 procesos NestJS, 300 VUs máximas, rampa `10:20s,50:20s,100:20s,200:20s,300:40s`, `POOL=20`, `BASE_URL=http://localhost:3300`.
**Resultado:** 263,25 req/s · 239,47 iteraciones/s · p95 1,470 s · 0 fallos · media 476 ms.
**Log:** [`resumen-k6.json`](resumen-k6.json).
**Script:** [`../scripts/k6-compras-ventas.js`](../scripts/k6-compras-ventas.js).

Comando de carga:

```powershell
$env:BASE_URL='http://localhost:3300'; $env:MODE='ramp'; $env:STAGES='10:20s,50:20s,100:20s,200:20s,300:40s'; $env:VUS='100'; $env:POOL='20'; $env:LOG_ERRORS='0'
k6 run --summary-export .\test\evidencias\escalabilidad\compras-ventas\2-instancias\resumen-k6.json .\test\evidencias\escalabilidad\compras-ventas\scripts\k6-compras-ventas.js
```

El p95 mejora frente a 1 instancia pero sigue por encima de 1 s. El throughput es 1,33× el de 1 instancia.
