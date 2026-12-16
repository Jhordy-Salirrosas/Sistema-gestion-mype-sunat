# Escalabilidad — soak 200 VUs / 30 min

**Configuración:** 4 procesos NestJS, 200 VUs, `STAGES=200:30s,200:30m` (30 min), `POOL=20`, `BASE_URL=http://localhost:3300`, muestreo de recursos durante 1 870 s.
**Resultado:** 174,32 req/s · 158,23 iteraciones/s · p95 3,545 s · media 1,136 s · 4/4 instancias vivas.
**Errores:** 5 respuestas 5xx de cliente, todas del balanceador de prueba (`ECONNRESET`); 0 5xx registrados en logs del backend. 319 574 peticiones HTTP y 290 078 iteraciones.
**Logs:** [`resumen-k6.json`](resumen-k6.json), [`recursos.csv`](recursos.csv) y [`validacion-corta-2m.json`](validacion-corta-2m.json) (verificación de 2 min con 0 errores).
**Script:** [`../scripts/k6-compras-ventas.js`](../scripts/k6-compras-ventas.js) y [`../scripts/sample-resources.ps1`](../scripts/sample-resources.ps1).

Comando de carga:

```powershell
$env:BASE_URL='http://localhost:3300'; $env:MODE='ramp'; $env:STAGES='200:30s,200:30m'; $env:VUS='200'; $env:POOL='20'; $env:LOG_ERRORS='0'
k6 run --summary-export .\test\evidencias\escalabilidad\compras-ventas\30-min-200-vus\resumen-k6.json .\test\evidencias\escalabilidad\compras-ventas\scripts\k6-compras-ventas.js
```

La corrida se hizo con Node 24.24.0, timeout transaccional de 60 s y `keepAliveTimeout` de 65 s. El índice de proveedor aún tenía 4 columnas; luego se ajustó a 3 y se repitieron las corridas 1x/2x/4x/500. El p95 y la media no cumplen los umbrales. El detalle de la caída de las versiones anteriores de Node y del balanceador está en [`../../../../test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md`](../../../../test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md).
