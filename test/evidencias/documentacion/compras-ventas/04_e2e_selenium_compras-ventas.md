# Pruebas End-to-End con Selenium — Compras y Ventas

| Campo | Valor |
|---|---|
| Tipo de prueba | End-to-End (suite de respaldo con Selenium WebDriver) |
| Alcance | Compra nacional → cuenta por pagar; cotización de venta → POS precargado |
| Entorno | Local: Vite `http://127.0.0.1:5173` + backend `:3000` + PostgreSQL 16 |
| Navegador | Microsoft Edge headless (Selenium Manager resolvió el driver) |
| Fecha de ejecución | 17/12/2026 (04:29 UTC) |
| Comando | `npm run test:e2e:selenium` |
| Resultado | **2/2 PASE** · 8,5 s |

## Casos

| ID | Flujo | Resultado | Evidencia |
|---|---|---|---|
| E2E-CV-01 (Selenium) | Compra nacional → cuenta por pagar | PASE — F001 y proveedor en el registro; proveedor con saldo en Cuentas por pagar | 3 capturas + log |
| E2E-CV-02 (Selenium) | Cotización de venta → POS precargado | PASE — fila de cotización creada y POS con el ítem y total S/ 100.00 | 3 capturas + log |

## Evidencia

- `Fronted-sistema-mype-sunat/test/evidencias/e2e-selenium/compras-ventas/resultado.json` — `ok: true`, duración 8 519 ms.
- `Fronted-sistema-mype-sunat/test/evidencias/e2e-selenium/compras-ventas/ejecucion.log` — log con `RESULTADO GLOBAL: PASE — 2/2 flujos`.
- Capturas: `E2E-CV-01-compra-formulario.png`, `E2E-CV-01-compra-registrada.png`, `E2E-CV-01-cuenta-por-pagar.png`, `E2E-CV-02-cotizacion-formulario.png`, `E2E-CV-02-cotizacion-guardada.png`, `E2E-CV-02-pos-precargado.png`.
- Código: `Fronted-sistema-mype-sunat/e2e-selenium/compras-ventas.mjs` y `README.md`.
- Dependencia: `selenium-webdriver ^4.55.0` en `Fronted-sistema-mype-sunat/package.json`.

## Placeholders

> 📷 **CAPTURA SELENIUM E2E-CV-01** — subir `E2E-CV-01-compra-registrada.png` (fila de la compra) y `E2E-CV-01-cuenta-por-pagar.png`.
> 📷 **CAPTURA SELENIUM E2E-CV-02** — subir `E2E-CV-02-cotizacion-guardada.png` y `E2E-CV-02-pos-precargado.png`.
> 🎬 **VIDEO OPCIONAL** — grabar la terminal ejecutando `npm run test:e2e:selenium` y la línea final `RESULTADO GLOBAL: PASE — 2/2 flujos`.

## Notas

- Selenium es la suite de respaldo; no reemplaza a Playwright. Usa los mismos dos flujos de negocio ya validados por Playwright/E2E.
- Requiere Microsoft Edge instalado; Selenium Manager descarga el driver automáticamente la primera vez.
- No se emite comprobante en el POS: el alcance llega hasta el POS precargado.
