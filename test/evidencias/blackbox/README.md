# Evidencia de Pruebas Blackbox API — Módulo M1 (`invoices`)

## Escenario

Suite automatizada de caja negra a nivel HTTP API (`test/blackbox/invoices/apiSanitizacion.blackbox-spec.ts`) sobre el `AppModule` real de NestJS (`HttpExceptionFilter`, `ValidationPipe` equivalente a `src/main.ts`, `AuthGuard` -> `SessionMembershipService`, `CapabilityGuard`, `ActionPermissionsGuard`, `WarehouseAccessService` y persistencia real en PostgreSQL 18.3 local `ta13_test` con `CompanyRole` y `User` sembrados).

Tras la corrida inicial que detectó **7 huecos de validación** (`15/22`), en la **Parte A** se aplicaron validaciones de entrada mínimas y aditivas en DTOs, validadores y controlador de M1 y `master-data/partners` (con mensajes que identifican el campo inválido) y se re-ejecutó la suite blackbox ampliada a **25 casos** sobre el código actualizado de `main`.

### 7 huecos originales detectados vs. corrección implementada

| # | Vector original (corrida inicial `FAIL`) | Respuesta previa | Corrección en backend (Parte A) | Respuesta actual |
| --- | --- | --- | --- | --- |
| 1 | `tradeName: 'Comercial 12345'` en `POST /api/v1/master-data/partners` | HTTP `201` | Regla `TRADE_NAME_SIN_NUMEROS_RE` (`/^[^\d]*$/`) en `BasePartnerOptionalFieldsDto.tradeName` (`masterDataDto.ts`) y `validarDatosTercero` (`partnerInputValidation.ts`) | HTTP `400` (`tradeName`) |
| 2a | `customer_legal_name: '@@@###$$$'` en `POST /api/v1/invoices/emitir` | HTTP `201` | Reglas `RAZON_SOCIAL_PERMITIDA_RE` + `RAZON_SOCIAL_ALFANUM_RE` (`taxpayerIdValidator.ts`) aplicadas en `EmitirComprobanteDto` y `CreateInvoiceDto` | HTTP `400` (`customer_legal_name`) |
| 2b | `legalName: '@@@###$$$'` en `POST /api/v1/master-data/partners` | HTTP `201` | Mismas reglas de razón social en `CreatePartnerDto`, `UpdatePartnerDto` y `validarDatosTercero` | HTTP `400` (`legalName`) |
| 3a | `cantidad: 1.5` con unidad `NIU` en `POST /api/v1/invoices/emitir` | HTTP `201` | `UNIDADES_ENTERO_OBLIGATORIO` (`sunatCatalogs.ts`) y `cantidadValidaParaUnidad` (`sunatCatalogsQuery.ts`) aplicados en `EmitirComprobanteDto.items` y `creationGuards.ts` (`prepareCreation`) | HTTP `400` (`cantidad`) |
| 3b | `cantidad: 1.5` con unidad `NIU` en `POST /api/v1/invoices` | HTTP `202` | Validación `cantidadValidaParaUnidad` en `CreateInvoiceDto.payload_ubl` y `creationGuards.ts` | HTTP `400` (`cantidad`) |
| 4a | `?correlativo=-1` en `GET /api/v1/invoices/resumenes/diario` | HTTP `200` | Helper `correlativoDe()` en `InvoiceQueryController` rechazando enteros `< 1`, negativos, decimales o texto | HTTP `400` (`correlativo`) |
| 4b | `?correlativo=-1` en `GET /api/v1/invoices/resumenes/baja` | HTTP `200` | Helper `correlativoDe()` en `InvoiceQueryController` | HTTP `400` (`correlativo`) |

### Ajuste de contexto de unidad en el spec blackbox

En la categoría **5 (Cantidad de emisión negativa, decimal y cero)**:
- Los dos casos existentes de cantidad `1.5` sobre `SKU_SERVICIO` (`NIU`) mantienen la exigencia de HTTP `400` e incorporan verificación de que la respuesta mencione el campo `cantidad`.
- Se añadió un caso para comprobar que al omitir `unidad` en `POST /api/v1/invoices/emitir`, `prepareCreation` hereda la unidad del producto (`NIU`) y rechaza `1.5` con HTTP `400`.
- Se sembró un segundo producto `SKU_KGM` (`BB-KGM-001`, `sunat_unit_code: 'KGM'`) y se añadieron 2 casos positivos que verifican que `cantidad: 1.5` **sí** se admite para unidades de peso (`KGM`), devolviendo HTTP `201` en `/api/v1/invoices/emitir` y HTTP `202` en `/api/v1/invoices`.

## Datos técnicos

- **Suite implementada:** `test/blackbox/invoices/apiSanitizacion.blackbox-spec.ts` (25 casos)
- **Configuración Jest dedicada:** `test/jest-blackbox.json` (`testRegex: "\\.blackbox-spec\\.ts$"`, `setupFiles: ["<rootDir>/setup.ts"]`, `testTimeout: 30000`)
- **Comandos de ejecución:** `npm run test:blackbox` / `npm run test:evidencias:blackbox`
- **Base de datos y runtime:** Node.js `v26.13.0`, Jest `30.5.2`, PostgreSQL `18.3` (`127.0.0.1:5432/ta13_test`)
- **Timestamp de inicio (UTC):** `2026-12-09T17:13:34.961Z`
- **Archivo JSON generado:** `test/evidencias/blackbox/resultados.json`
- **Tabulación derivada:** `test/evidencias/tabulacion.md`

## Salidas

- **Suites ejecutadas:** 1 total — **1 pasada**, **0 fallidas**, **0 omitidas**
- **Casos ejecutados:** 25 totales — **25 pasados**, **0 fallidos**, **0 omitidos** (tasa de aprobación de casos: **100.00%**)
- **Duración registrada:** 6.94 s
- **Código de salida del proceso:** `0` (`success: true`)

## Resultado

- **Estado reportado por Jest:** **PASS** (`1/1` suite aprobada; `25/25` casos aprobados).
- Los 7 huecos detectados originalmente quedaron corregidos y verificados mediante aserciones de rechazo (`400`) y contraste positivo (`KGM` `1.5` -> `201`/`202`), con resultados completos en `test/evidencias/blackbox/resultados.json` y `test/evidencias/tabulacion.md`.
