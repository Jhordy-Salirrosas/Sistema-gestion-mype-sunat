# Evidencia de Cierre — Sección 5 del Informe Técnico (SYNC-SUNAT)

## 1. Contexto y Entorno de Ejecución Local

Todas las pruebas se ejecutaron en entorno **100 % local y aislado**, sin conexión a producción (Render, Supabase, Cloudflare Pages), sin emisión de documentos fiscales reales, sin uso de clave SOL y sin extracción de secretos desde servicios externos ni archivos `.env`.

| Parámetro | Valor verificado |
|---|---|
| **Fecha de ejecución (UTC)** | `2026-12-14` (`09:34:08Z` a `09:54:39Z`) |
| **Commit base / Rama** | `521a078` / `test/evidencia-seccion5-faltantes` |
| **Sistema operativo / Hardware** | Linux Ubuntu 24.04 (`x86_64`), kernel `6.8.0-1044-gcp` |
| **Runtime Backend** | Node.js `v22.23.5`, NestJS compilado (`dist/main.js`) |
| **Base de datos local** | PostgreSQL `16.13` (`postgres:16-alpine` en Docker local, puerto `5438`, 97/97 migraciones Prisma + seed demo) |
| **Validador SFS local** | Python 3 + `lxml` (`scripts/m1/diagnose_sfs.py` -> `{"disponible": true}`) |
| **Frontend local (usabilidad)** | `Fronted-sistema-mype-sunat` en Vite (`http://127.0.0.1:5173`) apuntando al backend local (`http://localhost:3201/api/v1`) |
| **Navegador headless** | Google Chrome `158.0.8127.36` vía Playwright |
| **Log de entorno** | [`logs/00_entorno_local.log`](./logs/00_entorno_local.log) |

---

## 2. Matriz de Trazabilidad (Afirmaciones del Informe vs. Evidencia Real)

