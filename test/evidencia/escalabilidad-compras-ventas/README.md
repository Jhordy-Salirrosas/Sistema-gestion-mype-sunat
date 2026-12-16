# Escalabilidad — Compras y Ventas (SYNC-SUNAT)

Evidencia reproducible de las pruebas de **escalabilidad** del módulo de Compras y Ventas. Corrida final del 15/12/2026, entorno local, sin tráfico ni datos de producción.

> **Ronda de correcciones posterior:** ver [CORRECCIONES.md](./CORRECCIONES.md). Este README conserva la línea base de los puntos 4 y 5; CORRECCIONES registra las métricas antes/después, el cambio a Node 24.24.0 y el esquema en 99 migraciones.

## 1. Qué se probó

**Atributo de calidad:** escalabilidad horizontal del backend, con rendimiento y consistencia transaccional como métricas de soporte.

**Flujo ejercitado:**

- Compras: crear compra, listar compras, detalle, cuentas por pagar, estado de cuenta de proveedor, crear orden de compra, recibir compra y pagar compra.
- Ventas: crear cotización, listar cotizaciones, cambiar estado y consultar resumen/lista de cierres de caja.
- Cierre de caja: conflicto concurrente del mismo día.
- Comprobantes de pago y asientos contables generados por compras/pagos.

**Puntos cubiertos en esta ronda:**

4. **2 y 4 instancias** (punto 4): rampas a 300 VUs con 1, 2 y 4 instancias; se repitió la línea base de 1 instancia con la versión final.
5. **Rampa, integridad, fallo de réplica y soak** (punto 5): extensión a 500 VUs, prueba de integridad concurrente, fallo y reinicio de una réplica y soak de 30 minutos.

**Carga mixta:** aproximadamente 70 % lectura / 30 % escritura; el detalle está en `test/load/compras-ventas/k6-compras-ventas.js`.

## 2. Arquitectura de prueba

- PostgreSQL 16 local en Docker (`dsh-ci-pg`), base `escalabilidad_cv`, 98 migraciones y seed demo (26 SKUs, 1 almacén, 5 roles).
- Cuatro procesos NestJS independientes en los puertos `3201`–`3204`, todos contra la misma base.
- Balanceador local round-robin con health check a `/health` (`test/load/compras-ventas/lb.mjs`), puerto `3300`.
- k6 para la carga; se usan `ramping-vus` y el resumen por acción para identificar el cuello de botella.
- Muestreo de CPU/RSS de los procesos Node y de conexiones/CPU de PostgreSQL (`sample-resources.ps1`).
- Autenticación con el usuario demo `admin@mype.pe`; el script renueva sesión de forma escalonada si supera 10 minutos.
- SUNAT/SIRE desactivados; no se emitió ningún comprobante real.

> El `.env` del backend puede apuntar a Supabase. Para estas pruebas se debe sobrescribir `DATABASE_URL` y `DIRECT_URL` con la base local y mantener `SUNAT_SIRE_INTEGRATION_ENABLED=false`. No ejecutar este arnés con las credenciales de producción.

## 3. Resultados finales de los puntos 4 y 5

Las corridas de esta sección se hicieron con la versión final del backend (commit `2557553a`), es decir, con las correcciones de numeración, timeout, secuencia de órdenes > 9999 y estado de cuenta. Cada corrida de rampa partió de base recreada desde migraciones y seed.

| Instancias | VUs máx. | Iteraciones | Iteraciones/s | HTTP req/s | p95 HTTP | Media HTTP | Fallos de checks |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 300 | 19 017 | 154,67 | 169,56 | 2,27 s | 740 ms | 0 / 20 807 |
| 2 | 300 | 28 186 | 229,45 | 252,27 | 2,19 s | 498 ms | 0 / 30 948 |
| 4 | 300 | 38 444 | 312,31 | 343,66 | 1,52 s | 364 ms | 1 / 42 262 |
| 4 (extensión) | 500 | 15 676 | 228,91 | 249,16 | 3,40 s | 1 266 ms | 0 / 17 022 |

**Lectura:**

- El throughput crece **1,49×** con 2 instancias y **2,03×** con 4 instancias frente a 1 (eficiencia de 74,4 % y 50,7 %). El umbral de 2,2× para 4 instancias no se alcanza; el de 1,4× para 2 instancias sí.
- A 300 VUs con 4 instancias se alcanzan 343,66 req/s y una media de 364 ms; el **p95 de 1,52 s no cumple** el umbral de 1 s. La media sí cumple el umbral de 500 ms.
- La corrida de 4 instancias presentó **1 fallo de 42 303 peticiones** (`purchase_pay`). No se capturó el detalle del código de respuesta; no se declara 0 errores. Las corridas de 1 y 2 instancias no tuvieron fallos.
- A 500 VUs el sistema responde sin errores, pero el throughput **cae** a 249,16 req/s y el p95 sube a 3,40 s: es el punto de saturación observado.
- El límite observado no está en el número de procesos NestJS: la base PostgreSQL compartida concentra la contención. El escalado no es lineal.

