# Informe de Verificación de Portabilidad — SYNC-SUNAT (`Sistema-gestion-mype-sunat`)

**Proyecto:** SYNC-SUNAT (Backend NestJS + Prisma 7 + PostgreSQL + validador SFS Python/`lxml`)  
**Commit verificado:** `521a0786921c40845577ded612667219c77b7ac7` (rama `main`)  
**Fecha de verificación:** 14 de diciembre de 2026 (UTC)  
**Política de ejecución:** Evidencia 100 % real en entornos locales y contenedores Docker efímeros. **No se tocó, consultó ni desplegó a producción.**

---

## 1. Resumen Ejecutivo

La verificación de portabilidad del backend de **SYNC-SUNAT** se ejecutó sobre **3 distribuciones Linux** (`Ubuntu 24.04.5 LTS`, `Debian 12 Bookworm` y `Alpine Linux v3.25`), **2 bibliotecas C** (`glibc` y `musl libc`), **2 versiones mayores de Node.js** (`v22.23.5` y `v24.24.0`), **2 versiones mayores de PostgreSQL** (`16.16` y `17.12`) y **1 navegador real** (`Google Chrome 158.0.8127.36` headless) para validar la conectividad HTTP/CORS del servidor.

### Resultado global

- **Instalabilidad y compilación limpia (`npm ci`, `prisma generate`, `oxlint`, `nest build`):** **APROBADA** en los 3 entornos Linux (`Ubuntu 24.04`, `Debian 12`, `Alpine v3.25`). Gracias al uso de Prisma 7 con `@prisma/adapter-pg`, la generación y ejecución funcionaron sin errores tanto en `glibc` como en `musl libc` (Alpine).
- **Portabilidad de Runtime Node.js (hallazgo real):**
  - En **Node `v24.24.0`** (cumpliendo `.nvmrc = 24` y `package.json engines: ">=24 <25"`): **100 % APROBADO** (`npm ci` sin `EBADENGINE`, build, linter, **82/82 suites / 772/772 pruebas unitarias** en Debian 12 y Alpine v3.25, y pruebas de integración contra PG 16 y PG 17).
  - En **Node `v22.23.5`** (Ubuntu 24.04 host): `npm ci` (con aviso `EBADENGINE`), `prisma generate`, `oxlint`, `check:secrets`, `nest build`, `diagnose_sfs.py` y el **arranque del servidor compilado `node dist/main.js`** funcionaron correctamente; **sin embargo, la ejecución de Jest 30 FALLÓ (`exit 1`)** al importar `@nestjs/common` (ESM), porque Jest requiere `require(esm)` nativo de **Node `>=24.9`**. Esto confirma de manera empírica la restricción `node >=24 <25` declarada en `package.json`.
- **Portabilidad de Base de Datos (PostgreSQL 16 vs PostgreSQL 17):** **APROBADA**. Las **97 migraciones** de Prisma se aplicaron desde cero creando **111 tablas** en ambos motores (`PostgreSQL 16.16` y `PostgreSQL 17.12`), las pruebas de integración ejecutables pasaron en ambos motores y el backend compilado respondió `{"status":"ok","database":"connected"}` en vivo contra ambos.
- **Portabilidad HTTP / CORS / Navegador (`Google Chrome 158`):** **APROBADA** para el alcance de API backend. El servidor expuso correctamente `Access-Control-Allow-Origin` solo a orígenes autorizados (`http://localhost:5173`, `http://127.0.0.1:5173`), omitió la cabecera para orígenes no autorizados (`https://origen-no-autorizado.example`), expuso `Content-Disposition` y respondió `HTTP 200 OK` a peticiones `fetch(..., { credentials: 'include', headers: { 'X-Tenant-Id': ... } })` desde Google Chrome real.
- **Validador auxiliar SUNAT SFS (Python 3.12 + `lxml`):** **APROBADO** en Ubuntu 24.04 (`{"disponible": true, "causa": null}`), y el código fuente (`src/modules/invoices/application/services/sunatSfsRuntime.ts`) resuelve el binario de forma multiplataforma (`SUNAT_SFS_PYTHON ?? (process.platform === 'win32' ? 'py' : 'python3')`).

---

## 2. Tabla Maestra de Resultados Reales