| Afirmación / Meta del Informe (Sección 5 / §3.2.2) | Evidencia cruda | Comando reproducible | Fecha/Hora (UTC) | Entorno | Resultado obtenido | Veredicto |
|---|---|---|---|---|---|---|
| **Objetivo 2 — Latencia (`p95 ≤ 1000 ms`, ampliar muestra `n ≥ 30` frente a `n = 8`, media `770.92 ms`, `p95 = 1309.17 ms`)** | [`logs/01_objetivo2.log`](./logs/01_objetivo2.log), [`datos/01_objetivo2_resultados.json`](./datos/01_objetivo2_resultados.json) | `BASE_URL=http://localhost:3201 DATABASE_URL=... node test/evidencia/seccion5-pruebas-faltantes/scripts/01_objetivo2_latencia_perdida_mttd.mjs` | `2026-12-14T09:46:17Z` | Backend local `:3201` + PG 16 Docker | `POST /api/v1/invoices` (`n=50`): media `71.33 ms`, `p50=59.47 ms`, `p90=82.27 ms`, **`p95=135.79 ms`**, mín `42.67 ms`, máx `258.42 ms`. `POST /api/v1/sire/consulta-manual` (`n=50`): media `13.35 ms`, `p95=22.69 ms`. | **Cumple** *(en entorno local; `POST /api/v1/sire/periodos` hacia SUNAT real quedó bloqueado por política local)* |
| **Objetivo 2 — Pérdida y duplicación (`pérdida ≤ 1 %`, antes sin medición)** | [`logs/01_objetivo2.log`](./logs/01_objetivo2.log), [`datos/01_objetivo2_resultados.json`](./datos/01_objetivo2_resultados.json), [`logs/02_escalabilidad_dos_instancias.log`](./logs/02_escalabilidad_dos_instancias.log) | Mismo comando anterior + consulta SQL a `pgboss.job`, `invoices` y `transaction_history` | `2026-12-14T09:46:21Z` – `09:47:58Z` | Backend local `:3201` + PG 16 + `pg-boss` | Denominador explícito: `enviados=50`, `aceptados_202=50`, `procesados_completed=50`, `perdidos=0` (**`0.00 %`**), `duplicados_pgboss=0`, `duplicados_ejecucion_intento_1=0`. | **Cumple** |
| **Objetivo 2 — MTTD `< 5 s` (antes declarado sin log)** | [`logs/01_objetivo2.log`](./logs/01_objetivo2.log), [`datos/01_objetivo2_resultados.json`](./datos/01_objetivo2_resultados.json) | Mismo comando (5 repeticiones reales con inyección HTTP 503 en `POST /sunat-mock/billService` + cooldown real 30 s) | `2026-12-14T09:47:58Z` – `09:50:01Z` | Backend local `:3201` + `CircuitBreaker` real | 5/5 repeticiones detectaron apertura `CLOSED -> OPEN`: `109.40 ms`, `86.35 ms`, `78.44 ms`, `79.11 ms`, `104.90 ms`; **MTTD promedio `91.64 ms` (`0.0916 s`)**. | **Cumple** |
| **Escalabilidad — 2 instancias contra la misma BD local sin duplicación en `pg-boss`** | [`logs/02_escalabilidad_dos_instancias.log`](./logs/02_escalabilidad_dos_instancias.log), [`datos/02_escalabilidad_dos_instancias.json`](./datos/02_escalabilidad_dos_instancias.json) | `INSTANCE_1=http://localhost:3201 INSTANCE_2=http://localhost:3202 TOTAL_JOBS=60 CONCURRENCY=10 DATABASE_URL=... node test/evidencia/seccion5-pruebas-faltantes/scripts/02_escalabilidad_dos_instancias.mjs` | `2026-12-14T09:50:29Z` – `09:51:31Z` | 2 instancias NestJS (`:3201`, `:3202`) + misma BD PG 16 | `60` trabajos encolados (30/30), `60` procesados (`completed`), **`0` duplicados** en `pgboss.job` y `transaction_history` (`intento=1`), `0` errores HTTP, reparto en logs `30/30` con `0` solapamientos. Ingesta: `12.14 ops/s` (`4.94 s`); drenado total: `0.98 ops/s` (`61.23 s`). | **Cumple** *(no-duplicación multi-instancia; no se afirma factor de escalado lineal)* |
| **Escalabilidad / Objetivo 2 — Meta `300 usuarios concurrentes` (informe: 200 usuarios, `3.9 req/s`, `p95 3.2 s`, `0 %` error)** | [`logs/04_rendimiento_concurrencia.log`](./logs/04_rendimiento_concurrencia.log), [`datos/04_rendimiento_concurrencia.json`](./datos/04_rendimiento_concurrencia.json), [`datos/04_rendimiento_concurrencia.csv`](./datos/04_rendimiento_concurrencia.csv) | `BASE_URL=http://localhost:3201 DURATION_S=10 LEVELS=5,10,25,50,100,200,300 node test/evidencia/seccion5-pruebas-faltantes/scripts/04_rendimiento_concurrencia_creciente.mjs` | `2026-12-14T09:52:01Z` – `09:53:29Z` | Backend local `:3201` + PG 16 Docker | A `c=200`: `991 reqs`, `0 %` error, `84.08 req/s`, media `2205.14 ms`, `p95=3559.44 ms`. A `c=300`: `1070 reqs`, `0 %` error, `84.13 req/s`, media `3223.13 ms`, **`p95=5203.81 ms`** (`> 1000 ms`). | **No cumple** *(sostiene `0 %` error a `c=300`, pero incumple el SLA de latencia `p95 ≤ 1000 ms` desde `c=100`)* |
| **Seguridad §3.2.2 — 3.3 Formato de errores RFC 7807 (`application/problem+json` pendiente)** | [`logs/03_seguridad_3_3_y_3_4.log`](./logs/03_seguridad_3_3_y_3_4.log), [`datos/03_seguridad_3_3_y_3_4.json`](./datos/03_seguridad_3_3_y_3_4.json) | `BASE_URL=http://localhost:3201 node test/evidencia/seccion5-pruebas-faltantes/scripts/03_seguridad_3_3_rfc7807_y_3_4_pkcs12.mjs` | `2026-12-14T09:51:48Z` | Backend local `:3201` | 4/4 sondas (`404`, `401`, `400`, `403`) contienen los 5 campos RFC 7807 (`type`, `title`, `status`, `detail`, `instance`), pero devuelven `Content-Type: application/json; charset=utf-8` en lugar de `application/problem+json`. | **No cumple** *(estado **PARCIAL** confirmado; falta cabecera `application/problem+json`)* |
| **Seguridad §3.2.2 — 3.4 Firma digital, soporte PKCS#12 (no verificada)** | [`logs/03_seguridad_3_3_y_3_4.log`](./logs/03_seguridad_3_3_y_3_4.log), [`datos/03_seguridad_3_3_y_3_4.json`](./datos/03_seguridad_3_3_y_3_4.json) | Mismo comando anterior (`CertificateService` y `SignatureService` compilados en `dist/`) | `2026-12-14T09:51:49Z` | Local con PKCS#12 autofirmado de prueba (sin cert real ni clave SOL) | Carga PKCS#12 RSA-2048 OK, rechazo de contraseña incorrecta OK, rechazo de RUC distinto OK, firma XMLDSig RSA-SHA256 sobre `fixtures/sunat-invoice/factura-ubl21.xml` y verificación criptográfica `checkSignature=true`. | **Cumple** *(soporte técnico PKCS#12 verificado en local con certificado de prueba; certificado real SUNAT fuera de alcance)* |
| **Rendimiento Objetivo 1 — Metas: media `≤ 500 ms`, `p95 ≤ 1000 ms`, throughput `≥ 5 op/s` (marcadores `PRUEBAS` y `DOCUMENTACIÓN` vacíos)** | [`logs/04_rendimiento_concurrencia.log`](./logs/04_rendimiento_concurrencia.log), [`datos/04_rendimiento_concurrencia.csv`](./datos/04_rendimiento_concurrencia.csv), [`datos/04_rendimiento_concurrencia.json`](./datos/04_rendimiento_concurrencia.json) | `BASE_URL=http://localhost:3201 DURATION_S=10 LEVELS=5,10,25,50,100,200,300 node test/evidencia/seccion5-pruebas-faltantes/scripts/04_rendimiento_concurrencia_creciente.mjs` | `2026-12-14T09:52:01Z` – `09:53:29Z` | Backend local `:3201` + PG 16 Docker | Cumple las 3 metas en `c=5` (`76.94 req/s`, media `64.82 ms`, `p95=110.20 ms`), `c=10` (`85.74 req/s`, media `116.20 ms`, `p95=179.78 ms`) y `c=25` (`87.94 req/s`, media `281.96 ms`, `p95=425.81 ms`). En `c=50` la media sube a `592.09 ms` (`> 500 ms`); desde `c=100` también supera `p95 > 1000 ms`. | **Cumple** *(hasta `c=25` en carga mixta local; **No cumple** en `c ≥ 50` por saturación de latencia)* |
| **Usabilidad §3.2.2 — Retroalimentación `202 Accepted`, interfaz Tailwind MYPE, vistas de monitoreo visual y accesibilidad básica** | [`logs/05_usabilidad_ui_local.log`](./logs/05_usabilidad_ui_local.log), [`datos/05_usabilidad_ui_local.json`](./datos/05_usabilidad_ui_local.json), [`capturas/usabilidad_01_login.png`](./capturas/usabilidad_01_login.png) a [`capturas/usabilidad_06_movil_resiliencia.png`](./capturas/usabilidad_06_movil_resiliencia.png) | `FRONTEND_URL=http://127.0.0.1:5173 CHROME_BIN=/usr/bin/google-chrome node test/evidencia/seccion5-pruebas-faltantes/scripts/05_usabilidad_ui_local.mjs` | `2026-12-14T09:54:26Z` – `09:54:39Z` | Frontend Vite local `:5173` + Backend `:3201` + Chrome headless | Flujos críticos locales completados (`Login -> Dashboard` `357.89 ms`, `Monitor Outbox y CDR` `1096.71 ms`, `Panel de Resiliencia` `2710.10 ms`, `Emisión` `1380.76 ms`), Tailwind activo, `html lang="es"`, `0` botones sin nombre accesible, `0` inputs sin etiqueta/ARIA, `0 px` overflow horizontal en móvil `390x844`, `0` errores HTTP 4xx/5xx. | **Cumple** *(verificación automatizada de UI y accesibilidad básica local)* |
| **Usabilidad — Meta `SUS ≥ 80` y `5/5 tareas` con usuarios reales** | [`datos/05_usabilidad_ui_local.json`](./datos/05_usabilidad_ui_local.json) (`limitaciones_declaradas`) | N/A (requiere estudio con usuarios humanos de MYPES) | `2026-12-14T09:54:39Z` | Entorno automatizado sin participantes humanos | No se simuló ni inventó puntaje SUS ni tasa de éxito humana. | **No demostrado** |