### Fallo y reinicio de una réplica

Con 4 instancias y carga constante de 100 iteraciones/s (200 VUs), se detuvo la instancia `3204` y se reinició durante la corrida de 3 minutos. El balanceador la retiró y volvió a incorporarla cuando respondió `/health`.

- 18 001 iteraciones, 19 842 HTTP requests, 99,28 iteraciones/s y 109,43 req/s.
- p95 HTTP de 82,6 ms; media de 26,4 ms.
- 19 800 de 19 801 checks aprobados; el único fallo fue un `quote_status` con 502 mientras la instancia salía de rotación.
- Tras el reinicio, la instancia volvió a `/health` y el balanceador la reincorporó aproximadamente 10 s después. El servicio siguió operando con las otras tres instancias.
- La reactivación se hizo de forma manual; no se midió una recuperación automática menor a 30 s desde el fallo.

### Soak de 30 minutos

**Resultado: NO CONFORME.** Se ejecutó a **200 VUs** durante 30 minutos con 4 instancias, sobre base recreada.

- 230 237 iteraciones, 253 682 HTTP requests, 125,57 iteraciones/s y 138,35 req/s.
- p95 HTTP: 4,45 s; media: 1,43 s.
- 67 peticiones HTTP fallidas de 253 682 (0,0264 %) y 66 checks de acción fallidos de 253 226. Desglose: 18 `purchase_create`, 12 `quote_status`, 8 `purchase_lifecycle_create`, 8 `purchase_pay`, 8 `purchase_receive`, 7 `purchase_order_create` y 5 `quote_create`. No hubo errores de `supplier_statement`.
- Una de las cuatro instancias (`3201`) terminó aproximadamente a los 10 minutos 47 segundos; las otras tres continuaron. El proceso no dejó stack trace en su log ni evento en el Event Log de Windows.
- Crecimiento de datos: 34 640 compras, 11 426 cotizaciones, 57 614 asientos, 11 555 órdenes y 182 MB de base.
- Recursos: RSS de 1,1–1,29 GB por instancia, CPU de PostgreSQL máxima de 227,43 %, 66 conexiones y 252,6 MB de memoria de base. El muestreo nominal de 2 s se estiró por la propia carga de `docker stats`/`docker exec`.

El soak no demuestra estabilidad sostenida: p95 de 4,45 s, 67 fallos HTTP y una instancia terminada. El límite de 0 5xx no se cumple.

### Integridad bajo concurrencia

La prueba `test/load/compras-ventas/integrity-concurrency.mjs` pasó completa con la versión final y 4 instancias:

| Escenario concurrente | Resultado |
|---|---|
| 30 cotizaciones simultáneas | 30 × 201, 30 números únicos |
| 15 cierres de caja del mismo día | 1 × 201, 14 × 409, 1 cierre en BD |
| 15 compras con el mismo comprobante | 1 × 201, 14 × 409, 1 compra en BD |
| 20 órdenes de compra simultáneas | 20 × 201, 20 números únicos |
| 10 recepciones de la misma compra | 1 × 200, 9 × 400, 1 unidad recibida, 1 movimiento de inventario |
| 10 pagos de la misma compra | 1 × 200, 9 × 400, pagado S/ 118, 1 movimiento de tesorería, 1 asiento de pago |
| 20 compras simultáneas de distintos comprobantes | 20 × 201, 20 números únicos |
| Datos globales al cierre | 8 637 compras/números, 2 228 cotizaciones/números, 13 802 asientos/números |

El JSON completo está en `resultados/concurrency-integrity.json`.

## 4. Diagnóstico previo y correcciones

Los dos soaks de diagnóstico a 100 VUs con 4 instancias (evidencia histórica en `resultados/soak-100vu-30m.json` y `resultados/soak2-100vu-30m.json`) expusieron defectos antes de la ronda final:

- Un soak de 100 VUs dejó 207 963 iteraciones, p95 de 2,61 s y 520 fallos. Dos instancias terminaron a los 8 y 9 minutos; 451 de los fallos fueron creación de órdenes por la secuencia textual > 9999.
- El segundo soak de 100 VUs dejó 251 424 iteraciones, p95 de 2,14 s y 1 794 fallos. Dos instancias terminaron cerca del minuto 29; 1 689 fallos fueron `supplier_statement` por un `IN` con 37 755 números de compra.

Los diagnósticos de concurrencia previos también mostraron:

- 30 cotizaciones simultáneas: 16 × 201 y 14 × 500 por colisión de `quote_number`.
- 15 cierres de caja del mismo día: 1 × 201 y 14 × 500 en vez de 409.
- 15 compras con el mismo comprobante: 1 × 201, 5 × 409 y 9 × 500.
- 20 órdenes de compra simultáneas: 1 × 201 y 19 × 500.
- 10 recepciones de la misma compra: 6 × 200, 4 × 500 y 6 unidades recibidas.
- 10 pagos de la misma compra: 5 × 200, 5 × 400 y 10 movimientos de tesorería por S/ 1 180.