| Dimensión | Entorno / Componente | Prueba ejecutada | Resultado | Detalle verificable | Evidencia |
|---|---|---|---|---|---|
| **Instalabilidad / Build** | Ubuntu 24.04.5 LTS (`glibc`) + Node `v22.23.5` | `npm ci`, `prisma generate`, `pip install`, `lint`, `check:secrets`, `build`, `diagnose_sfs.py` | **PASÓ (con advertencia `EBADENGINE`)** | `0` errores en los 7 pasos (`20` warnings en `oxlint`); `diagnose_sfs.py` → `{"disponible": true}` | [`logs/02_host_ubuntu24_node22_install_build.log`](logs/02_host_ubuntu24_node22_install_build.log) |
| **Runtime (Jest)** | Ubuntu 24.04.5 LTS (`glibc`) + Node `v22.23.5` | Jest 30 integración contra PG 17 | **FALLÓ (esperado por versión de Node)** | `Must use import to load ES Module: @nestjs/common/index.js` — Jest exige Node `>=24.9` (`3/3` suites fallidas) | [`logs/04b_host_ubuntu24_node22_pg17_integration.log`](logs/04b_host_ubuntu24_node22_pg17_integration.log) |
| **OS / Runtime (Debian)** | Debian 12 Bookworm (`glibc 2.36`) + Node `v24.24.0` | `npm ci`, `prisma generate`, `lint`, `build`, Jest unitarias (`config`, `resilience`, `sire`) | **PASÓ** | `exit 0` en todos los pasos; **82/82 suites**, **772/772 tests** aprobados | [`logs/05_docker_debian12_node24.log`](logs/05_docker_debian12_node24.log) |
| **OS / Runtime (Alpine)** | Alpine Linux `v3.25` (`musl libc`) + Node `v24.24.0` | `npm ci`, `prisma generate`, `lint`, `build`, Jest unitarias (`config`, `resilience`, `sire`) | **PASÓ** | `exit 0` en todos los pasos; **82/82 suites**, **772/772 tests** aprobados en `musl` | [`logs/06_docker_alpine_node24.log`](logs/06_docker_alpine_node24.log) |
| **Base de Datos (PG 16)** | PostgreSQL `16.16` (Docker `postgres:16-alpine`) | `prisma migrate deploy`, `migrate status`, Jest integración (Debian Node 24) | **PASÓ** | **97/97 migraciones**, **111 tablas**, `outbox` y `sireDashboardMetrics` aprobadas (`5/5` ejecutadas; `users.database.spec.ts` omitida por `ROLES_TEST_DATABASE_URL`) | [`logs/03_db_portabilidad_pg16_pg17.log`](logs/03_db_portabilidad_pg16_pg17.log), [`logs/05_docker_debian12_node24.log`](logs/05_docker_debian12_node24.log) |
| **Base de Datos (PG 17)** | PostgreSQL `17.12` (Docker `postgres:17-alpine`) | `prisma migrate deploy`, `migrate status`, Jest integración (Debian Node 24) | **PASÓ** | **97/97 migraciones**, **111 tablas**, `outbox` y `sireDashboardMetrics` aprobadas (`5/5` ejecutadas; `users.database.spec.ts` omitida por `ROLES_TEST_DATABASE_URL`) | [`logs/03_db_portabilidad_pg16_pg17.log`](logs/03_db_portabilidad_pg16_pg17.log), [`logs/05_docker_debian12_node24.log`](logs/05_docker_debian12_node24.log) |
| **Servidor HTTP + CORS** | `node dist/main.js` en Ubuntu 24.04 + Node `v22.23.5` (PG 16 `:3100` y PG 17 `:3101`) | Arranque con cert local sintético, `GET /health`, `OPTIONS` CORS permitido y bloqueado, `Content-Disposition` | **PASÓ** | Ambos puertos levantaron en 5 s, `HTTP 200`, `database: connected`, CORS válido para `localhost:5173`/`127.0.0.1:5173` y bloqueado para origen no autorizado | [`logs/07_http_cors_chrome_portabilidad.log`](logs/07_http_cors_chrome_portabilidad.log) |
| **Navegador (API/CORS)** | Google Chrome `158.0.8127.36` (headless en Linux x86_64) | `fetch()` real con `credentials: 'include'` y `X-Tenant-Id` desde `http://localhost:5173` hacia `:3100/health` y `:3101/health` | **PASÓ** | `HTTP 200 OK` en PG 16 (`113 ms` en captura) y PG 17 (`137 ms` en captura) con JSON completo | [`capturas/captura_chrome_cors_pg16_pg17.png`](capturas/captura_chrome_cors_pg16_pg17.png), [`capturas/captura_chrome_health_json.png`](capturas/captura_chrome_health_json.png) |
| **Auditoría estática** | Código fuente y configuración del repositorio | `.gitattributes`, rutas absolutas, `process.platform`, archivos de contenedor, lockfiles | **VERIFICADO (con observaciones)** | Sin rutas absolutas de usuario en `src/` o `scripts/`; `.gitattributes` protege XML/XSL contra CRLF; **observaciones**: sin `Dockerfile`, scripts de seguridad en `test/evidencia/seguridad/` solo en `.ps1`, dos lockfiles (`package-lock.json` y `pnpm-lock.yaml`) | [`logs/01_auditoria_estatica_portabilidad.log`](logs/01_auditoria_estatica_portabilidad.log) |

