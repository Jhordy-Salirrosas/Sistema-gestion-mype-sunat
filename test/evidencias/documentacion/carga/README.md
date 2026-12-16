# Documento de pruebas de carga — SYNC-SUNAT

> Anexo del informe técnico. Se somete al sistema a una tasa sostenida de envíos
> mientras se provoca una caída controlada del servicio externo, y se mide cuánto
> tarda en detectarla y en recuperarse.

| Campo | Valor |
|---|---|
| Tipo de prueba | Carga y resiliencia |
| Alcance | Política de cortocircuito, cola y recuperación |
| Entorno | Local — banco TA-15 con k6 y el `CircuitBreaker` real compilado |
| Ejecutado por | _(completar)_ |
| Fecha de ejecución | _(completar)_ |

---

## Descripción

El banco de pruebas levanta un servidor de laboratorio que ejercita el
`CircuitBreaker` **real compilado del proyecto** (`dist/`) con un servicio externo
falso que puede caerse a voluntad. Sobre él, k6 genera una tasa constante de
envíos.

Se mide:

- **Latencia** y **P95** de las peticiones.
- **Throughput** sostenido.
- **MTTR**: tiempo desde que se restablece el servicio hasta que drena la cola.
- **Tasa de recuperación**: proporción de comprobantes encolados que se procesan.

No se ejecuta contra el entorno desplegado: el plan gratuito de Render distorsiona
las mediciones y la prueba llenaría la base de demostración.

---

## Escenario 1 — Caída del servicio con carga sostenida

**Caso de uso:** Enviar comprobantes a tasa constante mientras el servicio externo
cae y vuelve.
**Área:** Resiliencia. **Severidad:** Alta.

### Datos de Entrada

Peticiones de envío a **10 por segundo** durante **120 segundos** de caída, con
5 segundos de calentamiento y 45 de ventana de recuperación.

### Entorno

Local. Backend compilado (`npm run build`) y k6 v2.4.0.

### Parámetros

| Parámetro | Valor |
|---|---|
| `RATE` | 10 peticiones/s (mínimo exigido 5) |
| `OUTAGE_SECONDS` | 120 |
| `WARMUP_SECONDS` | 5 |
| `RECOVERY_SECONDS` | 45 |
| Umbral P95 | ≤ 1000 ms |
| Umbral MTTR | ≤ 60 s |
| Umbral de recuperación | ≥ 95 % |
| Umbral de pérdida | ≤ 1 % |

### Respuesta de otros módulos

Durante la caída, el circuito abre tras 5 fallos y las peticiones se responden
encoladas. Al restablecerse, espera la ventana y drena.

### Condiciones iniciales

Circuito en estado **CLOSED**, cola vacía.

### Datos de Salida

Reporte `test/load/ta15/results/report.md` con las métricas y el veredicto.

### Resultados entregados

Corrida de referencia, ejecutada y verificada:

| Métrica | Valor | Umbral | Estado |
|---|---:|---:|---|
| Latencia promedio | 0.22 ms | ≤ 500 ms | ✅ |
| **P95** | **0.68 ms** | ≤ 1000 ms | ✅ |
| Throughput | 10.00 ops/s | ≥ 5 ops/s | ✅ |
| **MTTR** | **0.47 s** | ≤ 60 s | ✅ |
| **Recuperación** | **100 %** | ≥ 95 % | ✅ |

Detalle del banco en esa corrida:

- Encolados durante la caída: **1204**
- Procesados al cierre: **1204**
- Pendientes al cierre: **0** ⇒ **pérdida 0 %**
- Fallos de envío registrados: **8**
- Peticiones aceptadas después de recuperar: **466**
- Estado final del circuito: **CLOSED**

### Estado final de las variables

Cola drenada y circuito cerrado; ningún comprobante perdido.

> 📷 **CAPTURA 6.1**
> _La tabla de métricas del reporte con los cinco ✅ y `Resultado global: ✅ PASS`._
> Pega aquí la imagen.

> 📷 **CAPTURA 6.2**
> _La línea final de la consola:_ `[TA-15] avg=0.1ms p95=0.7ms rate=10.00/s mttr=0.47s recovery=100.0% => PASS`
> Pega aquí la imagen.

> 🎬 **VIDEO 6.1**
> _Grabación de la corrida completa en la terminal (unos 3 minutos, se puede
> acelerar)._
> Pega aquí el video.