---

## 3. Detalle por Bloque de Pruebas

### 3.1. Objetivo 2 — Latencia (`n = 50`), Pérdida/Duplicación y MTTD (`5` repeticiones)

#### A. Latencia con muestra ampliada (`n = 50`)
| Endpoint local | `n` válidas | Media (ms) | p50 (ms) | p90 (ms) | p95 (ms) | Mín (ms) | Máx (ms) | Meta `p95 ≤ 1000 ms` |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `POST /api/v1/invoices` (`202 Accepted`, Transactional Outbox + `pg-boss`) | 50 | 71.33 | 59.47 | 82.27 | 135.79 | 42.67 | 258.42 | **Cumple** (local) |
| `POST /api/v1/sire/consulta-manual` (`200 OK`, modo `SIMULATED` local) | 50 | 13.35 | 11.00 | 17.56 | 22.69 | 8.43 | 50.39 | **Cumple** (local) |

> **Bloqueo documentado:** `POST /api/v1/sire/periodos` contra SUNAT real devolvió `HTTP 503` (`La consulta SIRE de solo lectura está desactivada`) porque `SUNAT_SIRE_INTEGRATION_ENABLED=false` impide contactar hosts reales de SUNAT o utilizar clave SOL en entorno local.

#### B. Pérdida y duplicación con denominador explícito
- **Denominador (`enviados`):** `50` comprobantes (serie local `F951`, correlativos `1..50`).
- **Aceptados HTTP `202`:** `50 / 50`.
- **Procesados (`pgboss.job.state = 'completed'`):** `50 / 50` (drenado completo en `96 s`).
- **Perdidos:** `0 / 50` -> **Tasa de pérdida `0.00 %`** (meta `≤ 1 %`: **Cumple**).
- **Duplicados:** `0` en `pgboss.job` y `0` ejecuciones duplicadas en `transaction_history` (la auditoría SQL en [`logs/02_escalabilidad_dos_instancias.log`](./logs/02_escalabilidad_dos_instancias.log) confirma exactamente `50` filas en `intento = 0` [`RETENCION_ORIGEN`] y `50` filas en `intento = 1` para `50` comprobantes únicos).

