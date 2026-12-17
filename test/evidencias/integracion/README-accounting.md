# Evidencias de pruebas Integración — Contabilidad

Resultado de la corrida: **22/22 pruebas aprobadas** en 8 casos.

## Estructura

```
test/evidencias/integracion/
├── customs/logs|json/       Importaciones (compañero)
├── inventory/logs|json/     Inventario y Kardex (compañero)
├── accounting/logs|json/    Contabilidad (este módulo)
└── resumen-ejecucion.json   Consolidado con estado y duración por caso
```

## Cómo ejecutar

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm test -- test/integration/accounting
```

Resultado esperado: **8 suites y 22 pruebas aprobadas**.

## Cómo se generan

```powershell
cd Sistema-gestion-mype-sunat
$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"
npm run test:evidencias:integration
```

## Índice de casos

| Caso | Escenarios | Resultado | Duración | Evidencias |
|---|---|---|---|---|
| `CI-CON-01.integration` | 3 | APROBADO (3/3) | 4.5s | [json](accounting/json/CI-CON-01.integration.json) · [log](accounting/logs/CI-CON-01.integration.log) |
| `CI-CON-02.integration` | 3 | APROBADO (3/3) | 4.6s | [json](accounting/json/CI-CON-02.integration.json) · [log](accounting/logs/CI-CON-02.integration.log) |
| `CI-CON-03.integration` | 2 | APROBADO (2/2) | 5.1s | [json](accounting/json/CI-CON-03.integration.json) · [log](accounting/logs/CI-CON-03.integration.log) |
| `CI-CON-04.integration` | 3 | APROBADO (3/3) | 4.5s | [json](accounting/json/CI-CON-04.integration.json) · [log](accounting/logs/CI-CON-04.integration.log) |
| `CI-CON-05.integration` | 3 | APROBADO (3/3) | 4.5s | [json](accounting/json/CI-CON-05.integration.json) · [log](accounting/logs/CI-CON-05.integration.log) |
| `CI-CON-06.integration` | 3 | APROBADO (3/3) | 4.5s | [json](accounting/json/CI-CON-06.integration.json) · [log](accounting/logs/CI-CON-06.integration.log) |
| `CI-CON-07.integration` | 3 | APROBADO (3/3) | 4.2s | [json](accounting/json/CI-CON-07.integration.json) · [log](accounting/logs/CI-CON-07.integration.log) |
| `CI-CON-08.integration` | 2 | APROBADO (2/2) | 4.3s | [json](accounting/json/CI-CON-08.integration.json) · [log](accounting/logs/CI-CON-08.integration.log) |

## Hallazgos de la corrida

* `CI-CON-01-03`: un descuadre de exactamente S/ 0,01 pasa la validación de partida doble y se
  persiste con `is_balanced = false`. El cierre del período tampoco lo detecta.
* `CI-CON-03-01`: con diez emisiones simultáneas sobre el mismo período solo se graban tres; el resto
  responde 400 «No se pudo numerar el asiento … tras 3 intentos». Las invariantes se cumplen: sin
  números duplicados y sin huecos.

## Requisitos del entorno

* PostgreSQL 16 local con la base de pruebas migrada (`npx prisma migrate deploy`).
* La variable `TEST_DATABASE_URL` debe apuntar a esa base; sin ella las suites se omiten.
* No hace falta ejecutar el seed del PCGE: cada suite siembra las cuentas que usa y las limpia al
  terminar.
* `test/jest-integration.json` incluye `accounting` en su `testRegex`.
