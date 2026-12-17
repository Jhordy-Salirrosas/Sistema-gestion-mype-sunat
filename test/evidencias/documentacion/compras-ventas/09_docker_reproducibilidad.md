# Docker y CI — reproducción de Compras y Ventas

## Archivos agregados

- `Sistema-gestion-mype-sunat/Dockerfile.e2e` — imagen Node 24.24.0 del backend: `npm ci`, Prisma generate, build, migrate, seed y arranque.
- `Sistema-gestion-mype-sunat/docker-compose.e2e.yml` — PostgreSQL 16 + backend + frontend Vite con proxy al backend.
- `Sistema-gestion-mype-sunat/docker-e2e.env` — puertos alternativos (5180/3010/5436) para no chocar con el stack local.
- `Fronted-sistema-mype-sunat/Dockerfile.e2e` — servidor Vite que expone 5173 dentro de la red de Compose.
- `Sistema-gestion-mype-sunat/.github/workflows/e2e-compras-ventas.yml` — workflow de CI.
- `vite.config.ts` acepta `VITE_PROXY_TARGET` (por defecto `http://localhost:3000`, en Compose `http://backend:3000`).

## Verificación local con Docker

Ejecutada el **17/12/2026 (~05:20 UTC)** con `docker compose --env-file docker-e2e.env -f docker-compose.e2e.yml up -d --build`.

- `db` (postgres:16-alpine) → healthy, migraciones y seed aplicados (5 usuarios).
- `backend` → healthy, `/health` respondió `{"status":"ok","database":"connected"}`.
- `frontend` en `http://127.0.0.1:5180` → HTTP 200, proxy `/api` hacia backend por la red interna.
- Playwright E2E con `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5180`: **2/2 PASE** (23,5 s).
- Playwright caja negra con `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5180`: **4/4 PASE** (26,7 s).
- Selenium con `SELENIUM_BASE_URL=http://127.0.0.1:5180`: **2/2 PASE**.

Los valores de entorno del compose son SOLO de laboratorio (no hay secretos reales). Se usa `--env-file docker-e2e.env` porque el `.env` local del backend puede tener un formato que Docker Compose no interpreta (no forma parte del repo).

## Comandos

```powershell
cd Sistema-gestion-mype-sunat
docker compose --env-file docker-e2e.env -f docker-compose.e2e.yml up -d --build
docker compose --env-file docker-e2e.env -f docker-compose.e2e.yml ps

cd ../Fronted-sistema-mype-sunat
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:5180'
npm run test:e2e:compras-ventas
npm run test:blackbox:compras-ventas
$env:SELENIUM_BASE_URL='http://127.0.0.1:5180'
npm run test:e2e:selenium

cd ../Sistema-gestion-mype-sunat
docker compose --env-file docker-e2e.env -f docker-compose.e2e.yml down -v
```

## Workflow CI

`.github/workflows/e2e-compras-ventas.yml` se ejecuta en pull_request (cuando cambian archivos relacionados), workflow_dispatch y push a main. Hace:

1. Checkout del backend y del frontend (misma rama del PR).
2. Node 24.24.0 + `npm ci` + `npx playwright install --with-deps chromium` en el frontend.
3. `docker compose ... up -d --build` y espera al frontend en 5180.
4. Ejecuta `playwright.compras-ventas.config.ts` y `playwright.blackbox.compras-ventas.config.ts`.
5. Ejecuta `npm run test:evidencias:compras-ventas:validar`.
6. Publica resultados/capturas como artefactos y logs del stack si falla; siempre apaga el stack con `down -v`.

Selenium y Locust no se ejecutan en este workflow (Selenium usa Edge en Windows; Locust tiene su evidencia separada).
