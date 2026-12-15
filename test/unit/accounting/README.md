# Pruebas unitarias — Módulo de Contabilidad (Backend)

Suite de Jest del módulo de Contabilidad. Cada caso de prueba se identifica como
`CP-CON-XX` y agrupa los archivos que validan un mismo caso de uso.

## Ejecución

```powershell
# Suite completa
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/unit/accounting

# Un caso de prueba concreto
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --verbose test/unit/accounting/CP-CON-10.reabrir-periodo.spec.ts
```

## Logs y reportes

- `logs/contabilidad.log` — salida completa de la ejecución.
- `logs/contabilidad.json` — reporte JSON con cada archivo, prueba y duración.

Se regeneran con:

```powershell
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand `
  --json --outputFile=test/unit/accounting/logs/contabilidad.json `
  test/unit/accounting 2>&1 | Tee-Object -FilePath test/unit/accounting/logs/contabilidad.log
```

## Mapa de casos de prueba

| CP | Caso de uso | Archivos | Escenarios |
| --- | --- | --- | --- |
| CP-CON-01 | Gestionar el catálogo de cuentas | `catalogo-cuentas`, `catalogo-casos-uso`, `alta-cuenta`, `edicion-cuenta`, `integridad-catalogo`, `repositorio-catalogo`, `cuentas-tesoreria`, `validacion-tesoreria` | Principal, alternativo y error |
| CP-CON-02 | Registrar asiento contable | `registrar-asiento`, `validar-asiento`, `partida-doble`, `orden-asientos`, `fecha-creacion`, `trazabilidad` | Principal y error |
| CP-CON-03 | Registrar asiento desde facturación | `asiento-facturacion` | Principal |
| CP-CON-04 | Consultar libro diario | `libro-diario` | Principal |
| CP-CON-05 | Consultar libro mayor | dentro de `reabrir-periodo` (bloque de cuentas con movimientos) | Principal |
| CP-CON-06 | Consultar reportes del período | `reportes-periodo` | Principal |
| CP-CON-09 | Gestionar períodos contables | `abrir-ejercicio`, `eliminar-periodo` | Principal y alternativo |
| CP-CON-10 | Reabrir período contable | `reabrir-periodo` | Principal, alternativo y error |
| CP-CON-11 | Cerrar el ejercicio | `asiento-cierre`, `cierre-anual`, `cierre-ejercicio`, `cierre-extremo-a-extremo` | Principal y alternativo |
| CP-CON-12 | Configurar reglas de contabilización | `reglas-por-defecto`, `distribucion-importes`, `repositorio-reglas`, `mapeo-contable` | Principal y alternativo |
| CP-CON-13 | Exportar libros electrónicos | `trama-diario`, `trama-tributaria`, `nombre-archivo-ple`, `estructura-trama`, `validar-trama` | Principal, alternativo y error |
| CP-CON-14 | Auditar la contabilidad | `auditoria-contable`, `regularizacion`, `conciliacion-igv` | Principal y alternativo |
| CP-CON-15 | Persistencia y contrato de la API | `repositorio-asientos`, `concurrencia-numeracion`, `controlador-contabilidad`, `controlador-plan-cuentas` | Principal y error |

## Convención

- Archivo: `CP-CON-XX.<slug>.spec.ts`
- Primer `describe`: `'CP-CON-XX | <Caso de uso>'`
- Cada `it` describe el escenario que cubre.

## Estado

40 archivos · 294 pruebas · todas en verde.