#### C. MTTD `< 5 s` (5 repeticiones reales con fallo controlado HTTP 503)
Cada repetición inyectó 5 fallos HTTP 503 consecutivos sobre `POST /sunat-mock/billService` (RUC de fallo `20111111112`), verificó la apertura `CLOSED -> OPEN` en `GET /api/v1/sire/dashboard/metrics` y esperó la ventana real de enfriamiento de `30.5 s` antes del siguiente ciclo:

| Repetición | Hora de inyección (UTC) | Hora de detección `OPEN` (UTC) | Fallos inyectados | MTTD (ms) | MTTD (s) | Meta `< 5 s` |
|---:|---|---|---|---:|---:|---|
| 1 | `2026-12-14T09:47:58.321Z` | `2026-12-14T09:47:58.431Z` | `503,503,503,503,503` | 109.40 | 0.1094 | Cumple |
| 2 | `2026-12-14T09:48:29.019Z` | `2026-12-14T09:48:29.105Z` | `503,503,503,503,503` | 86.35 | 0.0863 | Cumple |
| 3 | `2026-12-14T09:48:59.673Z` | `2026-12-14T09:48:59.751Z` | `503,503,503,503,503` | 78.44 | 0.0784 | Cumple |
| 4 | `2026-12-14T09:49:30.343Z` | `2026-12-14T09:49:30.422Z` | `503,503,503,503,503` | 79.11 | 0.0791 | Cumple |
| 5 | `2026-12-14T09:50:01.007Z` | `2026-12-14T09:50:01.112Z` | `503,503,503,503,503` | 104.90 | 0.1049 | Cumple |
| **Promedio** | — | — | **5/5 ciclos** | **91.64** | **0.0916** | **Cumple** |

---

### 3.2. Escalabilidad — Dos Instancias del Backend contra la Misma Base Local (`pg-boss`)

Se levantaron simultáneamente dos procesos independientes (`PORT=3201` y `PORT=3202`) conectados a la misma instancia PostgreSQL (`localhost:5438/sync_sunat_seccion5`) y compartiendo la cola `sunat-invoice-queue`:

