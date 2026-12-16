# Escalabilidad Compras y Ventas — correcciones y métricas finales (15–16/12/2026)

Ronda de correcciones sobre `fix/escalabilidad-hallazgos` (backend y frontend), partiendo de `dev`. El objetivo técnico era corregir los hallazgos de los puntos 4 y 5 y volver a medir. **El p95 ≤ 1 s y el factor de escalado de 2,2× no se alcanzaron y no se forzó más la optimización**; se documentan como límite del entorno local. El backend no registró 5xx en la corrida final; los 5 fallos de cliente del soak final fueron respuestas 5xx del balanceador de prueba (ver abajo).

## Correcciones aplicadas

| Hallazgo | Corrección | Evidencia |
|---|---|---|
| Estado de cuenta del proveedor devolvía 10,2 MB | `limit`/`offset` (default 100, máximo 500), totales con `aggregate`; el frontend pagina con “Cargar más”. El `IN` de pagos usa solo los números de la página. | **28 274 bytes / 41 ms** con 37 755 compras (antes 10 214 258 bytes / 329 ms). |
| Secuencia de notas de crédito con máximo textual | Lock asesor y lectura del máximo numérico dentro de la transacción; recálculo del saldo y validación dentro de la misma transacción. | Test > 9999 y `credit_note_concurrency`: 1 × 201 y 9 × 400, una nota, S/ 60. |
| Fallo de pago / 4x con 1 error | Se instrumentaron 5xx; se encontró P2028 por timeout transaccional y se subieron los timeouts; se corrigió el generador de documentos del k6 (`uniqueDoc` con separadores). | 4x final: **0 errores**; no se pudo confirmar la causa exacta del fallo histórico de `purchase_pay` porque no tenía traza. |
| Caída de instancias en el soak | Supervisor que registra PID y código de salida. El crash era **0xC0000409** (3221226505) en Node 24.15.0; con Node 24.24.0 las 4 instancias permanecieron vivas. | 4/4 instancias tras 30 min de soak final; `.nvmrc` y `engines` a 24.24.0. |
| 5xx sin diagnóstico | `HttpExceptionFilter` registra nombre y código seguro del error, sin mensaje ni stack. | 4 P2028 vistos en el soak previo; en el final: **0 logs 5xx del backend**. |
| 104 errores de acción en el soak | Se identificaron como respuestas 5xx del LB de prueba por `ECONNRESET`; el backend no tenía logs de error. Se subió `keepAliveTimeout` a 65 s (`headersTimeout` 66 s) y se añadieron contadores de estado al k6. | 104 → **5** fallos de cliente; los 5 son 5xx, 0 4xx; backend 0 5xx. Una prueba corta de 2 min dio 413,27 req/s, p95 0,879 s y 0 errores. |
| Consultas e índices | `idx_np_supplier_statement` quedó en `(company_id, supplier_doc_number, issue_date)`; se quitó `status` porque con `status <> 'ANULADA'` el planner no usaba el índice para el `ORDER BY`. `idx_tm_purchase_reference` se conserva. | Ver `EXPLAIN` abajo: página 0,063 ms por el índice; agregado 12 ms (Seq Scan); tesorería 0,514 ms por índice. |
| Migraciones | Esquema final con **99 migraciones**. | `prisma migrate deploy` OK en las bases recreadas. |

## Rendimiento final (Node 24.24.0, timeouts 60 s, keep-alive 65 s, índice de proveedor final)

Rampa de 2 min: 10 → 50 → 100 → 200 → 300 VUs; extensión a 500 VUs. La corrida de 1/2/4 instancias se hizo sobre base limpia creada con migraciones + seed.

| Instancias | VUs máx. | HTTP req/s | Iteraciones/s | p95 HTTP | Media HTTP | Fallos de checks |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 300 | 197,56 | 179,61 | 1,976 s | 635 ms | 0 |
| 2 | 300 | 263,25 | 239,47 | 1,470 s | 476 ms | 0 |
| 4 | 300 | 391,36 | 355,43 | 1,365 s | 320 ms | 0 |
| 4 (extensión) | 500 | 297,18 | 271,08 | 3,344 s | 1 065 ms | 0 |

Comparación con la línea base de `dev` (misma máquina, versión anterior):

| Configuración | Antes req/s | Final req/s | Antes p95 | Final p95 | Antes fallos | Final fallos |
|---|---:|---:|---:|---:|---:|---:|
| 1 instancia / 300 VUs | 169,56 | 197,56 | 2,267 s | 1,976 s | 0 | 0 |
| 2 instancias / 300 VUs | 252,27 | 263,25 | 2,185 s | 1,470 s | 0 | 0 |
| 4 instancias / 300 VUs | 343,66 | 391,36 | 1,520 s | 1,365 s | 1 | 0 |
| 4 instancias / 500 VUs | 249,16 | 297,18 | 3,401 s | 3,344 s | 0 | 0 |

