# Casos de prueba funcionales — Módulo SIRE

**Responsable:** Diego Alonso Toledo Chiclayo  
**Fecha:** 04 de diciembre de 2026  
**Entorno:** Local (`localhost:3000` y `localhost:5174`)  
**Producción:** `https://sync-sunat.pages.dev`  
**Herramienta:** `curl` / Node `fetch` para API; Playwright/Selenium para UI (no ejecutado en esta corrida)  
**Atributo de calidad (ISO 25010):** Idoneidad funcional, Seguridad, Eficiencia de desempeño

---

## 1. Manifiesto de evidencia

| Archivo | Casos | Qué se audita |
|---|---|---|
| `CP-01_registro-funcional-sire.json` | CP-01, CP-02, CP-03, CP-07, CP-08, CP-09, CP-10, CP-11, CP-12 | Batería funcional del SIRE: login, guardado y cifrado de credenciales, RBAC, mapeo contable e importación TXT. |
| `CP-02_registro-integracion-sire.json` | CP-04, CP-05, CP-06 | Integración con SUNAT: consulta de periodos, estado final y manejo del error controlado. |
| `CP-03_registro-e2e-sire.json` | E2E-SIRE-01 | Flujo completo: login → credenciales → consulta → estado final. |
| `capturas/captura_login.png` | CP-01 | Evidencia visual del login exitoso y token obtenido. |
| `capturas/captura_guardado.png` | CP-02 | Evidencia visual del guardado de credenciales. |
| `capturas/captura_consulta.png` | CP-04 | Evidencia visual de la consulta encolada (HTTP 202 + messageId). |
| `capturas/captura_estado_final.png` | CP-05 | Evidencia visual del estado COMPLETED con periodos 2025 y 2026. |

Las capturas y los JSON fueron sanitizados: no contienen JWT, Client Secret, clave SOL ni contraseñas.

---

## 2. Tabulación de resultados

| Caso | Resultado verificado |
|---|---|
| CP-01 | Login de administrador exitoso: HTTP 200 y token obtenido. |
| CP-02 | Credenciales SIRE guardadas: HTTP 200, `success: true`, `configured: true`. |
| CP-03 | Los cuatro campos de `sire_configurations` tienen prefijo `sol:v1:`. |
| CP-04 | Consulta de periodos encolada: HTTP 202 con `messageId`. |
| CP-05 | Job finalizado en `COMPLETED` con periodos 2025 y 2026 para el libro 140000. |
| CP-06 | SUNAT rechazó credenciales inválidas: job `FAILED` con `SUNAT_HTTP_400`. |
| CP-07 | CONTADOR recibe HTTP 403 en `/sire/mapeo-contable`. |
| CP-08 | Acceso sin token a `/sire/configuracion` recibe HTTP 401. |
| CP-09 | Mapeo contable guardado con cuentas PCGE 701 y 401, ambas activas. |
| CP-10 | TXT válido importado: HTTP 202 y job encolado. |
| CP-11 | TXT sin prefijo LE rechazado: HTTP 400. |
| CP-12 | El payload del job no transporta credenciales; solo IDs y códigos de consulta. |

---

## 3. Detalle de casos de prueba

### CP-01: Login exitoso con administrador

- **Objetivo del caso:** Verificar que el administrador pueda iniciar sesión y obtener un JWT.
- **Nombre de la prueba:** Login exitoso del administrador.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional.
- **Casos de uso:** CU-SIRE-01 — Autenticación de usuario.
- **Prioridad:** Alta.
- **Pasos:**
  1. Enviar `POST /api/v1/auth/login` con `admin@mype.pe`.
  2. Usar la contraseña de prueba configurada en el entorno.
  3. Verificar el código HTTP y la presencia de `accessToken`.
- **Resultado esperado:** HTTP 200 + token JWT.
- **Resultado de la prueba:** **PASE**. HTTP 200, token obtenido y usado para los siguientes casos. El token no se almacena en la evidencia.
- **Evidencia:** `capturas/captura_login.png`, `CP-01_registro-funcional-sire.json`.

