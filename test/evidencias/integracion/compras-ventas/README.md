# Integridad concurrente — Compras y Ventas

**Entorno:** local, PostgreSQL 16, clúster de 4 instancias, Node 24.24.0.
**Resultado:** PASS (`"ok": true`). El resultado incluye compra duplicada (1 × 201 y 14 × 409), recepción y pago concurrentes, 20 compras de documentos distintos, numeración única de compras/cotizaciones/asientos y la nota de crédito concurrente: 1 × 201, 9 × 400, una nota, S/ 60.
**Log:** [`resultado-integridad.json`](resultado-integridad.json).
**Script:** [`integrity-concurrency.mjs`](integrity-concurrency.mjs).

Comando ejecutado (con el clúster arriba):

```powershell
$env:BASE_URL='http://localhost:3300'
$env:DATABASE_URL='postgresql://postgres:test@localhost:5435/escalabilidad_cv'
node .\test\evidencias\integracion\compras-ventas\integrity-concurrency.mjs
```

El script usa el API y la base local; no toca producción.
