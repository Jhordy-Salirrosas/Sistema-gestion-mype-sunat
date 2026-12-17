# Escalabilidad — Compras y Ventas (k6, evidencia existente consolidada)

| Campo | Valor |
|---|---|
| Tipo de prueba | Carga / escalabilidad (rendimiento no funcional) |
| Alcance | 1, 2 y 4 instancias NestJS + PostgreSQL 16 local; 300 y 500 VUs; soak de 30 min |
| Herramienta | k6 2.4.0 · `test/load/compras-ventas/k6-compras-ventas.js` + balanceador `lb.mjs` |
| Entorno | Local, Node 24.24.0, PostgreSQL 16 en Docker, 4 instancias tras LB round-robin |
| Fecha | 16/12/2026 |
| Estado | Resultados existentes: **se documentan, no se reejecutaron en esta sesión** |

## Resultados

| Corrida | req/s | iter/s | p95 HTTP | Fallos |
|---|---:|---:|---:|---:|
| 1 instancia · 300 VUs | 197,56 | 179,61 | 1,976 s | 0 |
| 2 instancias · 300 VUs | 263,25 | 239,47 | 1,470 s | 0 |
| 4 instancias · 300 VUs | 391,36 | 355,43 | 1,365 s | 0 |
| 4 instancias · 500 VUs | 297,18 | 271,08 | 3,344 s | 0 |
| 4 instancias · soak 200 VUs · 30 min | 174,32 | 158,23 | 3,545 s | 5 respuestas 5xx del LB; 0 5xx del backend |

**Límites declarados:** la meta p95 ≤ 1 s y el escalado 2,2× **no se alcanzaron** (4 instancias = 1,98×). El soak final mantuvo 4/4 instancias vivas. El cuello de botella identificado es PostgreSQL local de 2 núcleos. No se forzó más optimización.

## Evidencia

- `test/evidencias/escalabilidad/compras-ventas/README.md` — resumen y comandos.
- `test/evidencias/escalabilidad/compras-ventas/{1-instancia,2-instancias,4-instancias,500-vus,30-min-200-vus}/resumen-k6.json` y `README.md`.
- `test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md` — hallazgos y métricas finales.
- `test/evidencias/escalabilidad/compras-ventas/scripts/` — snapshot final de k6, LB y orquestación.
- `test/evidencias/escalabilidad/compras-ventas/30-min-200-vus/recursos.csv` — muestreo de recursos.

## Placeholders

> 📷 **CAPTURA ESC-CV-01** — captura de la tabla de resultados del README de escalabilidad (las cinco filas de la tabla de arriba).
> 📷 **CAPTURA ESC-CV-02** — abrir un `resumen-k6.json` representativo (4 instancias) y capturar sus métricas principales.
> 🎬 **VIDEO OPCIONAL** — si se desea: grabar la ejecución de `node test/load/ta15/run-ta15.mjs` o una corrida corta de k6; no es necesario repetir las cinco corridas largas.