---

## 3. Capturas Reales de Verificación en Navegador

### 3.1 Verificación CORS + `/health` desde Google Chrome 158 contra PG 16 y PG 17

![Verificación CORS en Google Chrome 158 contra PG16 y PG17](capturas/captura_chrome_cors_pg16_pg17.png)

### 3.2 Respuesta directa `/health` renderizada en Google Chrome 158

![Respuesta JSON /health en Google Chrome 158](capturas/captura_chrome_health_json.png)

---

## 4. Entornos, Navegadores y Sistemas donde QUEDÓ COMPROBADA la Portabilidad

1. **Sistemas operativos / distribuciones Linux (`x86_64`):**
   - **Ubuntu 24.04.5 LTS (`glibc`)** — instalación, compilación, linter, validador Python/`lxml`, migraciones Prisma y ejecución en vivo del bundle compilado (`dist/main.js`).
   - **Debian GNU/Linux 12 Bookworm (`glibc 2.36`)** — instalación limpia, compilación, linter, pruebas unitarias (`82/82` suites, `772/772` pruebas) y pruebas de integración contra PG 16 y PG 17.
   - **Alpine Linux `v3.25` (`musl libc`)** — instalación limpia, compilación, linter y pruebas unitarias (`82/82` suites, `772/772` pruebas).
2. **Runtimes Node.js:**
   - **Node `v24.24.0`** — compatibilidad total (instalación, build, pruebas unitarias e integración).
   - **Node `v22.23.5`** — compatibilidad parcial: instalación (con `EBADENGINE`), build, linter, migraciones y arranque de `dist/main.js` funcionan, pero **Jest 30 NO es compatible** por requerir Node `>=24.9`.
3. **Motores de Base de Datos:**
   - **PostgreSQL `16.16`** (local Docker) — 97 migraciones, 111 tablas, pruebas de integración y `/health` en vivo.
   - **PostgreSQL `17.12`** (local Docker) — 97 migraciones, 111 tablas, pruebas de integración y `/health` en vivo.
4. **Navegadores (capa HTTP/CORS contra backend local):**
   - **Google Chrome `158.0.8127.36`** (Linux headless) — `fetch()` cross-origin con credenciales y cabeceras personalizadas (`X-Tenant-Id`) verificado contra ambos backends locales.

---

## 5. Qué NO se pudo probar (declaración explícita)

Siguiendo la política de no asumir resultados no verificados y no tocar producción, se deja constancia explícita de lo que **NO pudo comprobarse** en esta ejecución:

1. **Sistemas operativos Windows y macOS (ejecución nativa):** La máquina de ejecución es Linux `x86_64` (`Ubuntu 24.04.5 LTS`). No se ejecutaron compilaciones, scripts `.ps1` ni pruebas de forma nativa en Windows ni en macOS. (Solo se verificó estáticamente la protección `-text` en `.gitattributes` y el manejo `process.platform === 'win32' ? 'py' : 'python3'` en `sunatSfsRuntime.ts`).
2. **Arquitectura `arm64` / Apple Silicon:** Todas las pruebas se ejecutaron en arquitectura `x86_64`. No se probó en procesadores `arm64`.
3. **Frontend web completo y compatibilidad cross-browser UI (Firefox, Safari/WebKit, Edge, móviles):** El repositorio del frontend (`Fronted-sistema-mype-sunat`) **no forma parte de este repositorio** (como también documenta `.github/workflows/ci.yml`), y no se accedió al sitio de producción. Además, en este host solo está instalado `Google Chrome 158.0.8127.36`; **Firefox, Edge y Safari/WebKit no están instalados** y no fueron probados.
4. **Pruebas de integración condicionadas a variables adicionales:** `test/integration/auth/users.database.spec.ts` quedó omitida (`skipped`) porque exige explícitamente la variable de entorno `ROLES_TEST_DATABASE_URL`, y las pruebas opt-in contra SUNAT Beta (`RUN_SUNAT_BETA_INTEGRATION=true`) y producción no se ejecutaron por restricción de alcance.
5. **Servicios gestionados de producción (Supabase Pooler / Render / Cloudflare Pages):** No se probaron por instrucción explícita de no tocar ni desplegar a producción.

