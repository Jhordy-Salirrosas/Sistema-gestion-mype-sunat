# Evidencias y documentación de pruebas — backend

Este directorio concentra la evidencia ejecutable y los logs de las pruebas de SYNC-SUNAT.
La guía general de la suite está en [`test/README.md`](../README.md).

## Documentación final por tipo de prueba

| Tipo | Documento | Evidencia y alcance |
|---|---|---|
| Funcional | [README.md](documentacion/funcional/README.md) | Ventas y Compras; incluye los 6 casos ejecutados en producción de pruebas |
| Unitaria | [README.md](documentacion/unitaria/README.md) | Escenarios unitarios y resultados de la suite backend |
| End-to-End | [README.md](documentacion/end-to-end/README.md) | Recorridos completos de negocio |
| Integración | [README.md](documentacion/integracion/README.md) | Migraciones, roles, notas de saldo, outbox e integridad concurrente |
| Caja negra | [README.md](documentacion/caja-negra/README.md) | Validaciones y comportamiento visible de la interfaz y API |
| Carga | [README.md](documentacion/carga/README.md) | Carga, resiliencia, concurrencia y escalabilidad |

## Evidencias por carpeta

| Carpeta | Contenido |
|---|---|
| [functional/](functional/) | Evidencia funcional de importaciones, inventario y Compras/Ventas |
| [unitaria/](unitaria/) | Logs y resúmenes de la suite backend; ver también [unitaria/backend/](unitaria/backend/README.md) |
| [integracion/](integracion/) | Pruebas de integración, base real y concurrencia; ver [compras-ventas/](integracion/compras-ventas/README.md) |
| [carga/](carga/) | Pruebas de carga y resiliencia |
| [escalabilidad/](escalabilidad/) | Corridas de 1, 2 y 4 instancias, 500 VUs y soak de 30 minutos |
| [blackbox/](blackbox/) | Evidencia de caja negra |
| [e2e/](e2e/) | Evidencia de recorridos extremo a extremo |

## Ejecución

```powershell
cd Sistema-gestion-mype-sunat
npm ci
npm test
```

Los logros y límites de las últimas corridas de Compras y Ventas están en
[`test/evidencias/escalabilidad/compras-ventas/README.md`](escalabilidad/compras-ventas/README.md)
y en [`test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md`](../evidencia/escalabilidad-compras-ventas/CORRECCIONES.md).

## Cierre Compras–Ventas, escalabilidad y MTTR (17/12/2026)

- [Índice de documentos para Notion](documentacion/compras-ventas/README.md).
- [Carga Locust de Compras y Ventas](documentacion/compras-ventas/05_carga_locust_compras-ventas.md).
- [Escalabilidad](documentacion/compras-ventas/06_escalabilidad_compras-ventas.md) y [MTTR — Objetivo 3](documentacion/compras-ventas/07_mttr_objetivo3.md).

