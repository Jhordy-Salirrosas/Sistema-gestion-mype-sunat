# Escalabilidad — Compras y Ventas (SYNC-SUNAT)

Evidencia reproducible de las pruebas de **escalabilidad** del módulo de Compras y Ventas. Ejecución local del 15/12/2026, sin tráfico ni datos de producción.

## 1. Qué se probó

**Atributo de calidad:** escalabilidad horizontal del backend, con rendimiento y consistencia transaccional como métricas de soporte.

**Flujo ejercitado:**

- Compras: crear compra, listar compras, detalle, cuentas por pagar, estado de cuenta de proveedor, crear orden de compra, recibir compra y pagar compra.
- Ventas: crear cotización, listar cotizaciones, cambiar estado y consultar resumen/lista de cierres de caja.
- Cierre de caja: conflicto concurrente del mismo día.
- Comprobantes de pago y asientos contables generados por compras/pagos.

**Escenarios:**

1. Rampa a 300 VUs con 1, 2 y 4 instancias del backend comparten la misma PostgreSQL.
2. Extensión de estrés a 500 VUs con 4 instancias.
3. Fallo de una de las 4 instancias durante carga sostenida.
4. Soak de 30 minutos a 100 VUs con 4 instancias.
5. Integridad bajo concurrencia: numeración, duplicados, recepciones, pagos y cierres.
6. Prueba exploratoria de elasticidad 2 → 4 instancias (no concluyente; ver limitaciones).

**Carga mixta:** aproximadamente 70 % lectura / 30 % escritura; el detalle de pesos está en `test/load/compras-ventas/k6-compras-ventas.js`.

## 2. Arquitectura de prueba

- PostgreSQL 16 local en Docker (`dsh-ci-pg`), base `escalabilidad_cv`, 98 migraciones y seed demo (26 SKUs, 1 almacén, 5 roles).
- Cuatro procesos NestJS independientes en los puertos `3201`–`3204`, todos contra la misma base.
- Balanceador local round-robin con health check a `/health` (`test/load/compras-ventas/lb.mjs`), puerto `3300`.
- k6 para la carga; se usan `ramping-vus` para capacidad y el resumen por acción para identificar el cuello de botella.
- Muestreo de CPU/RSS de los procesos Node y de conexiones/CPU de PostgreSQL (`sample-resources.ps1`).
- Autenticación con el usuario demo `admin@mype.pe`; el script renueva sesión si supera 10 minutos.
- SUNAT/SIRE desactivados; no se emitió ningún comprobante real.

> El `.env` del backend puede apuntar a Supabase. Para estas pruebas se debe sobrescribir `DATABASE_URL` y `DIRECT_URL` con la base local y mantener `SUNAT_SIRE_INTEGRATION_ENABLED=false`. No ejecutar este arnés con las credenciales de producción.

## 3. Resultados principales

Rampa de 2 minutos: 10 → 50 → 100 → 200 → 300 VUs. La misma oferta de concurrencia se ejecutó con 1, 2 y 4 instancias.

| Instancias | VUs máx. | Iteraciones | Iteraciones/s | HTTP req/s | p95 HTTP | Media HTTP | Errores de checks |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 300 | 18 882 | 153,58 | 169,02 | 2,34 s | 744 ms | 0 / 20 740 |
| 2 | 300 | 28 258 | 230,01 | 253,24 | 2,25 s | 496 ms | 0 / 31 070 |
| 4 | 300 | 38 314 | 311,99 | 343,66 | 1,52 s | 364 ms | 0 / 42 162 |
| 4 (estrés) | 500 | 15 637 | 226,21 | 246,45 | 3,48 s | 1 278 ms | 0 / 16 995 |

**Lectura:**

- El throughput crece **1,50×** con 2 instancias y **2,03×** con 4 instancias frente a 1 (eficiencia de 75,0 % y 50,8 % respectivamente), sin errores HTTP en los escenarios de 1, 2 y 4 instancias.
- A 300 VUs, la **media** de 364 ms cumple el umbral de 500 ms, pero el **p95 de 1,52 s no cumple** el umbral de 1 s del Objetivo 1.
- A 500 VUs el sistema sigue sin errores, pero el throughput **cae** de 343,66 a 246,45 req/s y el p95 sube a 3,48 s. Es la evidencia de saturación de la base compartida; no es un escenario conforme al SLA.
- El límite observado no está en el número de instancias NestJS: la base PostgreSQL compartida concentra la contención de escrituras y las operaciones de compras/pagos.

**Nota de versiones:** las corridas de 1, 2, 4 instancias, 500 VUs y fallo de réplica preceden a las correcciones del soak (secuencia de órdenes > 9999 y estado de cuenta con decenas de miles de compras). En esas corridas no se cruzó el umbral de 10 000 órdenes y el estado de cuenta operaba con volúmenes menores. La versión final incorpora ambas correcciones; la integridad concurrente se repitió con la versión final.

