# Pruebas de Caja Negra — Compras y Ventas (Playwright)

| Campo | Valor |
|---|---|
| Tipo de prueba | Caja negra (UI), entradas inválidas y límites |
| Alcance | Alta de compra nacional y punto de venta |
| Entorno | Local: Vite `:5173` + backend `:3000` + PostgreSQL 16 |
| Navegador | Chromium (Playwright 1.65.2) |
| Fecha de ejecución | 17/12/2026 (04:28 UTC) |
| Comando | `npm run test:blackbox:compras-ventas` |
| Resultado | **4/4 PASE** · 25,7 s |

## Casos y resultados

| ID | Entrada / condición | Resultado esperado | Resultado obtenido |
|---|---|---|---|
| CN-CV-01 | RUC de proveedor 20100070971 (dígito verificador inválido), al salir del campo | Rechazo con explicación de la causa | PASE — «El RUC no supera la validación del dígito verificador (Módulo 11).» |
| CN-CV-02 | Razón social compuesta solo de espacios | Rechazar sin registrar la compra | PASE — «La razón social del proveedor es obligatoria.» |
| CN-CV-03 | Dos filas con el mismo SKU CEM-001 | Rechazar el comprobante | PASE — «No puedes repetir el mismo SKU en varias filas del comprobante.» |
| CN-CV-04 | Punto de venta con producto agregado pero sin cliente | Bloquear el cobro | PASE — «Cobrar y emitir» está deshabilitado |

Las validaciones no crean compras ni ventas: la evidencia se toma antes de cualquier escritura.

## Evidencia y archivos

- Capturas: `Fronted-sistema-mype-sunat/test/evidencias/blackbox/compras-ventas/CN-CV-01-ruc-invalido.png`, `CN-CV-02-razon-social-vacia.png`, `CN-CV-03-sku-duplicado.png`, `CN-CV-04-pos-sin-cliente.png`.
- Resultado JSON: `Fronted-sistema-mype-sunat/test/evidencias/blackbox/compras-ventas/playwright-results.json` (4 passed).
- Código: `Fronted-sistema-mype-sunat/test/blackbox/compras-ventas/CN-CV.spec.ts` y `playwright.blackbox.compras-ventas.config.ts`.

## Placeholders

> 📷 **CAPTURA CN-CV-01** — subir `CN-CV-01-ruc-invalido.png` (mensaje de RUC inválido visible).
> 📷 **CAPTURA CN-CV-02** — subir `CN-CV-02-razon-social-vacia.png`.
> 📷 **CAPTURA CN-CV-03** — subir `CN-CV-03-sku-duplicado.png`.
> 📷 **CAPTURA CN-CV-04** — subir `CN-CV-04-pos-sin-cliente.png` (botón deshabilitado visible).
> 🎬 **VIDEO OPCIONAL** — grabar un recorrido de un caso negativo; no se generó automáticamente para esta config (video: off).

## Reproducción

```powershell
cd Fronted-sistema-mype-sunat
npm run test:blackbox:compras-ventas
```
