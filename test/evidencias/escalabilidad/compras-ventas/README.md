# Evidencia de escalabilidad — Compras y Ventas

**Entorno:** local, Node 24.24.0, PostgreSQL 16 en Docker, 4 instancias NestJS detrás de balanceador round-robin con health check, k6 como generador de carga. **Fecha:** 16/12/2026.

| Prueba | Configuración | req/s | iteraciones/s | p95 HTTP | Fallos |
|---|---|---:|---:|---:|---:|
| 1 instancia | 300 VUs, rampa 2 min | 197,56 | 179,61 | 1,976 s | 0 |
| 2 instancias | 300 VUs, rampa 2 min | 263,25 | 239,47 | 1,470 s | 0 |
| 4 instancias | 300 VUs, rampa 2 min | 391,36 | 355,43 | 1,365 s | 0 |
| 4 instancias | 500 VUs, extensión | 297,18 | 271,08 | 3,344 s | 0 |
| 4 instancias | soak 200 VUs, 30 min | 174,32 | 158,23 | 3,545 s | 5 respuestas 5xx del LB; 0 5xx del backend |

- El p95 ≤ 1 s y el escalado de 2,2× **no se alcanzaron**. El 4x logra 391,36 req/s (1,98× frente a 1 instancia); el entorno local de dos núcleos tiene la base PostgreSQL como cuello.
- El soak final mantuvo **4/4 instancias vivas** y no registró 5xx en logs del backend. Los 5 fallos de cliente fueron respuestas 5xx del balanceador de prueba (ECONNRESET), ya documentados.
- La corrida de 30 min se hizo con el índice de proveedor de 4 columnas; después se ajustó a 3 columnas y se reejecutaron 1x/2x/4x/500. El cambio solo afecta la lectura paginada del estado de cuenta.
- Las corridas 1x/2x/4x/500 usaron el índice final, el `keepAliveTimeout` de 65 s y Node 24.24.0.

## Estructura

```
test/evidencias/escalabilidad/compras-ventas/
├── README.md
├── scripts/                         Scripts usados (snapshot final)
│   ├── k6-compras-ventas.js
│   ├── start-instance.mjs
│   ├── supervise-instance.mjs
│   ├── lb.mjs
│   └── sample-resources.ps1
├── 1-instancia/resumen-k6.json
├── 2-instancias/resumen-k6.json
├── 4-instancias/resumen-k6.json
├── 500-vus/resumen-k6.json
└── 30-min-200-vus/
    ├── resumen-k6.json
    ├── recursos.csv
    └── validacion-corta-2m.json
```

Cada carpeta de corrida incluye su `README.md` con la configuración, el resultado y la referencia al resumen de k6. Los scripts se ejecutaron desde `test/load/compras-ventas/`; la copia aquí es el snapshot usado en la evidencia.

## Cómo se ejecutó

1. Se levantó PostgreSQL local y se aplicaron las migraciones y el seed.
2. Se arrancaron las instancias con `start-instance.mjs` (que usa `supervise-instance.mjs`) en los puertos 3201–3204.
3. Se levantó el balanceador `lb.mjs` en el puerto 3300.
4. Se ejecutó `k6-compras-ventas.js` con `MODE=ramp`, `BASE_URL=http://localhost:3300`, `POOL=20`; para el soak se levantó además `sample-resources.ps1`.
5. La rampa de 300 VUs fue `10:20s,50:20s,100:20s,200:20s,300:40s`; la extensión a 500 VUs fue `300:20s,500:45s`; el soak fue `200:30s,200:30m` con 200 VUs y 30 minutos.

Los resultados de la línea base previa y el detalle de las limitaciones están en [CORRECCIONES.md](../../../../test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md) y en el informe de escalabilidad del proyecto.