### Fallo de una instancia

Con 4 instancias, carga constante de 100 iteraciones/s y 200 VUs, se detuvo la instancia `3204` a los 30 s. El balanceador la retiró y el tráfico continuó por las otras tres.

- 12 001 iteraciones, 13 242 HTTP requests, 109,21 req/s.
- p95 HTTP: 30,7 ms; media: 14,1 ms.
- 13 200 de 13 201 checks aprobados (1 fallo transitorio durante la transición: 0,008 %).
- No se observó caída del servicio ni pérdida masiva; el único fallo corresponde a una operación en vuelo al retirar la réplica.

### Soak de 30 minutos

**Resultado: NO CONFORME en dos intentos.** Ambos se ejecutaron a 100 VUs durante 30 minutos, con 4 instancias al inicio, sin tráfico de producción.

**Intento 1 (diagnóstico).** 207 963 iteraciones, 228 960 HTTP requests, 113,42 iteraciones/s y 124,87 req/s; p95 de 2,61 s, media de 793 ms, 520 fallos de 228 711 checks (0,227 %). Dos instancias (`3201` y `3204`) terminaron a los 8 y 9 minutos sin stack trace en sus logs ni evento en el Event Log de Windows. De los 520 fallos, 451 fueron creación de órdenes por el defecto de secuencia > 9999, que se corrigió y se validó con `OC-2026-10001`; los otros 69 no se atribuyeron individualmente.

**Intento 2 (build con la corrección de órdenes, antes de la corrección del estado de cuenta).** 251 424 iteraciones, 276 770 HTTP requests, 137,16 iteraciones/s y 150,99 req/s; p95 de 2,14 s, media de 656 ms, 1 794 fallos de 276 522 checks (0,649 %). El desglose fue: 1 689 `supplier_statement`, 38 `purchase_create`, 19 `purchase_order_create`, 12 `purchase_receive`, 11 `purchase_pay`, 10 `purchase_lifecycle_create`, 8 `quote_create` y 7 `quote_status`. Otras dos instancias (`3202` y `3203`) terminaron cerca del minuto 29, también sin traza. La secuencia de órdenes ya no produjo 451 fallos; quedaron 19 sin atribuir.

El estado de cuenta de proveedor falló al superar 37 755 compras porque consultaba los pagos con `IN (37 755 números)`, por encima del límite de parámetros del protocolo. Se cambió a traer los pagos de compras de la empresa y cruzarlos en memoria con los números del proveedor. Una petición real con 37 755 compras devuelve ahora **200**, 329 ms y 10 142 258 bytes (`resultados/supplier-statement-37755.json`). La respuesta sigue siendo enormemente grande y sin paginación; eso queda como riesgo de escalabilidad.

Crecimiento de datos y recursos en el intento 2: 37 755 compras, 12 538 cotizaciones, 62 820 asientos, 12 566 órdenes y 196 MB de base. RSS de 1,03–1,15 GB por instancia, CPU de PostgreSQL máxima de 209,65 %, 70 conexiones y 250 MB de memoria de base. El muestreo nominal de 2 s se estiró por la propia carga de `docker stats`/`docker exec`.

En los dos intentos se detuvieron dos de las cuatro instancias; el hallazgo queda abierto. El intento 2 es la medición final del soak con la corrección de órdenes; **no se volvió a correr un soak completo después de la corrección del estado de cuenta**. Por tanto, no se declara estabilidad de 4 instancias ni se aprueba el escenario de soak.

### Integridad bajo concurrencia

La prueba `test/load/compras-ventas/integrity-concurrency.mjs` se ejecutó contra el balanceador con la versión final y 4 instancias, sobre la base del soak (37 778 compras al cierre). Resultado: **PASS**.

| Escenario concurrente | Resultado |
|---|---|
| 30 cotizaciones simultáneas | 30 × 201, 30 números únicos |
| 15 cierres de caja del mismo día | 1 × 201, 14 × 409, 1 cierre en BD |
| 15 compras con el mismo comprobante | 1 × 201, 14 × 409, 1 compra en BD |
| 20 órdenes de compra simultáneas | 20 × 201, 20 números únicos |
| 10 recepciones de la misma compra | 1 × 200, 9 × 400, 1 unidad recibida, 1 movimiento de inventario |
| 10 pagos de la misma compra | 1 × 200, 9 × 400, pagado S/ 118, 1 movimiento de tesorería, 1 asiento de pago |
| 20 compras simultáneas de distintos comprobantes | 20 × 201, 20 números únicos |
| Datos globales | 37 778 compras/números, 12 568 cotizaciones/números, 62 845 asientos/números |

El JSON completo está en `resultados/concurrency-integrity.json`.

## 4. Correcciones realizadas para sostener la concurrencia

Los diagnósticos previos a las correcciones mostraron:

