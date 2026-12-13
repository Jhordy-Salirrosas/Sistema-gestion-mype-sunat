# Pruebas de Carga — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Módulo:** SIRE (RVIE/RCE)  
**Fecha de ejecución:** 10 de diciembre de 2026  
**Endpoint:** `POST /api/v1/sire/periodos` con `{ "bookCode": "140000" }`  
**Método:** 10 iteraciones HTTP reales con autenticación ADMIN (k6/Postman Runner no disponible).

## 1. Resumen

| Métrica | Resultado |
|---|---:|
| Iteraciones | 10 |
| Solicitudes exitosas (202 + messageId) | 10/10 |
| Errores | 0 |
| Porcentaje de error | 0% |
| Latencia promedio | 670 ms |
| Latencia mínima | 659 ms |
| Latencia máxima | 684 ms |

## 2. Detalle por iteración

| Iteración | Estado HTTP | messageId | Latencia |
|---:|---:|---|---:|
| 1 | 202 | Sí | 675 ms |
| 2 | 202 | Sí | 684 ms |
| 3 | 202 | Sí | 674 ms |
| 4 | 202 | Sí | 675 ms |
| 5 | 202 | Sí | 675 ms |
| 6 | 202 | Sí | 675 ms |
| 7 | 202 | Sí | 662 ms |
| 8 | 202 | Sí | 659 ms |
| 9 | 202 | Sí | 660 ms |
| 10 | 202 | Sí | 660 ms |

## 3. Conclusión

La prueba de 10 iteraciones no presentó errores HTTP ni respuestas sin `messageId`. La latencia se mantuvo estable entre 659 ms y 684 ms, con un promedio de 670 ms. Los jobs generados quedan en la cola SIRE para su procesamiento asíncrono.
