# Escalabilidad — 4 instancias

**Configuración:** 4 procesos NestJS, 300 VUs máximas, rampa `10:20s,50:20s,100:20s,200:20s,300:40s`, `POOL=20`, `BASE_URL=http://localhost:3300`.
**Resultado:** 391,36 req/s · 355,43 iteraciones/s · p95 1,365 s · 0 fallos · media 320 ms.
**Log:** [`resumen-k6.json`](resumen-k6.json).
**Script:** [`../scripts/k6-compras-ventas.js`](../scripts/k6-compras-ventas.js).

Comando de carga:

```powershell
$env:BASE_URL='http://localhost:3300'; $env:MODE='ramp'; $env:STAGES='10:20s,50:20s,100:20s,200:20s,300:40s'; $env:VUS='100'; $env:POOL='20'; $env:LOG_ERRORS='0'
k6 run --summary-export .\test\evidencias\escalabilidad\compras-ventas\4-instancias\resumen-k6.json .\test\evidencias\escalabilidad\compras-ventas\scripts\k6-compras-ventas.js
```

El p95 no cumple el umbral de 1 s. El throughput es 1,98× el de 1 instancia, por debajo de la meta de 2,2×. Esta es la corrida final de 4 instancias/300 VUs.
