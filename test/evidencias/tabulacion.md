# Tabulación de Evidencias — Módulo M1 (`invoices`)

> Documento generado automáticamente por `test/evidencias/generar-tabulacion.mjs` únicamente a partir de los archivos `resultados.json` emitidos por Jest.

## 1. Resumen por tipo de prueba

| Tipo de prueba | Fuente JSON | Ejecución (UTC) | Suites (Total / Pasadas / Fallidas / Omitidas) | Casos (Total / Pasados / Fallidos / Omitidos) | Tasa de éxito (casos) | Duración | Estado |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| Unitaria (M1) | `test/evidencias/unitaria/resultados.json` | `2026-12-09T17:23:33.721Z` | 172 / 172 / 0 / 0 | 2466 / 2466 / 0 / 0 | 100.00% | 385.55 s | **PASS** |
| Integración (M1) | `test/evidencias/integracion/resultados.json` | `2026-12-09T17:14:11.163Z` | 20 / 18 / 2 / 0 | 116 / 99 / 17 / 0 | 85.34% | 114.75 s | **FAIL** |
| E2E (M1) | `test/evidencias/e2e/resultados.json` | `2026-12-09T17:13:55.924Z` | 3 / 1 / 2 / 0 | 24 / 11 / 13 / 0 | 45.83% | 12.96 s | **FAIL** |
| Blackbox API (M1) | `test/evidencias/blackbox/resultados.json` | `2026-12-09T17:13:34.961Z` | 1 / 1 / 0 / 0 | 25 / 25 / 0 / 0 | 100.00% | 6.94 s | **PASS** |
| **Subtotal (Unitaria + Integración + E2E)** | — | — | **195 / 191 / 4 / 0** | **2606 / 2576 / 30 / 0** | **98.85%** | **513.25 s** | **FAIL** |
| **Total General (incluyendo Blackbox API)** | — | — | **196 / 192 / 4 / 0** | **2631 / 2601 / 30 / 0** | **98.86%** | **520.20 s** | **FAIL** |

## 2. Desglose de Casos Blackbox API (Sanitización M1)

