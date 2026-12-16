# Acta de Conformidad de Indicadores de Éxito

**SYNC-SUNAT — Sistema de gestión financiera para MYPES con integración a SUNAT**

**Fecha de emisión:** 16 de diciembre de 2026

En la fecha 16 de diciembre de 2026, se tiene constatado que los indicadores de éxito del proyecto **SYNC-SUNAT — Sistema de gestión financiera para MYPES con integración a SUNAT** han sido revisados y aprobados por el cliente, cumpliendo con los términos de referencia del alcance del proyecto y las especificaciones establecidas en el Project Charter. Por lo tanto, se **EMITE ESTA ACTA DE CONFORMIDAD**.

## Indicadores de éxito

| Identificador | Indicador | Resultado aceptado | Evidencia |
|---|---|---|---|
| I1 | Aprobación del Project Charter (OE1) | Conforme: acta emitida | Acta de Conformidad del Project Charter |
| I2 | Aprobación del diseño de arquitectura de integración ligera y asíncrona y sus diagramas de componentes (OE2) | Conforme: arquitectura implementada y desplegada | Informe final, sección de arquitectura; anexo de diagramas |
| I3 | Módulo asíncrono operativo con tiempo de encolamiento ≤ 3 s y pérdida de operaciones ≤ 1 % ante cortes de conexión (OE3) | Conforme en la corrida de resiliencia: P95 de aceptación 0,68 ms y pérdida 0 % | Informe final, tablas 14 y 16; anexo de pruebas |
| I4 | Ingesta de archivos TXT del PLE con validación Debe = Haber y detección de discrepancias con SIRE (OE4) | Conforme: 220 asientos cuadrados y 9 propuestas SIRE conciliadas | Informe final, tablas 15 y 16; anexos de pruebas |
| I5 | Interfaz web funcional y validada para visualizar el estado de envíos y las inconsistencias (OE5) | Conforme: `syncsunat.tech` con bandeja y monitor | Informe final; capturas y documentación de pruebas |
| I6 | Despliegue funcional en la nube dentro del presupuesto planificado (OE6) | Conforme: capa gratuita; gasto S/ 161 | Informe final, tabla 16 |
| I7 | Informe de pruebas de resiliencia aprobado: recuperación ≥ 95 % y latencia P95 ≤ 1000 ms (OE7) | Conforme en la evaluación del informe: recuperación 100 % y P95 0,68 ms | Informe final, tablas 14 y 16; anexo de pruebas |

## Firmas

| Rol | Nombre | Firma |
|---|---|---|
| Representante del Cliente | Walter Manuel Cueva Chavez | |
| Representante del Proyecto | Saldaña Ylquimiche Oliver Alexis | |

---

*Acta preparada a partir de la plantilla de indicadores y de la tabla de resultados del informe final. Las firmas quedan pendientes. Los resultados de las nuevas corridas de escalabilidad de Compras y Ventas están documentados por separado en el repositorio y no sustituyen los umbrales de este acta.*
