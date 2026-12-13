# Índice de Pruebas — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Fecha:** 10 de diciembre de 2026

## Documentos

| Archivo | Descripción |
|---|---|
| [PRUEBAS_UNITARIAS.md](PRUEBAS_UNITARIAS.md) | Resultados de Jest/Vitest, cobertura global y tablas de cobertura por carpeta del backend y frontend. |
| [PRUEBAS_FUNCIONALES.md](PRUEBAS_FUNCIONALES.md) | Casos CP-01 a CP-05: login, guardado de credenciales, mapeo PCGE, acceso denegado y acceso sin token. |
| [PRUEBAS_INTEGRACION.md](PRUEBAS_INTEGRACION.md) | Casos CP-06 a CP-10: consulta de periodos, estado COMPLETED, error SUNAT_HTTP_400, importación TXT y payload seguro. |
| [PRUEBAS_CAJA_NEGRA.md](PRUEBAS_CAJA_NEGRA.md) | Casos negativos de autenticación, autorización, validación de archivo y errores externos. |
| [PRUEBAS_CARGA.md](PRUEBAS_CARGA.md) | Diez iteraciones contra el endpoint de periodos con latencias mínima, promedio y máxima. |

## Evidencias

- Capturas del flujo: `pruebas_sire/capturas/`
- Diagrama Mermaid del módulo: `evidencias/diagramas/diagrama_sire.md`
- Diagrama renderizado: `evidencias/diagramas/diagrama_sire.png`
- Cobertura HTML backend: `coverage/lcov-report/index.html`
- Cobertura frontend: `../Fronted-sistema-mype-sunat/coverage/index.html` (relativa al repositorio frontend)

## Resumen ejecutivo

- Backend: **4,669 tests aprobados / 0 fallidos**; cobertura global 94.08% statements, 82.59% branches, 91.62% functions, 95.65% lines.
- Frontend: **1,773 tests aprobados / 0 fallidos**; cobertura global 75.99% statements, 73.16% branches, 67.76% functions, 77.67% lines.
- E2E SIRE: login 200, credenciales 200, periodos 202 y estado final **COMPLETED** con periodos 2025 y 2026.
- Carga: 10/10 solicitudes exitosas, 670 ms promedio, 0% errores.