### CP-02: Guardar credenciales SIRE

- **Objetivo del caso:** Verificar que el usuario administrador pueda guardar las credenciales SIRE de su empresa.
- **Nombre de la prueba:** Guardar credenciales SIRE.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional.
- **Casos de uso:** CU-SIRE-02 — Guardar credenciales SIRE.
- **Prioridad:** Alta.
- **Pasos:**
  1. Autenticarse como administrador.
  2. Enviar `POST /api/v1/sire/configuracion` con Client ID, Client Secret, usuario SOL y clave SOL.
  3. Verificar `success` y `configured` en la respuesta.
- **Resultado esperado:** HTTP 200 + `configured: true`.
- **Resultado de la prueba:** **PASE**. HTTP 200, `success: true`, `configured: true`; los valores sensibles no se incluyen en la evidencia.
- **Evidencia:** `capturas/captura_guardado.png`, `CP-01_registro-funcional-sire.json`.

### CP-03: Verificar cifrado de credenciales en Supabase

- **Objetivo del caso:** Comprobar que las credenciales no se guardan en texto plano.
- **Nombre de la prueba:** Verificación de cifrado en `sire_configurations`.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional / Seguridad.
- **Casos de uso:** CU-SIRE-03 — Protección de credenciales.
- **Prioridad:** Alta.
- **Pasos:**
  1. Guardar las credenciales mediante el endpoint de configuración.
  2. Consultar `client_id_enc`, `client_secret_enc`, `sol_user_enc` y `sol_password_enc` en `sire_configurations`.
  3. Verificar el prefijo `sol:v1:` en los cuatro campos.
- **Resultado esperado:** Los cuatro campos cifrados con prefijo `sol:v1:`.
- **Resultado de la prueba:** **PASE**. Los cuatro campos devolvieron `true` al comprobar el prefijo; no se extrajeron valores cifrados a la evidencia.
- **Evidencia:** `CP-01_registro-funcional-sire.json` (verificación SQL), sin captura con secretos.

### CP-04: Consultar periodos del libro 140000

- **Objetivo del caso:** Verificar el encolado de una consulta de periodos SIRE contra SUNAT.
- **Nombre de la prueba:** Consulta de periodos SIRE.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Integración.
- **Casos de uso:** CU-SIRE-04 — Consultar periodos SIRE.
- **Prioridad:** Alta.
- **Pasos:**
  1. Autenticarse como administrador.
  2. Enviar `POST /api/v1/sire/periodos` con `{ "bookCode": "140000" }`.
  3. Verificar HTTP 202 y el `messageId`.
- **Resultado esperado:** HTTP 202 + `messageId`.
- **Resultado de la prueba:** **PASE**. HTTP 202 con `messageId 9ae2f6f3-4dc1-4696-a0ed-086822b7141d`.
- **Evidencia:** `capturas/captura_consulta.png`, `CP-02_registro-integracion-sire.json`.

### CP-05: Verificar estado final COMPLETED

- **Objetivo del caso:** Verificar que el worker obtenga los periodos reales de SUNAT.
- **Nombre de la prueba:** Estado final COMPLETED con periodos reales.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Integración.
- **Casos de uso:** CU-SIRE-05 — Consultar estado de periodos.
- **Prioridad:** Alta.
- **Pasos:**
  1. Usar el `messageId` de CP-04.
  2. Consultar `GET /api/v1/sire/periodos/status/:messageId` hasta obtener un estado final.
  3. Verificar los periodos devueltos.
- **Resultado esperado:** `COMPLETED` con periodos 2025 y 2026.
- **Resultado de la prueba:** **PASE**. HTTP 200, `COMPLETED` en el segundo polling; se devolvieron los ejercicios **2026** (202601–202612) y **2025** (202505–202512). En 2026, 202611 y 202612 figuran como “No Presentado”; el resto de periodos listados figura como “Presentado”.
- **Evidencia:** `capturas/captura_estado_final.png`, `CP-02_registro-integracion-sire.json`.

