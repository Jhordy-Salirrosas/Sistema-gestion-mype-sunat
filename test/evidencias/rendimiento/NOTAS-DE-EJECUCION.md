# Notas de ejecución del benchmark

Las corridas cortas sirven únicamente para validar el arnés; no son corridas de aceptación.

| Corrida | Estado | Motivo |
|---|---|---|
| `corrida-2026-12-12T05-18-54-339Z` | Invalidada | Primera versión del evaluador interpretó incorrectamente los indicadores de threshold y el throughput de la ventana etiquetada. Se conserva el raw output para trazabilidad. |
| `corrida-2026-12-12T05-20-16-156Z` | Invalidada | La carga y los checks pasaron en k6, pero el runner todavía no interpretaba correctamente el esquema de métricas exportado por k6. Se conserva el raw output para trazabilidad. |
| `corrida-2026-12-12T05-20-52-321Z` | Smoke PASS | El arnés validó el dataset y los checks con 100 registros a 5 operaciones/s durante 10 segundos. Por su corta duración, no acredita el objetivo de aceptación de 10 minutos ni reemplaza las repeticiones. |
| `corrida-2026-12-12T05-21-23-066Z` | PASS histórico, no canónico | Corrida de 10 minutos con el runner previo. El resumen de k6 conserva thresholds estrictos (`<`) aunque el reporte los presenta como inclusivos (`<=`); se conserva para trazabilidad y no se cuenta como repetición canónica. |
| `corrida-2026-12-12T05-35-37-681Z` | Smoke PASS | Validación del cálculo de ventana, throughput y resumen de recursos con 100 registros y 10 segundos. No es una corrida de aceptación. |
| `corrida-2026-12-12T05-36-41-506Z` | PASS canónico (1 de 3) | Perfil vigente: 1.000 registros por lado, 5 op/s durante 10 minutos, 3.001 solicitudes, ventana observada de 599,994 s, cero fallos/iteraciones descartadas. Evidencia completa y resumen de memoria/CPU incluidos. |
| `corrida-2026-12-12T05-48-17-174Z` | Smoke PASS | Verificación final del runner con 100 registros y 10 segundos; confirma que también se generan los logs vacíos cuando no hay salida de error. No es una corrida de aceptación. |
| `corrida-2026-12-12T05-54-37-537Z` | PASS canónico (2 de 3) | Mismo perfil, 3.001 solicitudes, ventana de 599,999 s, cero fallos/iteraciones descartadas y checks al 100 %. |
| `corrida-2026-12-12T06-05-48-650Z` | PASS canónico (3 de 3) | Mismo perfil, 3.001 solicitudes, ventana de 600,004 s, cero fallos/iteraciones descartadas y checks al 100 %. |

Las corridas invalidadas y la corrida histórica no canónica no deben usarse para decidir si el objetivo de rendimiento se cumple. El escenario aislado SIRE ya tiene tres repeticiones válidas; su consolidado está en `resumen/resultados-tres-repeticiones-sire.md`. El dataset, parámetros y carga son reproducibles, pero las latencias y recursos observados pueden variar con el estado del equipo y del sistema operativo.

El PASS canónico mide exclusivamente la regla de conciliación SIRE compilada y el arnés HTTP local. No demuestra el rendimiento integral de NestJS, PostgreSQL, XML/PLE ni SUNAT Beta; los demás escenarios del plan siguen pendientes. En la primera repetición canónica, el hash del runner es anterior a dos ajustes de generación de logs y diagnóstico que no cambian la carga, los umbrales ni el cálculo de métricas; las tres corridas mantienen el mismo hash del script k6, SUT, matcher y dataset.

El usuario confirmó que no hay una base de datos exclusiva de pruebas preparada y que no conoce un procedimiento para restaurar los fixtures. Por ello no se ejecutó carga contra `http://127.0.0.1:3000`, no se inspeccionó `.env` y no se intentó conectar con una base de datos cuya finalidad no estuviera confirmada. Antes de probar la API completa se requiere aislar la base de datos y definir cómo restaurar su estado entre corridas.
