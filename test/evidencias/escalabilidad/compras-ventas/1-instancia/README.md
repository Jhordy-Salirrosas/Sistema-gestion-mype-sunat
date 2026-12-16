# Escalabilidad — 1 instancia

**Configuración:** 1 proceso NestJS, 300 VUs máximas, rampa `10:20s,50:20s,100:20s,200:20s,300:40s`, `POOL=20`, `BASE_URL=http://localhost:3300`.
**Resultado:** 197,56 req/s · 179,61 iteraciones/s · p95 1,976 s · 0 fallos.
**Log:** [`resumen-k6.json`](resumen-k6.json) (salida de `k6 --summary-export`).
**Script:** [`../scripts/k6-compras-ventas.js`](../scripts/k6-compras-ventas.js).

Comando de carga (con el clúster y el LB levantados):

```powershell
$env:BASE_URL='http://localhost:3300'; $env:MODE='ramp'; $env:STAGES='10:20s,50:20s,100:20s,200:20s,300:40s'; $env:VUS='100'; $env:POOL='20'; $env:LOG_ERRORS='0'
k6 run --summary-export .\test\evidencias\escalabilidad\compras-ventas\1-instancia\resumen-k6.json .\test\evidencias\escalabilidad\compras-ventas\scripts\k6-compras-ventas.js
```

El p95 no cumple el umbral de 1 s; la media de esta corrida es 635 ms. La línea base de 1 instancia se usó para calcular el escalado de 2 y 4 instancias.