| Métrica medida | Resultado |
|---|---|
| **Trabajos enviados (carga conocida, `c=10`)** | `60` (`30` a `:3201`, `30` a `:3202`) |
| **Trabajos encolados en `pgboss.job`** | `60` |
| **Trabajos procesados (`completed`)** | `60` |
| **Duplicados en `pgboss.job`** | **`0`** |
| **Duplicados en `transaction_history` (`intento = 1`)** | **`0`** (`60` filas / `60` comprobantes únicos) |
| **Solapamiento entre logs de instancia 1 y 2** | **`0`** (`30` en `:3201`, `30` en `:3202`) |
| **Errores HTTP / Fallos `pg-boss`** | `0` / `0` |
| **Tiempo de ingesta HTTP `202`** | `4,942.13 ms` (**`12.14 ops/s`**) |
| **Tiempo total end-to-end (ingesta + drenado)** | `61,226.78 ms` (**`0.98 ops/s`**) |

> **Nota sobre factor de escalado:** Se demuestra empíricamente que dos instancias comparten `pg-boss` sin duplicar trabajos (`0` duplicados). No se afirma un factor de escalado lineal ni el cumplimiento de 300 usuarios concurrentes bajo SLA, dado que la prueba de rampa en una instancia (sección 3.4) mostró saturación de latencia por encima de `c = 50`.

---

### 3.3. Seguridad (§3.2.2 — Casos 3.3 y 3.4)

*(Los casos 3.1 Aislamiento multi-tenant, 3.2 Hash scrypt y 3.5 Usuarios y roles RBAC ya figuran aprobados con evidencia en `test/evidencia/seguridad/`.)*

| Caso (§3.2.2) | Esperado (según informe) | Obtenido en ejecución local | Veredicto | Evidencia |
|---|---|---|---|---|
| **3.3 Formato de errores RFC 7807 (Problem Details)** | Estructura JSON con `type`, `title`, `status`, `detail`, `instance` **y** encabezado HTTP `Content-Type: application/problem+json`. | En `404`, `401`, `400` y `403`, los 5 campos JSON están presentes, pero las 4 respuestas devuelven `Content-Type: application/json; charset=utf-8` (porque `HttpExceptionFilter` usa `response.status(...).json(problem)`). | **PARCIAL** | [`logs/03_seguridad_3_3_y_3_4.log`](./logs/03_seguridad_3_3_y_3_4.log), [`datos/03_seguridad_3_3_y_3_4.json`](./datos/03_seguridad_3_3_y_3_4.json) |
| **3.4 Firma digital, soporte PKCS#12** | Verificar soporte real PKCS#12 (carga X.509/RSA, controles de vigencia/contraseña/RUC y firma XMLDSig UBL 2.1) con certificado de prueba local sin cert real ni clave SOL. | Certificado PKCS#12 autofirmado RSA-2048 local (`RUC 20601234567`) cargado y validado; contraseña incorrecta rechazada; RUC distinto (`20100070970`) rechazado; XML `fixtures/sunat-invoice/factura-ubl21.xml` firmado con RSA-SHA256 y validado con `SignedXml.checkSignature === true`. | **PASS** *(entorno local con certificado de prueba)* | [`logs/03_seguridad_3_3_y_3_4.log`](./logs/03_seguridad_3_3_y_3_4.log), [`datos/03_seguridad_3_3_y_3_4.json`](./datos/03_seguridad_3_3_y_3_4.json) |

---

### 3.4. Rendimiento — Carga Local Reproducible con Concurrencia Creciente (Marcadores `PRUEBAS` y `DOCUMENTACIÓN`)

**Comando exacto para repetir la prueba:**
```bash
BASE_URL=http://localhost:3201 DURATION_S=10 LEVELS=5,10,25,50,100,200,300 \
  node test/evidencia/seccion5-pruebas-faltantes/scripts/04_rendimiento_concurrencia_creciente.mjs
```

**Carga mixta ejecutada:** rotación equitativa sobre `GET /api/v1/sire/dashboard/metrics`, `GET /api/v1/inventory/stocks`, `GET /api/v1/accounting/accounts` y `POST /api/v1/sire/consulta-manual` (10 s por nivel, 6,391 solicitudes totales).

