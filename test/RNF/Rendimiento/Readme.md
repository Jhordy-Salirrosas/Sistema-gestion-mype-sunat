# Pruebas RNF de Rendimiento

## Alcance implementado

Los lanzadores de esta carpeta reutilizan los harness existentes de
`test/load/rendimiento/` para evitar mantener dos versiones de k6:

| Caso | Ejecución | Alcance real |
|---|---|---|
| RNF-REN-01 | `npm run test:rnf:rendimiento:api` | Ingesta con `POST /api/v1/invoices` (202 + cola transaccional), validación de datos inválidos (400), exportación PLE, conciliación SIRE y mezcla fija. NestJS corre contra PostgreSQL efímero; SUNAT/SIRE externos están desactivados. |
| RNF-REN-02 | `npm run test:rnf:rendimiento:sire` | Regla de conciliación SIRE aislada con dataset sintético y checksum estable; no incluye API, base de datos ni servicios SUNAT. |
| RNF-REN-03 | `npm run test:rnf:rendimiento:resiliencia` | Pruebas existentes de circuit breaker para MTTD/MTTR con reloj virtual determinista. No representa una medición de interrupción de servicios externos en tiempo real. |

RNF-REN-01 mide el tiempo de respuesta HTTP 202 como confirmación de
encolamiento (incluye validación, transacción y outbox); no mide el tiempo de
procesamiento posterior, la generación/firma XML ni el resultado de SUNAT. El
escenario de validación verifica el rechazo DTO de datos inválidos y no persiste
comprobantes. Los pilotos de 10 segundos no equivalen a las corridas de
aceptación de 10 minutos. Las muestras observadas del backend superaron 80 MB
tanto para RSS como para heap; en las ocho corridas abreviadas, RSS y heap
también excedieron ese límite. El resultado de latencia no debe interpretarse
como cumplimiento integral de ese criterio.

RNF-REN-03 verifica las transiciones y límites configurados, pero no mide
detección/recuperación integrada con tiempos reales. No se declararán cumplidos
esos criterios más amplios con resultados de estos alcances parciales.

## Estado de aceptación

- Ingesta y validación DTO: 3/3 corridas de 10 minutos aprobaron sus umbrales
  funcionales y de latencia/throughput; ambas excedieron 80 MB de memoria.
- PLE: 1 corrida de aceptación de 10 minutos aprobó; la segunda quedó
  interrumpida. Después, 2 repeticiones abreviadas de 60 segundos aprobaron;
  no reemplazan las repeticiones de 10 minutos faltantes.
- SIRE por API: 3 repeticiones abreviadas de 60 segundos; 2 tuvieron una
  respuesta HTTP 500 y 1 aprobó. La causa no está identificada.
- Carga mixta: 3 repeticiones abreviadas de 60 segundos; 2 tuvieron una
  respuesta HTTP 500 en la ruta SIRE y 1 aprobó.
- La corrida completa de 10 minutos se detuvo para priorizar la documentación.
  La verificación abreviada posterior tomó aproximadamente 13 min 37 s; sus
  resultados no equivalen a aceptación prolongada.

El detalle caso por caso y el estado de cada criterio está en
[`Documentacion-Pruebas-RNF-Rendimiento.md`](../../../../Documentacion-Pruebas-RNF-Rendimiento.md).
El resumen estructurado de las ocho corridas abreviadas está en
[`api-verificacion-abreviada.json`](../../evidencias/RNF/Rendimiento/resumen/api-verificacion-abreviada.json).

## Determinismo y seguridad

- Los datos y el orden de las operaciones están fijados por los harness.
- El benchmark API reinicia una base PostgreSQL local efímera en
  `127.0.0.1:55432`; no utiliza la base configurada en `.env`.
- El servicio HTTP de prueba escucha solo en `127.0.0.1:3310`.
- SUNAT Beta y llamadas SIRE externas están deshabilitadas.
- Las repeticiones, tasa y duración se registran en el manifiesto por corrida.
- Los tiempos medidos pueden variar entre ejecuciones aunque el protocolo y los
  datos permanezcan iguales.

## Ejecución

Ejecutar desde `Sistema-gestion-mype-sunat/`. Se requiere Node.js, dependencias
instaladas, Docker Desktop operativo y k6 disponible en `PATH`.

Piloto corto de verificación en PowerShell:

```powershell
$env:SCENARIOS = "invoice,validation"
$env:RUNS = "1"
$env:DURATION = "10s"
$env:WARMUP_DURATION = "5s"
npm run test:rnf:rendimiento:api
Remove-Item Env:\SCENARIOS, Env:\RUNS, Env:\DURATION, Env:\WARMUP_DURATION
```

Corrida configurada por defecto (3 repeticiones de `invoice`, `validation`,
`ple`, `sire` y `mixed`; 5 op/s, 10 minutos y 60 segundos de calentamiento):

```powershell
npm run test:rnf:rendimiento:api
```

El benchmark de regla SIRE requiere el build existente en `dist/`. Ejecuta
tres corridas por defecto; se puede limitar a una para un piloto:

```powershell
$env:RUNS = "1"
$env:DURATION = "10s"
$env:WARMUP_DURATION = "5s"
npm run test:rnf:rendimiento:sire
Remove-Item Env:\RUNS, Env:\DURATION, Env:\WARMUP_DURATION
```

Las pruebas de resiliencia usan reloj virtual y se repiten tres veces por
defecto:

```powershell
npm run test:rnf:rendimiento:resiliencia
```

Si un comando termina con error, revisar su log de ejecución y no interpretar
una corrida incompleta como resultado aprobado.