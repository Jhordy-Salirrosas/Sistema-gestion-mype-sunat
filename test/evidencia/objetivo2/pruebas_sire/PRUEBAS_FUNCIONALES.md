# Pruebas Funcionales — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Módulo:** SIRE (RVIE/RCE)  
**Fecha de ejecución:** 10 de diciembre de 2026  
**Responsable:** Diego Alonso Toledo Chiclayo  
**Herramienta:** `curl` / Node `fetch` (API); Playwright/Selenium (UI no ejecutado en esta corrida)

## 1. Casos CP-01 a CP-05

| ID | Caso | Endpoint / acción | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|
| CP-01 | Login con credenciales válidas | `POST /api/v1/auth/login` | 200 + Token | 200 + token obtenido | ✅ PASE |
| CP-02 | Guardar credenciales SIRE | `POST /api/v1/sire/configuracion` | 200 + `configured:true` | 200 + `success:true` + `configured:true` | ✅ PASE |
| CP-03 | Mapear cuentas PCGE | `POST/GET /api/v1/sire/mapeo-contable` | 200 con cuentas válidas | 200; `VENTAS→701`, `IGV→401`, cuentas activas | ✅ PASE |
| CP-04 | Acceso denegado a mapeo con CONTADOR | `GET /api/v1/sire/mapeo-contable` | 403 | 403; “Acceso denegado: Se requiere uno de los roles [ADMIN, ADMINISTRADOR].” | ✅ PASE |
| CP-05 | Acceso sin token a configuración | `POST /api/v1/sire/configuracion` sin `Authorization` | 401 | 401; “Encabezado de autorización ausente.” | ✅ PASE |

## 2. Detalle

### CP-01 — Login exitoso

- **Objetivo:** Verificar que un administrador activo pueda autenticarse.
- **Pasos:** Enviar email `admin@mype.pe` y contraseña del entorno; validar `accessToken`.
- **Resultado:** HTTP 200, token obtenido y utilizado por los siguientes casos.
- **Evidencia:** `capturas/captura_login.png`; respuesta registrada sin mostrar el JWT.

### CP-02 — Guardar credenciales SIRE

- **Objetivo:** Persistir Client ID, Client Secret, usuario SOL y clave SOL.
- **Pasos:** Autenticarse como ADMIN; enviar los cuatro campos a `/api/v1/sire/configuracion`; validar `configured`.
- **Resultado:** HTTP 200, `success: true`, `configured: true`. Los valores se marcan como `[REDACTADO]` en la documentación.
- **Evidencia:** `capturas/captura_guardado.png`.

### CP-03 — Mapeo contable PCGE

- **Objetivo:** Asignar cuentas del catálogo PCGE a conceptos SIRE.
- **Pasos:** Autenticarse como ADMIN; enviar `VENTAS` con cuenta `701` e `IGV` con cuenta `401`; consultar el mapeo.
- **Resultado:** HTTP 200; `VENTAS → 701 (Mercaderías)` e `IGV → 401 (Gobierno nacional)`, ambas activas.
- **Evidencia:** Registro JSON de la respuesta; no se modificó lógica de negocio.

### CP-04 — Acceso denegado con rol CONTADOR

- **Objetivo:** Confirmar que la administración del mapeo está restringida a ADMIN.
- **Pasos:** Iniciar sesión como `contador@mype.pe`; solicitar `GET /api/v1/sire/mapeo-contable`.
- **Resultado:** HTTP 403 con el mensaje de roles autorizados.
- **Evidencia:** `pruebas_formales/funcionales/resultados_funcionales.log`.

### CP-05 — Acceso sin token

- **Objetivo:** Confirmar que la configuración SIRE no es pública.
- **Pasos:** Enviar `POST /api/v1/sire/configuracion` sin encabezado de autorización.
- **Resultado:** HTTP 401; no se procesa la solicitud.
- **Evidencia:** `pruebas_formales/funcionales/resultados_funcionales.log`.

## 3. Conclusión funcional

**5 de 5 casos funcionales PASE.** El administrador puede autenticarse, guardar credenciales y administrar el mapeo contable; el CONTADOR no puede acceder a la administración del mapeo y los endpoints protegidos rechazan solicitudes sin token. No se expusieron credenciales reales en este documento.
