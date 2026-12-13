# Pruebas de Integración — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Módulo:** SIRE (RVIE/RCE)  
**Fecha de ejecución:** 10 de diciembre de 2026  
**Responsable:** Diego Alonso Toledo Chiclayo  
**Entorno:** Backend local `http://localhost:3000` + SUNAT

## 1. Casos CP-06 a CP-10

| ID | Caso | Endpoint / integración | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|
| CP-06 | Consultar periodos | `POST /api/v1/sire/periodos` | 202 + `messageId` | 202 + `448da1de-4416-4759-991d-9827c3a883cb` | ✅ PASE |
| CP-07 | Verificar estado final | `GET /api/v1/sire/periodos/status/:id` | `COMPLETED` con 2025 y 2026 | `COMPLETED` con ejercicios 2026 y 2025 | ✅ PASE |
| CP-08 | Manejo de error SUNAT | Credenciales inválidas + consulta | `FAILED` con `SUNAT_HTTP_400` | `FAILED`, error `SUNAT_HTTP_400` | ✅ PASE (negativo) |
| CP-09 | Importar TXT válido | `POST /api/v1/sire/importar` | 202 + job encolado | 202 + `messageId` | ✅ PASE |
| CP-10 | Payload seguro del job | Cola SIRE / `SirePeriodsJobData` | Sin secretos en el payload | Solo IDs y códigos de consulta | ✅ PASE (unit/static) |

## 2. Detalle

### CP-06 — Consulta real de periodos

- **Objetivo:** Encolar una consulta del libro 140000 con las credenciales SIRE guardadas.
- **Pasos:** Login ADMIN; guardar credenciales; esperar consistencia; `POST /api/v1/sire/periodos` con `{ "bookCode": "140000" }`.
- **Resultado:** HTTP 202 con `messageId 448da1de-4416-4759-991d-9827c3a883cb`.
- **Evidencia:** `capturas/captura_consulta.png`.

### CP-07 — Estado final COMPLETED

- **Objetivo:** Confirmar que el worker obtuvo datos reales desde SUNAT.
- **Pasos:** Consultar el estado del `messageId` hasta `COMPLETED`.
- **Resultado:** HTTP 200; estado `COMPLETED`; se devolvieron los ejercicios **2026** y **2025**. En 2026, `202611` y `202612` aparecen como “No Presentado”; `202601–202610` como “Presentado”. En 2025, `202505–202512` aparecen como “Presentado”.
- **Evidencia:** `capturas/captura_estado_final.png`.

### CP-08 — Credenciales inválidas

- **Objetivo:** Verificar que un rechazo de SUNAT quede registrado como estado controlado.
- **Pasos:** Guardar un Client ID inválido; encolar consulta; consultar estado final.
- **Resultado:** Job `FAILED`, código `SUNAT_HTTP_400`, mensaje: “SUNAT rechazó la solicitud. Verifica el usuario SOL, la clave y el libro consultado.”
- **Evidencia:** Ejecución controlada documentada en `evidencias/e2e-sire.json` (sanitizada).

### CP-09 — Importación TXT válida

- **Objetivo:** Aceptar una propuesta con nombre oficial y encolarla.
- **Pasos:** Autenticarse como ADMIN; enviar `LE20614142503-RVIE-202612.txt` a `/api/v1/sire/importar`.
- **Resultado:** HTTP 202 con `messageId 4f150f26-7017-4e5f-b033-b180b1e06d70`; `estado: PENDING`.
- **Evidencia:** Respuesta JSON sanitizada de la ejecución.

### CP-10 — Payload del job sin secretos

- **Objetivo:** Confirmar que las credenciales no viajan en la cola.
- **Pasos:** Revisar el contrato `SirePeriodsJobData` y la prueba unitaria que inspecciona las claves del payload.
- **Resultado:** El payload contiene únicamente `messageId`, `companyId`, `ruc` y `bookCode`; las credenciales se resuelven desde `SireConfiguration` al procesar.
- **Evidencia:** `test/unit/sire/sirePeriodsJobConsumer.spec.ts` — caso “never travels the credentials in the queued payload”.

## 3. Observación operativa

En una primera ejecución inmediata tras el guardado se obtuvo `CREDENTIALS_UNAVAILABLE` por una carrera de propagación; al repetir con una espera de consistencia de 1.5 s, el flujo terminó `COMPLETED`. La condición no se reprodujo en la ejecución final documentada.

## 4. Conclusión de integración

**5 de 5 casos PASE.** El flujo real con SUNAT devolvió periodos de 2025 y 2026; el caso negativo de credenciales inválidas produjo el código esperado y la importación válida quedó encolada. No se incluyeron secretos reales en esta evidencia.
