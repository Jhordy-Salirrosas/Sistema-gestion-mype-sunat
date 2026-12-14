# Entorno y Versiones — Verificación de Portabilidad (SYNC-SUNAT)

**Repositorio:** `Jhordy-Salirrosas/Sistema-gestion-mype-sunat`  
**Rama:** `main`  
**Commit verificado:** `521a0786921c40845577ded612667219c77b7ac7` (`Merge pull request #503 from Jhordy-Salirrosas/test/logs-seguridad-final`)  
**Fecha de ejecución (UTC):** `2026-12-14T02:32:37Z` – `2026-12-14T02:41:10Z`  
**Alcance de red/despliegue:** 100 % local y efímero (sin tocar, consultar ni desplegar a producción).

---

## 1. Requisitos declarados por el repositorio

| Archivo | Requisito declarado |
|---|---|
| `.nvmrc` | `24` |
| `package.json` (`engines`) | `{"node": ">=24 <25"}` |
| `.github/workflows/ci.yml` | `ubuntu-latest`, Node.js `24`, `postgres:16`, Python 3 + `scripts/m1/requirements.txt` (`lxml`) |
| `prisma/schema/base.prisma` | Prisma 7 (`prisma-client` + `@prisma/adapter-pg`, `provider = "postgresql"`) |
| `.gitattributes` | Reglas binarias (`-text`) para `assets/sunat-xsl/**`, `assets/sunat-sfs/**` y `test/fixtures/xsl/**` |

---

## 2. Entornos reales ejecutados

### 2.1 Host principal (Linux Ubuntu 24.04 — glibc, Node 22)

| Componente | Versión / Valor real |
|---|---|
| Sistema Operativo | Ubuntu 24.04.5 LTS (`Noble Numbat`) |
| Kernel / Arquitectura | `Linux devbox 6.18.65 #1-DevBox SMP PREEMPT_DYNAMIC x86_64 GNU/Linux` |
| CPU / Memoria | 2 vCPU / 7.8 GiB RAM (+ 8.0 GiB Swap) |
| Node.js (activo en host) | `v22.23.5` (en `/opt/nvm/versions/node/`: `v18.20.8`, `v20.20.2`, `v22.23.5`) |
| npm / pnpm | `npm 12.2.2` / `pnpm 12.21.0` |
| Python / pip | `Python 3.12.16` / `pip 26.3` (`lxml` instalado desde `scripts/m1/requirements.txt`) |
| Docker / Compose | `Docker 29.10.0` (`build fdd4b8e`) / `Docker Compose v5.8.0` |
| Navegador disponible | `Google Chrome 158.0.8127.36` (headless) |
| Navegadores NO instalados | Firefox, Chromium independiente, Edge, Safari/WebKit |

### 2.2 Contenedor Docker 1 — Debian 12 Bookworm (`glibc`) + Node 24

| Componente | Versión / Valor real |
|---|---|
| Imagen Docker | `node:24-bookworm-slim` (`115c0283a426`) |
| Sistema Operativo | Debian GNU/Linux 12 (`bookworm`) |
| Librería C | `ldd (Debian GLIBC 2.36-9+deb12u14) 2.36` |
| Node.js / npm | `v24.24.0` / `npm 11.21.3` |

### 2.3 Contenedor Docker 2 — Alpine Linux (`musl libc`) + Node 24

| Componente | Versión / Valor real |
|---|---|
| Imagen Docker | `node:24-alpine` (`0b019592717d`) |
| Sistema Operativo | Alpine Linux `v3.25` |
| Librería C | `musl libc (x86_64)` |
| Node.js / npm | `v24.24.0` |

### 2.4 Bases de datos PostgreSQL locales efímeras (Docker, `127.0.0.1`)

| Instancia | Imagen Docker | Versión exacta (`SELECT version()`) | Puerto local |
|---|---|---|---|
| PG 16 | `postgres:16-alpine` (`38fc304aa5b1`) | `PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit` | `127.0.0.1:5435` |
| PG 17 | `postgres:17-alpine` (`69bacad2d537`) | `PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit` | `127.0.0.1:5436` |

---

## 3. Logs de respaldo de entorno

- Entorno del host: [`logs/00_entorno_host.log`](logs/00_entorno_host.log)
- Auditoría estática de portabilidad: [`logs/01_auditoria_estatica_portabilidad.log`](logs/01_auditoria_estatica_portabilidad.log)
- Entorno Debian 12 + Node 24: cabecera de [`logs/05_docker_debian12_node24.log`](logs/05_docker_debian12_node24.log)
- Entorno Alpine v3.25 + Node 24: cabecera de [`logs/06_docker_alpine_node24.log`](logs/06_docker_alpine_node24.log)
