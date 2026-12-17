# Pruebas de carga — Compras y Ventas (Locust)

| Campo | Valor |
|---|---|
| Tipo de prueba | Carga (solo lectura, determinista) |
| Herramienta | Locust 2.46.0 (Python 3.12) · `test/load/locust_compras_ventas.py` |
| Entorno | Backend local `http://localhost:3000` + PostgreSQL 16 en Docker |
| Parámetros | 10 usuarios · spawn 5/s · 20 s por escenario · wait `constant(0.5)` |
| Fecha de ejecución | 17/12/2026 (madrugada, hora local) |
| Resultado | **1 790 peticiones · 0 fallos** en los 6 escenarios |

## Escenarios y resultados

| Caso | Foco | Peticiones | Fallos | RPS | p50 (ms) | p95 (ms) | Media (ms) |
|---|---|---:|---:|---:|---:|---:|---:|
| PC-CV-01 | Registro de compras (listado general y paginado) | 290 | 0 | 15,44 | 17 | 19 | 86,2 |
| PC-CV-02 | Cuentas por pagar | 300 | 0 | 15,73 | 11 | 17 | 77,7 |
| PC-CV-03 | Estado de cuenta del proveedor (paginación) | 300 | 0 | 15,70 | 12 | 15 | 78,8 |
| PC-CV-04 | Cotizaciones y pedidos de venta | 300 | 0 | 15,68 | 12 | 16 | 79,9 |
| PC-CV-05 | Cierre de caja y resumen diario | 300 | 0 | 15,72 | 11 | 15 | 78,6 |
| PC-CV-06 | Reporte de ventas y margen + cuentas por cobrar | 300 | 0 | 15,72 | 10 | 12 | 76,7 |

**Total: 1 790 peticiones, 0 fallos.** Todos los escenarios son de solo lectura (GET); no alteran datos. Nota: el primer acceso en frío de algunos casos tarda ~2 s (máximo ~2,06 s); el p99 agregado es ~2 000 ms por ese único arranque lento, mientras que p95 está entre 12 y 19 ms.

## Evidencia y archivos

- `test/evidencias/carga/compras-ventas/html/PC-CV-0{1..6}.html` — reporte HTML de Locust.
- `test/evidencias/carga/compras-ventas/csv/PC-CV-0{1..6}_stats.csv`, `*_stats_history.csv`, `*_failures.csv`, `*_exceptions.csv`.
- `test/evidencias/carga/compras-ventas/logs/PC-CV-0{1..6}.log`.
- `test/evidencias/carga/compras-ventas/json/por-caso/PC-CV-0{1..6}.json` y `json/compras-ventas-carga.json` — tabulación generada desde los CSV.
- Código: `test/load/locust_compras_ventas.py` y `test/load/generar_resumenes_compras_ventas.py`.

## Placeholders

> 📷 **CAPTURA PC-CV-01** — abrir `html/PC-CV-01.html` y capturar la tabla de percentiles; debe verse `0` fallos y la fila `GET [PC-CV-01] GET purchases`.
> 📷 **CAPTURA PC-CV-04** — abrir `html/PC-CV-04.html`; mostrar Cotizaciones y Pedidos con `0` fallos.
> 📷 **CAPTURA PC-CV-06** — abrir `html/PC-CV-06.html`; mostrar el reporte de ventas y collections.
> 🎬 **VIDEO OPCIONAL** — grabar la terminal ejecutando `locust -f test/load/locust_compras_ventas.py Usuario_PC_CV_01 --headless …` y la línea de resumen final.

## Reproducción

```powershell
cd Sistema-gestion-mype-sunat
locust -f test/load/locust_compras_ventas.py Usuario_PC_CV_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s
```

Hay un `Usuario_PC_CV_0N` por escenario. La autenticación JWT se cachea en `comun.py` (una única vez) y la espera es fija: sin `random`.