### CP-06: Consultar periodos con credenciales inválidas

- **Objetivo del caso:** Verificar que un rechazo de SUNAT se traduzca en un estado controlado y no en una excepción no gestionada.
- **Nombre de la prueba:** Consulta con credenciales inválidas.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Integración / Negativo.
- **Casos de uso:** CU-SIRE-06 — Manejo de errores SUNAT.
- **Prioridad:** Media.
- **Pasos:**
  1. Guardar credenciales con un Client ID inválido.
  2. Enviar una consulta a `/api/v1/sire/periodos` con `bookCode: 140000`.
  3. Consultar el estado del job.
- **Resultado esperado:** Job `FAILED` con `SUNAT_HTTP_400`.
- **Resultado de la prueba:** **PASE (caso negativo)**. El job terminó `FAILED` con error exacto `SUNAT_HTTP_400`: “SUNAT rechazó la solicitud. Verifica el usuario SOL, la clave y el libro consultado.”
- **Evidencia:** `CP-02_registro-integracion-sire.json` (registro sanitizado de la ejecución controlada).

### CP-07: Acceso a mapeo contable con rol CONTADOR

- **Objetivo del caso:** Verificar el control de acceso basado en roles para la administración del mapeo contable SIRE.
- **Nombre de la prueba:** Acceso a `/sire/mapeo-contable` con CONTADOR.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional / Seguridad.
- **Casos de uso:** CU-SIRE-07 — Autorización por rol.
- **Prioridad:** Alta.
- **Pasos:**
  1. Iniciar sesión con `contador@mype.pe`.
  2. Enviar `GET /api/v1/sire/mapeo-contable` con el token del CONTADOR.
  3. Verificar el código HTTP.
- **Resultado esperado:** HTTP 403.
- **Resultado de la prueba:** **PASE**. HTTP 403 con mensaje: “Acceso denegado: Se requiere uno de los roles [ADMIN, ADMINISTRADOR].”
- **Evidencia:** `pruebas_formales/funcionales/resultados_funcionales.log`, `CP-01_registro-funcional-sire.json`.

### CP-08: Acceso a configuración sin token

- **Objetivo del caso:** Verificar que el endpoint de configuración SIRE exija autenticación.
- **Nombre de la prueba:** Acceso sin token a `/sire/configuracion`.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional / Seguridad.
- **Casos de uso:** CU-SIRE-08 — Autenticación obligatoria.
- **Prioridad:** Alta.
- **Pasos:**
  1. Enviar `POST /api/v1/sire/configuracion` sin encabezado `Authorization`.
  2. Verificar el código HTTP y el mensaje.
- **Resultado esperado:** HTTP 401.
- **Resultado de la prueba:** **PASE**. HTTP 401, mensaje: “Encabezado de autorización ausente.”
- **Evidencia:** `pruebas_formales/funcionales/resultados_funcionales.log`, `CP-01_registro-funcional-sire.json`.

### CP-09: Mapeo contable con cuentas PCGE

- **Objetivo del caso:** Asignar cuentas del PCGE a los conceptos SIRE y persistir el mapeo.
- **Nombre de la prueba:** Guardar mapeo contable SIRE.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional.
- **Casos de uso:** CU-SIRE-09 — Configurar mapeo contable.
- **Prioridad:** Media.
- **Pasos:**
  1. Autenticarse como administrador.
  2. Enviar `POST /api/v1/sire/mapeo-contable`.
  3. Mapear `VENTAS` a la cuenta `701` e `IGV` a la cuenta `401`.
  4. Consultar el mapeo guardado.