- 30 cotizaciones simultáneas: 16 respuestas 201 y 14 respuestas 500 por colisión de `quote_number`.
- 15 cierres de caja simultáneos para el mismo día: 1 × 201 y 14 × 500 en vez de 409.
- 15 compras simultáneas con el mismo comprobante: 1 × 201, 5 × 409 y 9 × 500.
- 20 órdenes de compra simultáneas: 1 × 201 y 19 × 500.
- 10 recepciones simultáneas de la misma compra: 6 × 200, 4 × 500 y 6 unidades recibidas (sobre-recepción).
- 10 pagos simultáneos de la misma compra: 5 × 200, 5 × 400, 10 movimientos de tesorería por S/ 1 180.

**Cambios:**

| Área | Cambio |
|---|---|
| Cotizaciones | Sufijo único en `quote_number` (timestamp + UUID corto). |
| Compra nacional | Lock `pg_advisory_xact_lock` por comprobante y sufijo único en `purchase_number`/`CXP-`. |
| Órdenes de compra | Lock por empresa/año al leer y crear el correlativo. |
| Cierres de caja | `P2002` de la unicidad se traduce a 409. |
| Recepciones | Lock por compra y relectura del saldo dentro de la transacción. |
| Pagos | Lock por compra, recálculo del saldo y del estado dentro de la transacción. |
| Asientos contables | Contador atómico `accounting_entry_counters` por empresa/período (migración `20261215000000_accounting_entry_counters`); la numeración ya no depende de `MAX + 1`. |
| Timeout transaccional | Transacciones de compras con `maxWait=10 s` y `timeout=30 s`; el default de 5 s producía 4 fallos de recepción a 300 VUs. |
| Órdenes de compra > 9999 | El máximo del correlativo se calcula numéricamente con SQL y bajo lock; el orden textual reutilizaba `OC-2026-10000` y bloqueó 451 creaciones en el soak. |
| Estado de cuenta de proveedor | Se elimina el `IN` con todos los números de compra; se traen los pagos de compras de la empresa y se filtran por el conjunto del proveedor. Evita el 500 con decenas de miles de compras; la paginación de la respuesta sigue pendiente. |

La migración deja el esquema en **98 migraciones**; actualizar las cifras de informes/test docs que aún digan 91 o 97.

**Validación funcional de la versión final:** suite unitaria completa ejecutada con `npm test -- --runInBand test/unit`: **422 suites, 4 302 pruebas, todas PASS**; `npm run lint`: **0 errores** (22 advertencias preexistentes); `npm run check:secrets`: sin coincidencias en los patrones revisados; petición real de estado de cuenta con 37 755 compras: **200** en 329 ms, 10,2 MB.

## 5. Reproducción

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
node test/load/compras-ventas/lb.mjs
```

Carga (ejemplo de 300 VUs con 4 instancias):

```powershell
$env:BASE_URL="http://localhost:3300"
$env:MODE="ramp"
$env:STAGES="10:20s,50:20s,100:20s,200:20s,300:40s"
$env:POOL="20"
k6 run --summary-export=ramp-4x300.json test/load/compras-ventas/k6-compras-ventas.js
```

Para comparar 1 y 2 instancias se detienen las instancias adicionales; el balanceador las retira por health check. Para el ensayo de 500 VUs se usa `STAGES="300:20s,500:45s"`. Para el soak: `MODE=ramp`, `STAGES="100:30s,100:30m"`.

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
- La prueba de elasticidad 2 → 4 con 300 VUs no fue concluyente: una de las dos instancias iniciales terminó durante la fase de prueba y no dejó traza en su log. No se usa para afirmar cumplimiento; requiere repetición con control de recursos. Su resumen queda en `resultados/elasticity-2a4-300vu-exploratoria.json` con la misma salvedad.
- El soak expuso la terminación de dos de las cuatro instancias en dos intentos; el hallazgo queda abierto y requiere investigación de memoria/proceso.
- El estado de cuenta de proveedor ahora responde, pero con 37 755 compras devuelve 10,2 MB; falta paginación o límite acordado con frontend.
- El soak final completo se hizo antes de la corrección del estado de cuenta; no se declaró estable la configuración final de 4 instancias.
- La prueba de escalabilidad no remplaza una prueba de rendimiento del frontend ni de SUNAT real.
- El p95 de 300 VUs no cumple el umbral de 1 s; la discusión debe presentar la brecha y no solo el throughput.
- No se incluyó la emisión fiscal/POS porque SUNAT debe permanecer apagada en este entorno; cotizaciones, cierre de caja, compras, recepción y pagos sí se ejercitaron.
- No se ejecutó un escenario multi-tenant en este bloque; la prueba de integridad se concentra en una empresa y en las restricciones de unicidad por compañía.
- La numeración de notas de crédito de proveedor conserva el mismo patrón de máximo textual; no se halló en la carga porque no se ejercitó. Queda como riesgo residual a corregir con el mismo criterio numérico y lock.