| Categoría | Caso evaluado | Estado | Duración | Observación (salida real) |
| --- | --- | --- | ---: | --- |
| 1. Nombre comercial con números | rechaza nombre comercial con números en alta de cliente (/api/v1/master-data/partners) con HTTP 400 | PASS | 169 ms | Validado/rechazado correctamente por el backend |
| 2. Razón social inválida | rechaza razón social vacía o solo espacios en emisión (/api/v1/invoices/emitir) con HTTP 400 | PASS | 31 ms | Validado/rechazado correctamente por el backend |
| 2. Razón social inválida | rechaza razón social vacía o solo espacios en alta de cliente (/api/v1/master-data/partners) con HTTP 400 | PASS | 23 ms | Validado/rechazado correctamente por el backend |
| 2. Razón social inválida | rechaza razón social con caracteres inválidos ("@@@###$$$") en emisión (/api/v1/invoices/emitir) con HTTP 400 | PASS | 23 ms | Validado/rechazado correctamente por el backend |
| 2. Razón social inválida | rechaza razón social con caracteres inválidos ("@@@###$$$") en alta de cliente (/api/v1/master-data/partners) con HTTP 400 | PASS | 22 ms | Validado/rechazado correctamente por el backend |
| 3. Correo con punto inmediatamente antes de la @ | rechaza correo "usuario.@empresa.pe" en alta de cliente (/api/v1/master-data/partners) con HTTP 400 | PASS | 21 ms | Validado/rechazado correctamente por el backend |
| 4. DNI de 9 dígitos sin truncar | rechaza DNI de 9 dígitos ("123456789") en emisión de boleta (/api/v1/invoices/emitir) sin truncar | PASS | 76 ms | Validado/rechazado correctamente por el backend |
| 4. DNI de 9 dígitos sin truncar | rechaza DNI de 9 dígitos ("123456789") en ruta fiscal (/api/v1/invoices) sin truncar | PASS | 44 ms | Validado/rechazado correctamente por el backend |
| 4. DNI de 9 dígitos sin truncar | rechaza DNI de 9 dígitos ("123456789") en alta de cliente (/api/v1/master-data/partners) sin truncar | PASS | 20 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad negativa (-2) en /api/v1/invoices/emitir con HTTP 400 | PASS | 23 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad negativa (-2) en ruta fiscal /api/v1/invoices con HTTP 400 | PASS | 20 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad cero (0) en /api/v1/invoices/emitir con HTTP 400 | PASS | 19 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad cero (0) en ruta fiscal /api/v1/invoices con HTTP 400 | PASS | 19 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad decimal (1.5) para unidad NIU en /api/v1/invoices/emitir con HTTP 400 | PASS | 20 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad decimal (1.5) cuando se omite unidad y el producto es NIU en /api/v1/invoices/emitir con HTTP 400 | PASS | 29 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | rechaza cantidad decimal (1.5) para unidad NIU en ruta fiscal /api/v1/invoices con HTTP 400 | PASS | 19 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | permite cantidad decimal (1.5) para unidad de peso KGM en /api/v1/invoices/emitir con HTTP 201 | PASS | 94 ms | Validado/rechazado correctamente por el backend |
| 5. Cantidad de emisión negativa, decimal y cero | permite cantidad decimal (1.5) para unidad de peso KGM en ruta fiscal /api/v1/invoices con HTTP 202 | PASS | 59 ms | Validado/rechazado correctamente por el backend |
| 6. RUC con letras | rechaza RUC emisor con letras ("2010007097A") en /api/v1/invoices con HTTP 400 | PASS | 19 ms | Validado/rechazado correctamente por el backend |
| 6. RUC con letras | rechaza RUC adquirente con letras ("2010007097A") en /api/v1/invoices/emitir con HTTP 400 | PASS | 33 ms | Validado/rechazado correctamente por el backend |
| 6. RUC con letras | rechaza RUC con letras ("2010007097A") en alta de cliente (/api/v1/master-data/partners) con HTTP 400 | PASS | 16 ms | Validado/rechazado correctamente por el backend |
| 7. Correlativo negativo | rechaza correlativo negativo (-1) en alta fiscal (/api/v1/invoices) con HTTP 400 | PASS | 18 ms | Validado/rechazado correctamente por el backend |
| 7. Correlativo negativo | rechaza correlativo_inicial negativo (-1) en alta de serie (/api/v1/invoices/series) con HTTP 400 | PASS | 17 ms | Validado/rechazado correctamente por el backend |
| 7. Correlativo negativo | rechaza correlativo negativo (-1) en vista previa de resumen diario (/api/v1/invoices/resumenes/diario) con HTTP 400 | PASS | 20 ms | Validado/rechazado correctamente por el backend |
| 7. Correlativo negativo | rechaza correlativo negativo (-1) en vista previa de comunicación de baja (/api/v1/invoices/resumenes/baja) con HTTP 400 | PASS | 16 ms | Validado/rechazado correctamente por el backend |

## 3. Detalle de fallos y omisiones por tipo de prueba

### Unitaria (M1)

- Todas las suites (172/172) y casos (2466/2466) aprobaron sin omisiones.

### Integración (M1)

- **Suites con fallos (2):**

| Archivo de suite | Casos (Pasados / Fallidos / Omitidos) | Primer fallo registrado |
| --- | --- | --- |
| `test/integration/invoices/outbox.integration.spec.ts` | 2 / 1 / 0 | con SUNAT caído, 9 de 10 facturas responden 202 en menos de 500 ms: Error: Solo 4/10 respuestas fueron menores a 800 ms. Tiempos (ms): 531.6, 617.5, 693.5, 971.9, 901.2, 833.2, 765.7, 1042.6, 1115.3, 1170.6 |
| `test/integration/invoices/notasSaldoHttp.integration.spec.ts` | 0 / 16 / 0 | 07 pantalla: parcial, total restante, snapshot, reintento y exceso: Error: Command failed: C:/Program Files/nodejs/node.exe ./node_modules/prisma/build/index.js migrate deploy · Loaded Prisma config from prisma7.config.ts. · Prisma schema loaded from prisma/schema. |

### E2E (M1)

- **Suites con fallos (2):**

| Archivo de suite | Casos (Pasados / Fallidos / Omitidos) | Primer fallo registrado |
| --- | --- | --- |
| `test/e2e/invoices/invoiceQuery.e2e-spec.ts` | 1 / 9 / 0 | devuelve el listado paginado con el contrato del frontend: Error: expected 200 "OK", got 500 "Internal Server Error" · ---- |
| `test/e2e/invoices/invoices.e2e-spec.ts` | 0 / 4 / 0 | rechaza peticiones sin token de autorización (401): Error: JWT_SECRET no está configurada. La autenticación no puede arrancar sin un secreto propio. |

### Blackbox API (M1)

- Todas las suites (1/1) y casos (25/25) aprobaron sin omisiones.