---

## Escenario 2 — Apertura del circuito

**Caso de uso:** Comprobar que el sistema deja de golpear a un servicio caído.
**Área:** Resiliencia. **Severidad:** Alta.

### Datos de Entrada

Cinco fallos consecutivos contra el servicio externo simulado.

### Entorno

Suite `test/chaos/circuitBreakerChaos.spec.ts`, con el CircuitBreaker real.

### Parámetros

Umbral de apertura: **5** fallos. Estado esperado: **OPEN**. Tras la ventana,
**HALF_OPEN** y una petición de prueba.

### Respuesta de otros módulos

Un RUC del catálogo de fallos devuelve **503** con sobre SOAP; un RUC normal
recibe un **CDR aceptado** (200).

### Condiciones iniciales

Circuito cerrado.

### Datos de Salida

Transiciones de estado registradas por el circuito y respuestas del servicio.

### Resultados entregados

Conforme: **3 suites y 12 pruebas** de caos en verde, incluidas la apertura por
fallos consecutivos y la recuperación.

### Estado final de las variables

Circuito **CLOSED** al final de la suite.

> 📷 **CAPTURA 6.3**
> _La salida de `npx jest test/chaos --coverage=false` con `Tests: 12 passed`._
> Pega aquí la imagen.

---

## Escenario 3 — Resiliencia en el sistema desplegado

**Caso de uso:** Demostrar la recuperación sobre el sistema real, no en el banco.
**Área:** Resiliencia. **Severidad:** Alta.

### Datos de Entrada

Caída activada por API sobre el backend desplegado; cinco comprobantes emitidos
desde la pantalla durante la caída.

### Entorno

`https://syncsunat.tech` y la API en Render. Comandos
`node scripts/demo-resiliencia-prod.mjs --fase on` y `--fase off`.

### Parámetros

El backend expone `GET /api/v1/resilience/metrics` con el estado del circuito y
los tiempos `mttdSeconds` y `mttrSeconds`.

### Respuesta de otros módulos

Los comprobantes quedan encolados y drenan al restablecer el servicio.

### Condiciones iniciales

Circuito cerrado y cola vacía en producción.

### Datos de Salida

Tabla de estado antes/durante/después, con MTTD y MTTR medidos por el servidor.

### Resultados entregados

_(completar con la salida del comando `--fase off`)_

### Estado final de las variables

Circuito cerrado, cola drenada y servicio restablecido.

> 📷 **CAPTURA 6.4**
> _La caída activa y los comprobantes en cola._
> Pega aquí la imagen.

> 📷 **CAPTURA 6.5**
> _La tabla del comando `--fase off` con MTTD y MTTR._
> Pega aquí la imagen.

> 🎬 **VIDEO 6.2**
> _Grabación: activar la caída → emitir → restablecer → ver el drenaje._
> Pega aquí el video. Es la evidencia más difícil de discutir.

---

## Resumen de la matriz

| N° | Caso de uso | Área | Estado | Severidad |
|---|---|---|---|---|
| 4.1 | Venta con SUNAT caído no se pierde | Resiliencia | PASE | Alta |
| 4.2 | El circuit breaker abre ante fallos sostenidos | Resiliencia | PASE | Alta |
| — | Recuperación en el desplegado | Resiliencia | _(PASE / OBSERVADO)_ | Alta |

---

## Indicadores del charter que cubre

| Indicador | Cómo se cubre |
|---|---|
| **I3** encolamiento ≤ 3 s · pérdida ≤ 1 % | 1204 encolados y 1204 procesados ⇒ pérdida **0 %** |
| **I7** recuperación ≥ 95 % · P95 ≤ 1000 ms | **100 %** de recuperación y **0.68 ms** de P95 |

---

## Lista de evidencias

- [ ] Captura 6.1 — Tabla de métricas del reporte
- [ ] Captura 6.2 — Línea final `=> PASS`
- [ ] Video 6.1 — Corrida completa
- [ ] Captura 6.3 — Suites de caos
- [ ] Captura 6.4 — Caída activa con comprobantes en cola
- [ ] Captura 6.5 — MTTD y MTTR del desplegado
- [ ] Video 6.2 — Recorrido de resiliencia en producción

**Archivo de evidencia:** `Evidencias/07-carga/report.md` (el reporte completo que
genera el banco).
