# Unitarias e integración — Compras y Ventas (evidencia existente)

## Pruebas unitarias

- Backend: 13 archivos en `test/unit/purchases/` y 3 en `test/unit/sales/` (Jest, Node 24.24.0).
- Frontend: 3 archivos en `test/unit/modules/purchases/` (`nationalPurchaseModal.test.tsx`, `purchasesImportBridge.test.tsx`, `rucProveedor.test.ts`).
- Última suite completa del backend (16/12/2026): **422 suites / 4 305 pruebas PASS** — `test/evidencias/unitaria/backend/README.md` y `unitarias.log`.
- Última suite completa del frontend (16/12/2026): **256 archivos / 1 862 pruebas PASS** — `test/evidencias/unitarias/README.md`.

## Pruebas de integración — Compras y Ventas

`test/evidencias/integracion/compras-ventas/README.md`: **PASS** (`ok: true`) contra PostgreSQL 16 local y clúster de 4 instancias.

- Compra duplicada: 1 × 201 y 14 × 409.
- Recepción y pago concurrentes; 20 compras con documentos distintos.
- Numeración única de compras, cotizaciones y asientos.
- Nota de crédito concurrente: 1 × 201, 9 × 400, una nota, S/ 60.

Evidencia: `resultado-integridad.json` y `integrity-concurrency.mjs`.

## Placeholders

> 📷 **CAPTURA UNIT-CV-01** — captura de la línea final de la suite unitaria (`422 suites / 4 305 pruebas PASS`).
> 📷 **CAPTURA INT-CV-01** — captura de `resultado-integridad.json` con `"ok": true`.

## Reproducción

```powershell
cd Sistema-gestion-mype-sunat
npm test -- test/unit/purchases test/unit/sales
$env:BASE_URL='http://localhost:3300'; $env:DATABASE_URL='postgresql://postgres:test@localhost:5435/escalabilidad_cv'
node test/evidencias/integracion/compras-ventas/integrity-concurrency.mjs
```
