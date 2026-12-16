# Evidencia funcional — Ventas y Compras

**Entorno:** producción de pruebas `https://syncsunat.tech` (empresa SYNC-SUNAT DEMO MYPE S.A.C., RUC 20614142503).
**Ejecución:** 16/12/2026. **Resultado:** 6/6 casos PASE.

| Caso | Resultado | Evidencia |
|---|---|---|
| 3.1 Emitir factura válida | PASE | `F001-00000134` ACEPTADO; base S/ 100.00, IGV S/ 18.00, total S/ 118.00; CDR 0; asiento 44. |
| 3.2 RUC del receptor inválido | PASE | HTTP 400 por validación Módulo 11; no se creó comprobante. |
| 3.3 Nota de crédito | PASE | `FC01-00000031` ACEPTADO, origen `F001-00000134`, motivo 07, S/ 82.60; saldo origen S/ 35.40; asiento 45. |
| 3.4 Descargar XML, CDR y PDF | PASE | Los tres archivos de `F001-00000134` descargados. |
| 5.1 Registrar compra y cuenta por pagar | PASE | `COM-97409185`, total S/ 1 180.00, pendiente S/ 1 180.00; asiento 46. |
| 5.2 Estado de cuenta del proveedor | PASE | Total S/ 1 180.00, pagado S/ 0.00, saldo S/ 1 180.00; incluye `COM-97409185`. |

## Estructura

```
test/evidencias/functional/compras-ventas/
├── README.md
├── resultados.json                         Respuesta consolidada de la ejecución
├── scripts/verificar-funcional.mjs         Verificación reproducible (sin crear comprobantes)
├── logs/verificacion-funcional.log         Salida de la verificación (EXIT=0)
└── archivos/20614142503-01-F001-00000134.{xml,cdr,pdf}
```

## Reproducir la verificación

Variables de entorno (no se almacenan credenciales en el repositorio):

```powershell
$env:FUNC_BASE_URL="https://syncsunat.tech"
$env:FUNC_FACTURADOR_EMAIL="<usuario facturador>"
$env:FUNC_FACTURADOR_PASSWORD="<clave>"
$env:FUNC_CONTADOR_EMAIL="<usuario contador>"
$env:FUNC_CONTADOR_PASSWORD="<clave>"
$env:FUNC_ADMIN_EMAIL="<usuario admin>"
$env:FUNC_ADMIN_PASSWORD="<clave>"
node test/evidencias/functional/compras-ventas/scripts/verificar-funcional.mjs
```

La verificación consulta los registros creados en la ejecución original y descarga XML/CDR/PDF; el único POST es el caso 3.2 (RUC inválido), que debe responder 400. El log terminó con `EXIT=0`.

## Observaciones

- El motivo 01 exige anular el saldo total del comprobante de origen; para la nota parcial de S/ 82.60 se usó el motivo **07 (devolución parcial)**.
- Los archivos XML, CDR y PDF son descargas de la factura de prueba `F001-00000134`.
- La evidencia visual de la interfaz (capturas) no está en esta carpeta; la guía actualizada está en `Docs finales/Pruebas/1 - Funcional.md` y los resultados narrativos en `Docs finales/Documentacion/1 - Funcional.md`.
- La ejecución original de alta de factura, nota y compra se realizó por API contra la empresa demo; este directorio conserva el resultado y la verificación reproducible.