**Cambios aplicados:**

| Área | Cambio |
|---|---|
| Cotizaciones | Sufijo único en `quote_number` (timestamp + UUID corto). |
| Compra nacional | Lock asesor por comprobante y sufijo único en `purchase_number`/`CXP-`. |
| Órdenes de compra | Lock por empresa/año y máximo numérico con SQL; se corrige además el salto de 9999 a 10000. |
| Cierres de caja | `P2002` de unicidad traducido a 409. |
| Recepciones | Lock por compra, relectura del saldo y validación dentro de la transacción. |
| Pagos | Lock por compra, recálculo del saldo y del estado dentro de la transacción. |
| Asientos contables | Contador atómico `accounting_entry_counters` por empresa/período (migración `20261215000000_accounting_entry_counters`). |
| Timeout transaccional | Transacciones de compras con `maxWait=10 s` y `timeout=30 s`. |
| Estado de cuenta | Se elimina el `IN` masivo; se traen los pagos de compras de la empresa y se filtran por el conjunto del proveedor. |

Los fixes de órdenes y estado de cuenta se validaron: el soak final ya no presentó errores de `supplier_statement`, y la orden `OC-2026-10001` se creó correctamente. La migración deja el esquema en **98 migraciones**; actualizar las cifras de informes que aún digan 91 o 97.

## 5. Validación funcional y reproducción

**Validación funcional de la versión final:** suite unitaria `npm test -- --runInBand test/unit`: **422 suites, 4 302 pruebas, todas PASS**; `npm run lint`: **0 errores** (22 advertencias preexistentes); `npm run check:secrets`: sin coincidencias en los patrones revisados.

Desde la raíz del backend, con PostgreSQL local, migraciones aplicadas y seed:

```powershell
$env:DATABASE_URL="postgresql://postgres:test@localhost:5435/escalabilidad_cv"
$env:DIRECT_URL=$env:DATABASE_URL
$env:PGSSLMODE="disable"; $env:PGSSL="false"
$env:NODE_ENV="development"
$env:SUNAT_SIRE_INTEGRATION_ENABLED="false"
$env:PORT="3201"; node test/load/compras-ventas/start-instance.mjs
$env:PORT="3202"; node test/load/compras-ventas/start-instance.mjs
$env:PORT="3203"; node test/load/compras-ventas/start-instance.mjs
$env:PORT="3204"; node test/load/compras-ventas/start-instance.mjs
```

Balanceador:

```powershell
$env:INSTANCES="3201,3202,3203,3204"
$env:PORT="3300"
node test/load/compras-ventas/lb.mjs
```

Carga de 300 VUs (rampa de 2 minutos por nivel):

```powershell
$env:BASE_URL="http://localhost:3300"
$env:MODE="ramp"
$env:STAGES="10:20s,50:20s,100:20s,200:20s,300:40s"
$env:VUS="100"
$env:POOL="20"
k6 run --summary-export=ramp-4x300.json test/load/compras-ventas/k6-compras-ventas.js
```

Para comparar 2 y 4 instancias se detienen las instancias adicionales; el balanceador las retira por health check. Para 500 VUs: `STAGES="300:20s,500:45s"`. Para el soak: `MODE=ramp`, `STAGES="200:30s,200:30m"`, `VUS=200`. Para el fallo de réplica: `MODE=constant`, `RATE=100`, `DURATION=3m`, `VUS=200`, deteniendo y reiniciando una instancia.

Integridad concurrente:

```powershell
node test/load/compras-ventas/integrity-concurrency.mjs
```

Muestreo de recursos (Windows):

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File test/load/compras-ventas/sample-resources.ps1 -Out resources.csv -Seconds 1870
```

## 6. Limitaciones

- Todo se midió en un entorno local Windows + Docker; no es el despliegue Render/Supabase. No se envió carga a producción.
- La instancia que termina durante el soak no dejó traza; en el soak final cayó una instancia y en los dos diagnósticos cayeron dos. Es un hallazgo abierto de estabilidad.
- El soak de 200 VUs no cumple p95 ni 0 errores; el de 300 VUs tampoco cumple p95 (1,52 s).
- La corrida de 4 instancias a 300 VUs tuvo 1 fallo de 42 303 peticiones.
- El estado de cuenta de proveedor ya no falla por el `IN`, pero con 37 755 compras devuelve 10,2 MB; falta paginación o un límite acordado con frontend.
- La prueba de elasticidad 2 → 4 con 300 VUs fue exploratoria y no concluyente; su resumen está en `resultados/elasticity-2a4-300vu-exploratoria.json`.
- No se incluyó emisión fiscal/POS porque SUNAT debe permanecer apagada en este entorno; tampoco se repitió un escenario multi-tenant.
- La numeración de notas de crédito de proveedor conserva el mismo patrón de máximo textual; queda como riesgo residual.
