# Pruebas de Caja Negra — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Módulo:** SIRE (RVIE/RCE)  
**Fecha de ejecución:** 10 de diciembre de 2026  
**Enfoque:** Casos negativos de autenticación, autorización, validación y errores externos.

## 1. Resultados negativos

| ID | Escenario | Entrada / condición | Resultado esperado | Resultado obtenido | Estado |
|---|---|---|---|---|---|
| CN-01 | Login inválido | Email `admin@mype.pe` + password incorrecta | 401 | 401; “Credenciales de acceso incorrectas.” | ✅ PASE |
| CN-02 | Configuración sin token | `POST /sire/configuracion` sin `Authorization` | 401 | 401; “Encabezado de autorización ausente.” | ✅ PASE |
| CN-03 | Mapeo con rol CONTADOR | `GET /sire/mapeo-contable` | 403 | 403; roles requeridos [ADMIN, ADMINISTRADOR] | ✅ PASE |
| CN-04 | TXT sin prefijo LE | Archivo `archivo-sin-prefijo.txt` | 400 | 400; “El archivo debe comenzar con "LE"...” | ✅ PASE |
| CN-05 | Credenciales SUNAT inválidas | Client ID inválido + consulta de periodos | Job `FAILED` + `SUNAT_HTTP_400` | Job `FAILED` + `SUNAT_HTTP_400` | ✅ PASE |

## 2. Evidencia

- Autenticación y autorización: `pruebas_formales/funcionales/resultados_funcionales.log`.
- Importación inválida: respuesta HTTP 400 de `POST /api/v1/sire/importar`.
- Error SUNAT: `evidencias/e2e-sire.json` (ejecución controlada y sanitizada).
- Capturas disponibles en `pruebas_sire/capturas/`.

## 3. Conclusión

**5 de 5 casos negativos PASE.** Los controles de autenticación y autorización responden con los códigos esperados; la validación de archivo rechaza nombres no oficiales y el error de SUNAT queda aislado como un estado de job controlado. No se exponen credenciales reales.
