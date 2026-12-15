# Correcciones de escalabilidad — Compras y Ventas (pausa 15/12/2026, 15:30)

Bitácora de la ronda de correcciones iniciada sobre la rama `fix/escalabilidad-hallazgos` (desde `dev`). Se pausa por indicación del responsable; no se declara cerrada.

## Resumen de lo corregido

| Hallazgo | Corrección | Evidencia/estado |
|---|---|---|
| Estado de cuenta devolvía 10,2 MB con 37 755 compras | Paginación `limit`/`offset` (default 100, máximo 500) + totales por `aggregate`; el frontend carga páginas y muestra “Cargar más”. | Respuesta reducida a 28 274 bytes en 41 ms (antes 10 214 258 bytes en 329 ms). |
| `supplier_statement` devolvía 500 por `IN` gigante | Se eliminó el `IN` de todos los números de compra; ahora solo se consultan los pagos de la página y se cruzan con el conjunto. | 200 validado con 37 755 compras y con la página. |
| Numeración de notas de crédito con máximo textual | Máximo numérico bajo `pg_advisory_xact_lock` dentro de la transacción; se recalcula el saldo dentro de la misma transacción. | Test unitario > 9999 y escenario real de 10 notas concurrentes: 1 × 201, 9 × 400, 1 nota, S/ 60. |
| 5xx sin diagnóstico | `HttpExceptionFilter` registra nombre y código seguro (`PrismaClientKnownRequestError`, `P2028`, etc.) sin mensaje ni stack. | Test unitario; permitió ver 4 P2028 en el soak. |
| Caída de instancias sin traza | Supervisor local que registra PID, inicio y código de salida; se capturó `0xC0000409` (3221226505) en Node 24.15.0. | En Node 24.24.0 el soak de 30 min mantuvo las 4 instancias vivas. |
| Crash nativo de Node 24.15 en Windows | `.nvmrc` y `engines` a Node 24.24.0. | Soak de 30 min con Node 24.24.0: 4/4 instancias vivas; sin `0xC0000409`. |
| P2028 por transacción de 30 s | Timeout transaccional a 60 s. | 4 P2028 en el soak Node 24.24 con timeout de 30 s; la corrida posterior de 25 min con timeout de 60 s no registró 5xx en logs, pero el balanceador cayó y el soak final quedó incompleto. |
| Error de pago / lifecycle en 4 instancias | Camino de datos k6 corregido: `uniqueDoc` con separadores para evitar colisiones (`VU=1,ITER=11` vs `VU=11,ITER=1`). | Corrida final de 4 instancias con Node 24.24: 0 errores. |
| Consultas de compras/tesorería | Índices `idx_np_supplier_statement` y `idx_tm_purchase_reference` (migración 99). | Migración aplicada; pendiente validar plan con `EXPLAIN` y comparar impacto. |

## Métricas antes/después

### 4 instancias, 300 VUs (rampa 2 min)

| Corrida | req/s | Iteraciones/s | p95 | Media | Fallos |
|---|---:|---:|---:|---:|---:|
| Antes (dev, Node 24.15) | 343,66 | 312,31 | 1,52 s | 364 ms | 1 |
| Correcciones, Node 24.15 | 321,40 | 291,72 | 1,46 s | 389 ms | 0 |
| **Final, Node 24.24** | **365,40** | **331,87** | **1,54 s** | **342 ms** | **0** |

La media cumple 500 ms; el p95 **sigue incumpliendo** 1 s. El escalado contra la línea base previa de 1 instancia (169,56 req/s) queda en 2,15×, por debajo de la meta de 2,2×.

### 500 VUs, 4 instancias

| Corrida | req/s | p95 | Fallos |
|---|---:|---:|---:|
| Antes | 249,16 | 3,40 s | 0 |
| Correcciones, Node 24.15 | 272,46 | 3,54 s | 0 |
| **Final, Node 24.24** | **306,94** | **3,70 s** | **0** |

El throughput mejoró; el p95 sigue fuera del SLA de 1 s.

### Soak de 30 min, 200 VUs, 4 instancias

| Corrida | req/s | p95 | Fallos de acción | Peticiones HTTP fallidas | Instancias al final |
|---|---:|---:|---:|---:|---:|
| Antes (Node 24.15, timeout 30 s) | 150,99 | 3,91 s | 119 | 120 | 2/4 |
| Correcciones, Node 24.24, timeout 30 s | 175,04 | 3,57 s | 104 | 105 | 4/4 |
| Correcciones, Node 24.24, timeout 60 s | — | — | — | — | Incompleto: el LB cayó a los ~25 min; 4/4 instancias vivas y sin 5xx en logs hasta la caída |

En el soak válido con Node 24.24 se registraron 4 P2028 (transacción de 30 s); los otros 100 fallos de acción no generaron log 5xx. El soak de timeout 60 no se completó porque el balanceador local terminó con código 1; hay que repetirlo cuando se reanude.

### Paginación del estado de cuenta

- Antes: 10 214 258 bytes, 329 ms, 37 755 compras.
- Después: **28 274 bytes, 41 ms**, misma consulta con `limit=100`. Los totales históricos siguen calculándose sobre todas las compras.

## Validación funcional

- Backend: **422 suites / 4 305 pruebas PASS** con Node 24.24.0 (TEMP del workspace; el fallo inicial de 4 suites de archivos temporales era del entorno).
- Frontend: `npm run build` OK; **236 archivos / 1 751 pruebas PASS**.
- Lint backend: **0 errores**, 22 advertencias preexistentes.
- Integridad concurrente final: **PASS**, incluida `credit_note_concurrency` (1 nota de 10 solicitudes, 1 movimiento de tesorería y 1 asiento de pago en los escenarios respectivos).
- Migraciones: **99**.

## Pendiente al pausar

1. Repetir el soak completo con Node 24.24 + timeout 60 y un balanceador fresco; el último intento quedó inválido por la caída del LB.
2. p95 de 300 y 500 VUs sigue fuera de SLA; el cuello es la base local de dos núcleos, no el número de instancias.
3. Escalado de 4 instancias 2,15× vs meta 2,2×.
4. Confirmar con `EXPLAIN` el efecto de los dos índices nuevos y decidir si se conservan.
5. Clasificar los ~100 fallos 4xx de acción del soak; no son 5xx, pero el k6 no los desglosa por estado.
6. Integrar la sección corregida en el informe técnico y el Capstone; actualizar el recuento a 99 migraciones y a Node 24.24.0.
7. Publicar las ramas `fix/escalabilidad-hallazgos` de backend y frontend y abrir PR contra `dev`.

No se tocó producción ni se envió carga a Supabase/Render/SUNAT.
