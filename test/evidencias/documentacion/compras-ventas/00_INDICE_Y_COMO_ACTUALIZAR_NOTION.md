> **Rama de trabajo:** `test/cierre-compras-ventas-mttr`. Los enlaces de abajo apuntan a esa rama; al mergear a `main`, reemplazar la rama en las URLs.

# Compras–Ventas · Escalabilidad · MTTR — paquete para Notion

Documentos resumidos para reemplazar las filas vacías de **Compra - Ventas** en la página *Informes Finales → Pruebas*. Los logs completos y JSON se adjuntan como archivos independientes; no se pegan en el texto.

## 1. Tabla «Funcional → Evidencias» — fila Compra - Ventas

Pegar en la celda **Evidencias** de la fila `Compra - Ventas`:

```text
1. Código: https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/tree/test/cierre-compras-ventas-mttr/test/evidencias/functional/compras-ventas/scripts
2. Logs y JSON: https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/tree/test/cierre-compras-ventas-mttr/test/evidencias/functional/compras-ventas
```

## 2. Tabla «Carga → Evidencias» — fila Compra - Ventas

Pegar en la celda **Evidencias** de la fila `Compra - Ventas`:

```text
1. Código: https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/blob/test/cierre-compras-ventas-mttr/test/load/locust_compras_ventas.py
2. Logs y JSON: https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/tree/test/cierre-compras-ventas-mttr/test/evidencias/carga/compras-ventas
3. Escalabilidad (k6): https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/tree/test/cierre-compras-ventas-mttr/test/evidencias/escalabilidad/compras-ventas
4. MTTR (Objetivo 3): https://github.com/Jhordy-Salirrosas/Sistema-gestion-mype-sunat/tree/test/cierre-compras-ventas-mttr/test/evidencias/carga/mttr
```

## 3. Páginas hijas a crear/actualizar

- **End-to-End → Compras–Ventas**: subir `02_e2e_playwright_compras-ventas.md` y `04_e2e_selenium_compras-ventas.md`.
- **Caja Negra → Compras–Ventas**: subir `03_caja_negra_playwright_compras-ventas.md`.
- **Carga → Compras–Ventas**: subir `05_carga_locust_compras-ventas.md`, `06_escalabilidad_compras-ventas.md` y `07_mttr_objetivo3.md`.
- **Unitaria / Integración → Compras–Ventas**: subir `08_unitaria_integracion_compras-ventas.md`.
- En **Documentación — Excel de los Casos de Pruebas**: añadir el libro `casos_de_prueba_compras_ventas.xlsx` (si se adjunta).
- En la tabla de responsables: **Responsable: Oliver Saldaña**.

## 4. Archivos que se adjuntan directamente (no pegar en el texto)

| Archivo | Dónde está |
|---|---|
| Capturas E2E Playwright | `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/*.png` |
| Video E2E Playwright | `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/ejecuciones/…/video.webm` |
| JSON Playwright E2E | `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/playwright-results.json` |
| Capturas Caja Negra | `Fronted-sistema-mype-sunat/test/evidencias/blackbox/compras-ventas/*.png` |
| JSON Playwright Caja Negra | `Fronted-sistema-mype-sunat/test/evidencias/blackbox/compras-ventas/playwright-results.json` |
| Capturas Selenium + log + JSON | `Fronted-sistema-mype-sunat/test/evidencias/e2e-selenium/compras-ventas/` |
| Locust HTML/CSV/log/JSON | `Sistema-gestion-mype-sunat/test/evidencias/carga/compras-ventas/` |
| TA-15 MTTR (nueva corrida) | `Sistema-gestion-mype-sunat/test/evidencias/carga/mttr/ta15-2026-12-17/` |
| TA-15 línea base 05/12 | `Sistema-gestion-mype-sunat/test/evidencias/carga/mttr/linea-base-2026-12-05/` |
| Documentación funcional | `Sistema-gestion-mype-sunat/test/evidencias/documentacion/funcional/README.md` |
| Evidencia funcional | `Sistema-gestion-mype-sunat/test/evidencias/functional/compras-ventas/` |
| Escalabilidad k6 | `Sistema-gestion-mype-sunat/test/evidencias/escalabilidad/compras-ventas/` |

## 5. Placeholders de captura/video

Cada documento lleva los bloques `📷 CAPTURA …` o `🎬 VIDEO …` con la indicación de qué debe mostrar la imagen. Las capturas automáticas ya existen; solo hay que subirlas a Notion y arrastrarlas en el bloque correspondiente.

## 6. Comandos para reproducir

```powershell
# Frontend (backend y frontend encendidos; ver README de despliegue)
npm run test:e2e:compras-ventas
npm run test:blackbox:compras-ventas
npm run test:e2e:selenium
```
```powershell
# Backend
cd Sistema-gestion-mype-sunat
locust -f test/load/locust_compras_ventas.py Usuario_PC_CV_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s
OUTAGE_SECONDS=30 WARMUP_SECONDS=2 RECOVERY_SECONDS=40 RATE=10 node test/load/ta15/run-ta15.mjs
```

## 7. Validación automática de esta evidencia

```powershell
cd Sistema-gestion-mype-sunat
npm run test:evidencias:compras-ventas:validar
```

Comprueba la existencia y el verde de los JSON de E2E, caja negra, Selenium, Locust y MTTR, y de los 8 documentos. Salida esperada: `VALIDACIÓN DE EVIDENCIA COMPRAS–VENTAS: OK`.

## 8. Tiempos aproximados

| Actividad | Tiempo |
|---|---|
| Playwright E2E (2 pruebas) | ~23 s de ejecución |
| Playwright caja negra (4 pruebas) | ~26 s |
| Selenium (2 flujos) | ~9 s |
| Locust (6 escenarios de 20 s) | ~2,5–3 min |
| MTTR TA-15 smoke (30 s de caída) | ~74 s + arranque |
| Levantar stack local (Docker PG + migrar + seed + backend + Vite) | 5–10 min la primera vez |
| Subir los md y adjuntar archivos a Notion | 15–30 min manual |
| Docker/CI y validador | 1–2 h (validador ya hecho; Docker/CI opcional) |

Nota: el incumplimiento de metas (p. ej. p95 ≤ 1 s o escalado 2,2×) se documenta como límite, no se oculta.

- **Docker y CI**: subir `09_docker_reproducibilidad.md`.