- El throughput mejora **+13,9 %** a 4 instancias/300 VUs, **+19,3 %** a 500 VUs y **+26,0 %** en el soak de 200 VUs.
- **Escalado:** 2 instancias = 1,33× y 4 instancias = **1,98×** frente a 1 instancia. La meta de 2,2× no se cumple; la mejora de la instancia única redujo el factor relativo.
- **p95:** 1,976 s (1 instancia), 1,470 s (2), 1,365 s (4), 3,344 s (500). La meta de 1 s no se cumple; la media de 4x (320 ms) sí cumple 500 ms. **No se siguió optimizando**: la base PostgreSQL de dos núcleos es el cuello y el esfuerzo adicional no estaba justificado para esta entrega.
- Los 0 errores de 4x/500/1x/2x se midieron con los contadores `action_status_*` del k6 además de `http_req_failed`.

## Soak de 30 min, 200 VUs, 4 instancias

| Etapa | req/s | p95 | Media | Fallos de acción | 5xx del backend | Instancias al final |
|---|---:|---:|---:|---:|---:|---:|
| Antes (`dev`, Node 24.15) | 138,35 | 4,453 s | — | 66 checks | — | 1 caída |
| Node 24.24, timeout 30 s | 175,04 | 3,574 s | 1,13 s | 104 | 4 P2028 | 4/4 |
| Node 24.24, timeout 60 s, keep-alive 65 s | **174,32** | **3,545 s** | **1,136 s** | **5** | **0 logs** | **4/4** |
| Short keep-alive (2 min, 200 VUs) | 413,27 | 0,879 s | 238 ms | 0 | 0 | 4/4 |

- El soak final registró 319 574 respuestas, 290 078 iteraciones y **5 fallos de cliente, todos 5xx**. El backend no escribió ningún log 5xx para las pids activas; el LB registró `ECONNRESET`. Se atribuyen a respuestas 5xx del balanceador de prueba, no a errores de aplicación.
- El `keepAliveTimeout` de 65 s redujo los 5xx de cliente de **104 a 5**; el backend ya tenía 0 logs 5xx con timeout de 60 s. Los 5 restantes corresponden al LB de prueba, que reutiliza conexiones y a veces recibe `ECONNRESET` con muchas conexiones simultáneas; no se fuerza una nueva corrida para eliminarlos.
- El soak final se ejecutó antes de retirar `status` del índice de proveedor. Después se reejecutaron 1x/2x/4x/500 con el índice final; el cambio afecta solo la lectura paginada del estado de cuenta (0,063 ms) y no la lógica de negocio.
- La instancia no se cayó en ninguna de las corridas finales; Node 24.24.0 mantuvo 4/4 en el soak.

## EXPLAIN de los índices finales (43 721 compras, un proveedor)

- Página de estado de cuenta, 100 filas: `Index Scan Backward using idx_np_supplier_statement`; 0,063 ms, 18 buffers. Con el índice anterior de 4 columnas el planner usaba `national_purchases_company_id_issue_date_idx` y tardaba 0,119 ms.
- Agregado de totales: `Seq Scan` de 43 721 filas, 12,1 ms; el índice de proveedor no cubre las columnas agregadas y el planner prefiere el scan.
- Pagos: `Index Scan using idx_tm_purchase_reference` con condición `(company_id, source_module, direction, source_reference_id)`; 0,514 ms en el join.
- Conclusión: el índice de proveedor sirve para la página, no para el agregado; el índice de tesorería sí es usado. Se conservan ambos; el de proveedor quedó sin `status` para respetar el orden por `issue_date`.

## Validación funcional y estática

- Backend: **422 suites / 4 305 pruebas PASS** (Node 24.24.0, `TEMP` del workspace); `npm run build` OK.
- Frontend: **236 archivos / 1 751 pruebas PASS**; `npm run build` OK.
- Lint backend: **0 errores**, 22 advertencias preexistentes.
- Integridad concurrente final: **PASS**, incluida `credit_note_concurrency` (1 nota de 10 solicitudes, un solo movimiento de tesorería y un solo asiento de pago en los escenarios correspondientes).
- Migraciones: **99**.
- El fallo original de `purchase_pay` de la línea base no se reprodujo y no había log de causa; se corrigieron los timeouts y el generador de documentos. La corrida final de 4x, 500 y 1x/2x terminó con 0 errores.

## Pendiente y límites (no se fuerza)

1. p95 ≤ 1 s: no alcanzado (mejor valor de 4 instancias: 1,365 s; 500 VUs: 3,344 s).
2. Escalado de 4 instancias 1,98× vs meta 2,2×.
3. Los 5 errores 5xx del soak final son del LB de prueba; el backend no registró 5xx. Para eliminarlos habría que ajustar el LB (por ejemplo, no reutilizar keep-alive en peticiones no idempotentes) o repetir con más margen de timeout; no se hizo por tiempo y porque no son errores de la aplicación.
4. Repetir el soak de 30 min con el índice final de 3 columnas si se quiere evidencia estrictamente posterior al último cambio de índice.
5. Integrar la ronda final en el informe/Capstone (la sección `Escalabilidad Compras y Ventas - Seccion para informe.md` conserva la línea base de `dev`) y abrir los PR contra `dev`.
6. No se tocó producción ni Supabase/Render/SUNAT.

Ramas: backend `fix/escalabilidad-hallazgos` y frontend `fix/escalabilidad-hallazgos`.
