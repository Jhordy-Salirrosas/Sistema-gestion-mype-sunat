# Resultado de tres repeticiones: conciliación SIRE aislada

## Alcance del dictamen

Las tres corridas válidas cumplen los umbrales propuestos para **la regla compilada `ReconciliationMatcherRule` y su arnés HTTP local**. Este resultado no representa la API NestJS completa, PostgreSQL, procesamiento XML/PLE, carga mixta ni SUNAT Beta; por tanto, no basta para declarar aprobado todo el objetivo del Project Charter.

## Configuración reproducida

- Tasa: 5 operaciones/s durante 600 s; calentamiento de 60 s excluido.
- Dataset sintético fijo: 1.000 registros locales y 1.000 registros SIRE.
- SHA-256 del dataset: `06775e455b151864396af158b549735e8c8f0f3cd0a83aae9b9dbc1efa791efb`.
- Criterios por corrida: promedio HTTP <= 500 ms, P95 HTTP <= 1.000 ms, throughput >= 5 op/s, cero fallos, cero iteraciones descartadas y checks al 100 %.
- Los tres manifests registran la misma configuración y hash del script k6, SUT, matcher y dataset.

## Resultados por corrida

| Corrida | HTTP promedio | HTTP P95 | Throughput | Regla promedio | Regla P95 | Solicitudes | Ventana observada | RSS pico | Heap pico | CPU Node |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [1 — 05:36:41 UTC](../ejecuciones/local-controlada/sire-reconciliation/corrida-2026-12-12T05-36-41-506Z/report.md) | 4,980 ms | 7,236 ms | 5,0017 op/s | 2,217 ms | 3,446 ms | 3.001 | 599,994 s | 68,32 MiB | 15,87 MiB | 2,03 % |
| [2 — 05:54:37 UTC](../ejecuciones/local-controlada/sire-reconciliation/corrida-2026-12-12T05-54-37-537Z/report.md) | 5,654 ms | 8,538 ms | 5,0017 op/s | 2,481 ms | 3,796 ms | 3.001 | 599,999 s | 68,32 MiB | 15,88 MiB | 2,36 % |
| [3 — 06:05:48 UTC](../ejecuciones/local-controlada/sire-reconciliation/corrida-2026-12-12T06-05-48-650Z/report.md) | 6,862 ms | 11,165 ms | 5,0017 op/s | 2,839 ms | 4,899 ms | 3.001 | 600,004 s | 68,07 MiB | 15,82 MiB | 2,54 % |

Las tres corridas registraron cero solicitudes fallidas, cero iteraciones descartadas y 100 % de checks aprobados. Se generaron el resumen k6, puntos raw, manifest, CSV de recursos y logs en cada carpeta.

## Resumen estadístico

| Métrica | Media entre corridas | Rango observado | Umbral |
|---|---:|---:|---:|
| HTTP promedio | 5,832 ms | 4,980–6,862 ms | <= 500 ms |
| HTTP P95 | 8,980 ms | 7,236–11,165 ms | <= 1.000 ms |
| Throughput | 5,0017 op/s | 5,0017–5,0017 op/s | >= 5 op/s |
| Procesamiento de la regla promedio | 2,512 ms | 2,217–2,839 ms | <= 500 ms |
| Procesamiento de la regla P95 | 4,047 ms | 3,446–4,899 ms | <= 1.000 ms |
| RSS pico | 68,237 MiB | 68,07–68,32 MiB | Sin límite acordado |
| Heap usado pico | 15,857 MiB | 15,82–15,88 MiB | Sin límite acordado |
| CPU Node | 2,310 % de un núcleo | 2,03–2,54 % | Informativo |

La media de P95 se calcula como el promedio aritmético de los tres P95 individuales; **no** es un P95 combinado de todas las solicitudes. El throughput se calcula con las solicitudes medidas divididas por los 600 s del escenario; el `rate` general de k6 incluye también el calentamiento.

## Conclusión

**Aprobado en 3/3 corridas para el escenario local aislado de conciliación SIRE.** Las latencias y el consumo de recursos variaron entre corridas, aunque el fixture, la configuración, el conteo mínimo y la regla de decisión se mantuvieron fijos. La reproducibilidad garantiza repetir el mismo workload y criterios, no tiempos idénticos ni el cumplimiento de operaciones aún no probadas.

Para dictaminar el objetivo completo aún faltan escenarios del plan para XML, generación/lectura PLE, API con una base de datos exclusivamente de prueba y carga mixta. La verificación Beta es independiente y no se ejecutó; no se envió carga a SUNAT.