| Concurrencia (`c`) | Solicitudes | Errores | Tasa error (%) | Throughput (req/s) | Media (ms) | p50 (ms) | p95 (ms) | Máx (ms) | Obj. 1 (`≤500 / ≤1000 / ≥5`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **5** | 773 | 0 | 0.00 % | 76.94 | 64.82 | 61.42 | 110.20 | 385.47 | Cumple |
| **10** | 865 | 0 | 0.00 % | 85.74 | 116.20 | 114.23 | 179.78 | 320.27 | Cumple |
| **25** | 897 | 0 | 0.00 % | 87.94 | 281.96 | 275.70 | 425.81 | 517.75 | Cumple |
| **50** | 865 | 0 | 0.00 % | 82.87 | 592.09 | 560.23 | 954.69 | 1,084.32 | Parcial (media `> 500 ms`) |
| **100** | 930 | 0 | 0.00 % | 84.33 | 1,132.53 | 1,099.38 | 1,773.07 | 1,996.89 | No cumple |
| **200** | 991 | 0 | 0.00 % | 84.08 | 2,205.14 | 2,206.73 | 3,559.44 | 3,917.05 | No cumple |
| **300** | 1,070 | 0 | 0.00 % | 84.13 | 3,223.13 | 3,295.32 | 5,203.81 | 5,584.06 | No cumple (`p95 = 5.20 s`) |

**Lectura técnica:** En local con 1 instancia, el backend mantiene **0 % de errores** hasta `c = 300` y alcanza una meseta de throughput de **~84–88 req/s** (muy por encima de la meta de `5 op/s`). Sin embargo, a partir de `c = 50` la cola de atención incrementa la latencia de forma proporcional a la concurrencia, superando `500 ms` de media en `c = 50` y `1,000 ms` de `p95` desde `c = 100` (`p95 = 5.20 s` en `c = 300`).

---

### 3.5. Usabilidad — Evidencia Automatizada Local y Limitaciones Declaradas

Se ejecutaron flujos críticos y auditoría básica de accesibilidad DOM sobre la interfaz local (`http://127.0.0.1:5173`) con Google Chrome headless:

| Flujo / Vista | Tiempo medido (ms) | `html lang` | `h1` | Botones sin nombre accesible | Inputs sin etiqueta/ARIA | Tailwind | Overflow X | Captura real |
|---|---:|---|---:|---:|---:|---|---:|---|
| Login (`/login`) | 1,663.24 | `es` | 1 | 0 / 7 | 0 / 2 | Sí | 0 px | [`usabilidad_01_login.png`](./capturas/usabilidad_01_login.png) |
| Autenticación -> Panel (`/`) | 357.89 | `es` | 1 | 0 / 7 | 0 / 2 | Sí | 0 px | [`usabilidad_02_dashboard.png`](./capturas/usabilidad_02_dashboard.png) |
| Monitor Outbox y CDR (`/invoices/monitor`) | 1,096.71 | `es` | 1 | 0 / 19 | 0 / 1 | Sí | 0 px | [`usabilidad_03_monitor_outbox.png`](./capturas/usabilidad_03_monitor_outbox.png) |
| Panel de Resiliencia (`/resiliencia`) | 2,710.10 | `es` | 1 | 0 / 19 | 0 / 19 | Sí | 0 px | [`usabilidad_04_panel_resiliencia.png`](./capturas/usabilidad_04_panel_resiliencia.png) |
| Emisión de Comprobantes (`/invoices/emision`) | 1,380.76 | `es` | 1 | 0 / 17 | 0 / 1 | Sí | 0 px | [`usabilidad_05_emision.png`](./capturas/usabilidad_05_emision.png) |
| Vista móvil `390x844` (`/resiliencia`) | — | `es` | 1 | 0 / 17 | 0 / 0 | Sí | 0 px | [`usabilidad_06_movil_resiliencia.png`](./capturas/usabilidad_06_movil_resiliencia.png) |

- **Observación de consola:** Se registró `0` errores HTTP 4xx/5xx, `0` excepciones de página (`pageerror`) y `1` advertencia de consola de React (`Cannot update a component while rendering a different component`).
- **Limitaciones declaradas (`No demostrado`):**
  1. **Puntaje SUS (`≥ 80`):** No demostrado. Requiere aplicar el cuestionario *System Usability Scale* a usuarios reales de MYPES.
  2. **Tasa de éxito `5/5 tareas` con usuarios reales:** No demostrada. Los tiempos reportados corresponden a navegación automatizada en navegador headless sobre entorno local, no a pruebas moderadas con personas.