- **Resultado esperado:** HTTP 200 y cuentas activas del PCGE.
- **Resultado de la prueba:** **PASE**. HTTP 200; `VENTAS → 701 (Mercaderías)` e `IGV → 401 (Gobierno nacional)`, ambas activas.
- **Evidencia:** `CP-01_registro-funcional-sire.json` (GET/POST de mapeo).

### CP-10: Importar archivo TXT válido

- **Objetivo del caso:** Verificar la importación de una propuesta SIRE con nombre oficial.
- **Nombre de la prueba:** Importación de TXT válido.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional.
- **Casos de uso:** CU-SIRE-10 — Importar propuesta SIRE.
- **Prioridad:** Media.
- **Pasos:**
  1. Autenticarse como administrador.
  2. Enviar `POST /api/v1/sire/importar` con el archivo `LE20614142503-RVIE-202612.txt`.
  3. Verificar HTTP 202 y `messageId`.
- **Resultado esperado:** HTTP 202 + job encolado.
- **Resultado de la prueba:** **PASE**. HTTP 202 con `messageId 982eb847-b14c-4be2-a86b-dde8da649620`, periodo 202612 y libro `RVIE_VENTAS`.
- **Evidencia:** `CP-01_registro-funcional-sire.json`.

### CP-11: Importar archivo TXT inválido

- **Objetivo del caso:** Rechazar archivos que no cumplen el nombre oficial `LE<RUC>-<LIBRO>-<PERIODO>`.
- **Nombre de la prueba:** Importación de TXT inválido.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Funcional / Negativo.
- **Casos de uso:** CU-SIRE-11 — Validación de archivo.
- **Prioridad:** Media.
- **Pasos:**
  1. Autenticarse como administrador.
  2. Enviar `POST /api/v1/sire/importar` con `archivo-sin-prefijo.txt`.
  3. Verificar el rechazo.
- **Resultado esperado:** HTTP 400.
- **Resultado de la prueba:** **PASE**. HTTP 400 con detalle: “El archivo debe comenzar con "LE" (formato oficial LE<RUC>-<LIBRO>-<PERIODO>).”
- **Evidencia:** `CP-01_registro-funcional-sire.json`.

### CP-12: Verificar ausencia de secretos en el payload del job

- **Objetivo del caso:** Confirmar que la cola no transporta credenciales SIRE.
- **Nombre de la prueba:** Payload del job sin secretos.
- **Responsable:** Diego Alonso Toledo Chiclayo.
- **Fecha:** 04 de diciembre de 2026.
- **Tipo:** Seguridad / Verificación estática.
- **Casos de uso:** CU-SIRE-12 — Protección de secretos en cola.
- **Prioridad:** Alta.
- **Pasos:**
  1. Revisar la estructura `SirePeriodsJobData` enviada a PgBoss.
  2. Ejecutar la prueba unitaria que verifica las claves del payload.
  3. Confirmar que las credenciales se obtienen desde `SireConfiguration` al procesar el trabajo.
- **Resultado esperado:** Payload solo con `messageId`, `companyId`, `ruc` y `bookCode`.
- **Resultado de la prueba:** **PASE**. La prueba unitaria “never travels the credentials in the queued payload” valida que el trabajo no contiene credenciales.
- **Evidencia:** `test/unit/sire/sirePeriodsJobConsumer.spec.ts`, `CP-01_registro-funcional-sire.json`.

---

## 4. Conclusión general

Los **12 casos definidos se encuentran en estado PASE**. El módulo SIRE autentica correctamente, guarda y cifra las credenciales, consulta periodos reales de SUNAT para el libro 140000 y devuelve los ejercicios 2025 y 2026 en estado `COMPLETED`. También se validaron los controles negativos y de seguridad: credenciales inválidas producen `SUNAT_HTTP_400`, el rol CONTADOR no accede al mapeo contable, la configuración exige token y los payloads de cola no incluyen secretos.

La evidencia del flujo real se conserva sanitizada en `pruebas_sire/`. Las capturas no contienen JWT ni credenciales. No fue necesario modificar el código de la aplicación.
