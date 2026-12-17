# Pruebas funcionales — Compras y Ventas

| Campo | Valor |
|---|---|
| Tipo de prueba | Funcional (API HTTP, extremo a extremo por caso de uso) |
| Alcance | Ventas y Compras: factura, nota de crédito, descargas, compra nacional, cuenta por pagar y estado de cuenta |
| Entorno | Producción de pruebas: `https://syncsunat.tech` · empresa SYNC-SUNAT DEMO MYPE S.A.C. · RUC 20614142503 |
| Fecha de ejecución | 16/12/2026 |
| Herramienta | Script Node de verificación (`verificar-funcional.mjs`) contra la API, CDR y base de datos |
| Resultado | **6/6 PASE** |

## Resumen de resultados

| Caso | Prueba | Resultado | Evidencia |
|---|---|---|---|
| 3.1 | Emitir factura válida | PASE — F001-00000134 ACEPTADO; base S/ 100, IGV S/ 18, total S/ 118; CDR 0; asiento 44 | XML, CDR, PDF y `resultados.json` |
| 3.2 | RUC del receptor inválido | PASE — HTTP 400 por módulo 11; no se creó comprobante | `verificacion-funcional.log` |
| 3.3 | Nota de crédito | PASE — FC01-00000031 ACEPTADO; motivo 07; S/ 82.60; saldo origen S/ 35.40; asiento 45 | `resultados.json` |
| 3.4 | Descargar XML, CDR y PDF | PASE — los tres archivos de F001-00000134 | carpeta `archivos/` |
| 5.1 | Registrar compra y cuenta por pagar | PASE — COM-97409185; total S/ 1 180.00; saldo S/ 1 180.00; asiento 46 | `resultados.json` |
| 5.2 | Estado de cuenta del proveedor | PASE — total S/ 1 180.00; pagado S/ 0.00; saldo S/ 1 180.00; incluye COM-97409185 | `resultados.json` |

## Evidencia

- `test/evidencias/functional/compras-ventas/README.md` — detalle.
- `test/evidencias/functional/compras-ventas/resultados.json` — resultado consolidado.
- `test/evidencias/functional/compras-ventas/logs/verificacion-funcional.log` — log, `EXIT=0`.
- `test/evidencias/functional/compras-ventas/scripts/verificar-funcional.mjs` — script reproducible.
- `test/evidencias/functional/compras-ventas/archivos/` — XML, CDR y PDF de F001-00000134.

## Captura sugerida

> 📷 **CAPTURA FUN-CV-01 — consola de la verificación**
> _Mostrar la salida del script con los 6 casos en PASE y `EXIT=0`._
> Pega aquí la captura de la terminal.

## Limitaciones

- La ejecución original se hizo por API contra la empresa demo; la verificación es de solo lectura salvo el caso 3.2 (POST con RUC inválido que devuelve 400).
- No se miden tiempos ni recuperación en este documento: eso corresponde a Carga y MTTR.
