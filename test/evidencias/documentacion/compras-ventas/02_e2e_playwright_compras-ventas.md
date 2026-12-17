# Pruebas End-to-End — Compras y Ventas (Playwright)

| Campo | Valor |
|---|---|
| Tipo de prueba | End-to-End (UI real contra backend local) |
| Alcance | Compra nacional → cuenta por pagar; cotización de venta → conversión al POS |
| Entorno | Local: Vite `http://127.0.0.1:5173` + backend NestJS `:3000` + PostgreSQL 16 en Docker |
| Navegador | Chromium (Playwright 1.65.2), ventana 1440×900 |
| Fecha de ejecución | 17/12/2026 (04:27 UTC) |
| Comando | `npm run test:e2e:compras-ventas` |
| Resultado | **2/2 PASE** · 23,2 s · 0 fallidas, 0 omitidas |

## Casos

### E2E-CV-01 · Compra nacional → cuenta por pagar

- **Preparación:** datos ya cargados: SKU CEM-001 con stock, precio de compra de referencia y serie F001. Se usa un número de compra único por corrida.
- **Pasos:** login Admin → `/purchases` → **Nueva Compra Nacional** → RUC 20100070970 / FERRETERIA LOS ANDES S.A.C. → F001 + número único → SKU CEM-001 (la descripción se autocompleta) → cantidad 1, costo neto S/ 25.00 → total **S/ 29.50** → **Registrar Compra y Movimiento** → verificar la fila en el registro → `/purchases/payables` → localizar al proveedor con estado PENDIENTE.
- **Resultado:** PASE. La compra queda registrada y aparece en Cuentas por pagar como proveedor con saldo; el total mostrado en el formulario es S/ 29.50 (S/ 25.00 + IGV 18 %).
- **Evidencia visual:** `E2E-CV-01-compra-formulario.png`, `E2E-CV-01-compra-registrada.png`, `E2E-CV-01-cuenta-por-pagar.png`.

### E2E-CV-02 · Cotización de venta → convertible al punto de venta

- **Pasos:** login Admin → `/sales/cotizaciones` → **Nuevo cotización** → cliente único de prueba con «Sin documento» → descripción SERVICIO E2E → cantidad 2 × S/ 50.00 → total **S/ 100.00** → **Guardar cotización** → verificar fila BORRADOR → **Convertir a venta** → redirige a `/sales/pos?quote=…` → el POS muestra el ítem SERVICIO E2E y el total S/ 100.00.
- **Resultado:** PASE. La cotización queda guardada y su conversión precarga el punto de venta.
- **Alcance:** la prueba termina en el POS precargado; **no emite el comprobante** (la emisión exige la configuración SUNAT/certificado local que no forma parte de esta práctica).
- **Evidencia visual:** `E2E-CV-02-cotizacion-formulario.png`, `E2E-CV-02-cotizacion-guardada.png`, `E2E-CV-02-pos-precargado.png`.

## Evidencia y archivos para adjuntar

- Capturas: `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/*.png` (6).
- Resultado JSON: `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/playwright-results.json` (2 passed; duración 23 203 ms).
- Videos: `Fronted-sistema-mype-sunat/test/evidencias/e2e/compras-ventas/ejecuciones/<carpeta-de-prueba>/video.webm` (un video por caso).
- Código: `Fronted-sistema-mype-sunat/e2e/compras-ventas.spec.ts` y `playwright.compras-ventas.config.ts`.

## Placeholders

> 📷 **CAPTURA E2E-CV-01** — subir `E2E-CV-01-compra-registrada.png`: fila de compra con proveedor, documento F001, total S/ 29.50 y estado REGISTRADA.
> 📷 **CAPTURA E2E-CV-01 (2)** — subir `E2E-CV-01-cuenta-por-pagar.png`: proveedor con saldo PENDIENTE.
> 📷 **CAPTURA E2E-CV-02** — subir `E2E-CV-02-cotizacion-guardada.png` y `E2E-CV-02-pos-precargado.png`.
> 🎬 **VIDEO E2E-CV-01** — subir `…/compras-ventas-Compras–Ven-7edcd-nacional-→-cuenta-por-pagar-chromium/video.webm` (recorrido completo de la compra).
> 🎬 **VIDEO E2E-CV-02** — subir `…/compras-ventas-Compras–Ven-3bfd4-nvertible-al-punto-de-venta-chromium/video.webm`.

## Reproducción

```powershell
cd Fronted-sistema-mype-sunat
npm run test:e2e:compras-ventas
```

Requiere backend local en `:3000` con PostgreSQL 16 migrado y seed, y frontend Vite en `:5173`. La prueba asegura por API la serie de boleta B900 y el precio de venta de CEM-001 si faltan.