---

## 6. Observaciones y Recomendaciones de Portabilidad

1. **Fijar/documentar Node `>=24.9`:** `package.json` declara `>=24 <25`, pero el mensaje de error de Jest 30 indica específicamente `Node v24.9+` para `require(esm)`. Conviene precisar `>=24.9 <25` en `package.json` y en `README.md`.
2. **Incluir un `Dockerfile` oficial:** Actualmente el repositorio no cuenta con `Dockerfile` ni `docker-compose.yml`. Las pruebas reales demostraron que el proyecto compila y ejecuta sus pruebas limpiamente sobre `node:24-bookworm-slim` y `node:24-alpine`; agregar un `Dockerfile` (instalando también `python3` y `lxml` para SFS) estandarizaría la portabilidad entre desarrolladores y despliegues.
3. **Scripts de seguridad en PowerShell (`.ps1`):** Los scripts en `test/evidencia/seguridad/*.ps1` están escritos solo para PowerShell; si se desean correr en Linux/macOS sin PowerShell Core, conviene añadir equivalentes POSIX/Node.js.
4. **Unificar lockfiles:** Coexisten `package-lock.json` y `pnpm-lock.yaml`; mantener uno solo (CI usa `npm ci` con `package-lock.json`) reduce riesgo de desincronización entre entornos.

---

## 7. Índice de Archivos Generados en `test/evidencia/portabilidad/`

- [`RESUMEN_PORTABILIDAD.md`](RESUMEN_PORTABILIDAD.md) — Este informe consolidado.
- [`entorno_y_versiones.md`](entorno_y_versiones.md) — Detalle de entornos, SO, librerías C, runtimes, motores BD y navegador.
- [`comandos_ejecutados.md`](comandos_ejecutados.md) — Registro completo de comandos, códigos de salida y logs asociados.
- [`logs/00_entorno_host.log`](logs/00_entorno_host.log) — Captura cruda del host Ubuntu 24.04.
- [`logs/01_auditoria_estatica_portabilidad.log`](logs/01_auditoria_estatica_portabilidad.log) — Resultado crudo de la auditoría estática.
- [`logs/02_host_ubuntu24_node22_install_build.log`](logs/02_host_ubuntu24_node22_install_build.log) — Log completo de `npm ci`, Prisma, Python/`lxml`, `oxlint`, `check:secrets`, `nest build` y `diagnose_sfs.py` en Ubuntu 24.04 + Node 22.
- [`logs/03_db_portabilidad_pg16_pg17.log`](logs/03_db_portabilidad_pg16_pg17.log) — Log completo de migraciones (97) y verificación de tablas (111) en PostgreSQL 16.16 y PostgreSQL 17.12.
- [`logs/04b_host_ubuntu24_node22_pg17_integration.log`](logs/04b_host_ubuntu24_node22_pg17_integration.log) — Log completo del fallo real de Jest 30 bajo Node `v22.23.5`.
- [`logs/05_docker_debian12_node24.log`](logs/05_docker_debian12_node24.log) — Log completo en contenedor `node:24-bookworm-slim` (Debian 12 `glibc`, build, 82 suites / 772 pruebas unitarias e integración PG 16 y PG 17).
- [`logs/06_docker_alpine_node24.log`](logs/06_docker_alpine_node24.log) — Log completo en contenedor `node:24-alpine` (Alpine `v3.25` `musl libc`, build y 82 suites / 772 pruebas unitarias).
- [`logs/07_http_cors_chrome_portabilidad.log`](logs/07_http_cors_chrome_portabilidad.log) — Log completo de arranque local (`dist/main.js`), `/health`, CORS `OPTIONS` y Google Chrome 158 headless.
- [`capturas/captura_chrome_cors_pg16_pg17.png`](capturas/captura_chrome_cors_pg16_pg17.png) — Captura real en Google Chrome 158 del `fetch()` CORS contra PG 16 y PG 17.
- [`capturas/captura_chrome_health_json.png`](capturas/captura_chrome_health_json.png) — Captura real en Google Chrome 158 de `GET /health`.
