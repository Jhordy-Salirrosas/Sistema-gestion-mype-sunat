# Manual de despliegue — SYNC-SUNAT

> **Alcance:** procedimiento reproducible para desarrollo local, integración continua (CI) y el entorno publicado en https://syncsunat.tech, denominado aquí **producción de pruebas**. No es una puesta en producción tributaria real: el informe declara que la emisión se valida en SUNAT Beta y con servicios simulados.
>
> **Corte de fuentes:** 16-12-2026. Se revisaron ambos repositorios, los workflows, los scripts de humo y el informe final. Los valores entre `<...>` son marcadores: **no** deben versionarse secretos reales.

## 1. Entornos y resultado esperado

| Dimensión | Desarrollo local | CI (GitHub Actions) | Producción de pruebas |
|---|---|---|---|
| Backend | NestJS en `http://localhost:3000` | Se compila y prueba; no se despliega | Render, `https://sistema-mype-sunat-back.onrender.com` |
| Frontend | Vite en `http://localhost:5173` | Se prueba y compila; no se despliega | Cloudflare Pages, dominio `https://syncsunat.tech` y `www` |
| Base de datos | PostgreSQL 16 en Docker | Servicio PostgreSQL 16 en el job | Supabase/PostgreSQL; el informe indica PostgreSQL 17 |
| Colas | `pg-boss` sobre la BD local | Pruebas contra PostgreSQL real | `pg-boss` en la misma base de negocio |
| Archivos SIRE | Disco local si no hay Supabase Storage | Dobles/pruebas | Supabase Storage, bucket `sire`; respaldo local si falla |
| SUNAT | Beta o mock, según variable | Pruebas simuladas | Beta; sin emisión real a SUNAT |
| TLS | HTTP local | No aplica | HTTPS en ambos proveedores; la app rechaza HTTP con 426 |

**Evidencia de solo lectura del entorno publicado (16-12-2026, America/Lima):** `GET https://syncsunat.tech/` respondió 200 HTML; `GET https://sistema-mype-sunat-back.onrender.com/health` respondió 200 con `status: ok` y `database: connected`; `GET https://syncsunat.tech/api/v1/invoices` sin token respondió 401 JSON. Es una foto puntual, no un monitoreo continuo.

## 2. Arquitectura de despliegue

```text
Navegador
   │ HTTPS
   ▼
https://syncsunat.tech  ──►  Cloudflare Pages (SPA React/Vite en dist/)
   │                                │
   │ /api/v1/*                      └─ Pages Function functions/api/[[catchall]].ts
   ▼                                         │ proxy inverso HTTPS
Render · NestJS (API, workers pg-boss) ◄─────┘      │
   │ PrismaPg / pg-boss                             │
   ▼                                                ▼
Supabase PostgreSQL                         Render → SUNAT Beta (SOAP/UBL)
Supabase Storage (bucket `sire`, opcional con respaldo local)
```

- **Frontend:** React 19 + Vite 8; el build queda en `dist/`. Cloudflare Pages publica el dominio y los previews de PR.
- **Proxy:** la Pages Function reenvía `/api/*` al backend configurado en `BACKEND_URL` (o al valor por defecto de Render), conserva método, ruta, query y cuerpo, y expone `Content-Disposition`. El navegador ve un solo origen.
- **Backend:** NestJS 12 con Prisma 7 (`@prisma/adapter-pg`), `pg-boss` y validación de entorno al arrancar. Escucha en `0.0.0.0:$PORT`; `/health` está en la raíz, no bajo `/api/v1`.
- **Datos:** PostgreSQL de Supabase es la fuente de verdad; las colas viven en la misma base para preservar la atomicidad del Transactional Outbox. El backend no tiene almacenamiento persistente garantizado.
- **Dos caminos de API:** (A) same-origin, `VITE_API_URL=/api/v1` → Pages Function → Render; (B) directo, `VITE_API_URL=https://sistema-mype-sunat-back.onrender.com/api/v1` → Render, sujeto a CORS y cookies entre sitios. El valor por defecto del build de producción y el `.env.example` del frontend usan (B); el flujo same-origin solo se activa si se configura explícitamente en Cloudflare. **Cuál usa el despliegue vigente: pendiente de confirmar.**

## 3. Backend — desarrollo local

### 3.1 Requisitos previos

- **Node.js 24.24.0** (`.nvmrc`) y npm. `package.json` exige `>=24.24.0 <25`; la evidencia de portabilidad muestra que Node 22 falla al ejecutar Jest 30 aunque compile. Usar `npm ci` (no `pnpm`) para reproducir el CI.
- Git, Docker (para PostgreSQL local) y, para la validación oficial SFS, Python 3 con `lxml==6.1.1` (`scripts/m1/requirements.txt`).
- Un proyecto Supabase **solo** si se va a probar contra la nube; para desarrollo normal basta PostgreSQL 16 local.

### 3.2 Variables de entorno del backend

Crear `.env` a partir de `.env.example`. Las variables con guion bajo se inyectan como secretos del proveedor; nunca se versionan.

| Variable | Propósito y notas |
|---|---|
| `NODE_ENV` | `production` activa `trust proxy=1` y el middleware HTTPS. Por defecto `development`. |
| `PORT` | Puerto HTTP; por defecto 3000. El proveedor puede inyectarlo. |
| `DATABASE_URL` | **Obligatoria al arrancar.** Conexión de runtime para Prisma y, por defecto, para `pg-boss`. El README ejemplifica el pooler de Supabase en el puerto 6543. |
| `DIRECT_URL` | Conexión directa para Prisma CLI y `migrate deploy` (puerto 5432 en el README). Si falta, el CLI usa `DATABASE_URL`. `SHADOW_DATABASE_URL` solo se usa en `migrate dev` contra PostgreSQL local. |
| `API_KEY` | **Obligatoria.** Clave de API complementaria exigida por la validación de entorno; no reemplaza la autenticación JWT de usuarios. |
| `JWT_SECRET` | **Obligatoria.** Secreto HS256 para firmar tokens de acceso; el ejemplo recomienda mínimo 32 caracteres. |
| `CERT_PASSWORD`, `CERT_BASE64` | **Obligatorias al arrancar.** Contraseña y PKCS#12 en Base64 del certificado emisor. Usar certificado real solo en un entorno autorizado; jamás versionarlo. |
| `RUC_EMISOR` | RUC emisor legado; el código actual resuelve la identidad fiscal de la empresa. Opcional. |
| `SUNAT_ENV` | `beta` (por defecto) o `produccion`. El entorno publicado trabaja en Beta. |
| `SUNAT_BILL_SERVICE_URL_BETA`, `SUNAT_BILL_SERVICE_URL_PRODUCCION` | Endpoints SOAP de SUNAT; tienen valores por defecto. `SUNAT_BILL_SERVICE_URL` (opcional) tiene precedencia. |
| `SUNAT_TIMEOUT_MS` | Timeout de llamadas SUNAT; por defecto 30 000 ms. |
| `SUNAT_SOL_USER`, `SUNAT_SOL_PASSWORD` | Credenciales SOL de homologación, opcionales y heredadas. Se prefieren las credenciales por empresa cifradas en base de datos. |
| `SOL_CREDENTIALS_ENCRYPTION_KEY` | Clave Base64 de 32 bytes para AES-256-GCM de credenciales SOL/SIRE. Opcional al arrancar según el código actual, pero necesaria para guardar y descifrar; inyectar en producción. |
| `ISSUER_CONFIG_ENCRYPTION_KEY` | Clave Base64 canónica de 32 bytes para cifrar configuración sensible del emisor. **No figura en `.env.example`**; detectada en código. |
| `SUPABASE_URL`, `SUPABASE_KEY` | URL y clave de servicio del proyecto Supabase para Storage. No validar la clave en variables `VITE_*`. |
| `SUPABASE_STORAGE_BUCKET` | Bucket de archivos SIRE; por defecto `sire`. |
| `SIRE_STORAGE_LOCAL_DIR` | Carpeta de respaldo SIRE; si está vacía se usa el directorio temporal del sistema. |
| `SIRE_SIMULACION_DELAY_MS` | Retardo simulado de procesamiento SIRE; por defecto 2000 ms. |
| `CORS_ORIGIN` | Orígenes adicionales separados por coma, sin barra final. La lista base ya está fijada en `src/main.ts`. |
| `COOKIE_SAME_SITE` | `lax` para cookies de refresco de primera parte; por defecto `none` en producción. **No figura en `.env.example`**; detectada en código. |
| `PG_BOSS_URL` | Conexión alternativa de `pg-boss`; debe apuntar a la **misma** base que Prisma. Si no se define, usa `DATABASE_URL`. **No figura en `.env.example`**. |
| `SUNAT_SIRE_ENV` | `mock`, `beta` o `produccion`; por defecto `beta`. `mock` se rechaza con `NODE_ENV=production`. |
| `SUNAT_SIRE_INTEGRATION_ENABLED` | `false` por defecto. Con `true` exige hosts oficiales HTTPS y credenciales de aplicación; consulta real de períodos, no habilitada en el alcance actual. |
| `SIRE_AUTH_HOST`, `SIRE_API_HOST` | Con la integración activa deben ser exactamente `https://api-seguridad.sunat.gob.pe` y `https://api-sire.sunat.gob.pe`, sin puerto, ruta ni credenciales. |
| `SUNAT_CLIENT_ID`, `SUNAT_CLIENT_SECRET` | Credenciales OAuth de aplicación SUNAT, solo si la integración SIRE se habilita. `SUNAT_SIRE_READONLY_TIMEOUT_MS` fija el timeout de lectura. |
| `SUNAT_RUC_PROVIDER`, `DECOLECTA_API_TOKEN`, `DECOLECTA_API_URL`, `SUNAT_RUC_SERVICE_URL`, `SUNAT_RUC_SERVICE_API_KEY` | Consulta opcional de RUC/DNI mediante proveedor autorizado. Sin proveedor configurado el endpoint responde 503. `DECOLECTA_DNI_API_TOKEN` y `DECOLECTA_DNI_API_URL` cubren DNI. `SUNAT_RUC_CACHE_TTL_SECONDS` (86400 por defecto) controla la caché. |
| `MOCK_DECOLECTA`, `SKIP_FILE_VALIDATION` | `false` por defecto. El código de producción rechaza el arranque si cualquiera es `true`. |
| `ROLES_CUSTOM_ENABLED` | Compuerta de despliegue de roles administrables; `false` hasta completar el corte aprobado. |
| `SUNAT_SFS_PYTHON`, `SUNAT_SFS_TIMEOUT_MS`, `SUNAT_SUMMARY_TIMEOUT_MS`, `M2_REQUEUE_INTERVAL_MS`, `SUNAT_CONSULT_SERVICE_URL` | Ajustes operativos opcionales detectados en código, ausentes de la plantilla. No fijar valores inventados. |
| `RUN_SUNAT_BETA_INTEGRATION`, `SUNAT_BETA_*` | Solo para el test manual opt-in contra Beta (`npm run test:sunat:beta`). Incluyen credenciales y base de prueba; no son necesarias para el runtime publicado. |

### 3.3 Instalación y base local

```powershell
# Raíz del backend
npm ci
Copy-Item .env.example .env
# Genera un certificado de desarrollo y sigue la salida del script para completar CERT_* en .env
node scripts/generate-dev-cert.js
# Genera una clave aleatoria de 32 bytes en Base64; cópiala solo a tu gestor/archivo .env local
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"

docker run -d --name syncsunat-pg16 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=CLAVE_LOCAL -e POSTGRES_DB=syncsunat_dev -p 5435:5432 postgres:16
docker exec syncsunat-pg16 psql -U postgres -c "CREATE DATABASE syncsunat_shadow;"
```

Valores locales mínimos (los demás se completan según la tabla anterior; no copiar este bloque a Git):

```env
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://postgres:CLAVE_LOCAL@localhost:5435/syncsunat_dev
DIRECT_URL=postgresql://postgres:CLAVE_LOCAL@localhost:5435/syncsunat_dev
SHADOW_DATABASE_URL=postgresql://postgres:CLAVE_LOCAL@localhost:5435/syncsunat_shadow
SUNAT_ENV=beta
SUNAT_SIRE_ENV=mock
SUNAT_SIRE_INTEGRATION_ENABLED=false
```

Para usar Supabase en local, reemplazar las URL por las de tu proyecto (runtime y directa). **No** ejecutar `migrate dev` ni `reset` contra Supabase.

### 3.4 Prisma: migraciones, cliente y semillas

La carpeta `prisma/migrations` contiene **99 directorios de migración con SQL** y `migration_lock.toml` (proveedor PostgreSQL) en este corte; la fuente es `prisma/schema/` (varios archivos) y el cliente se genera en `src/generated/client`. El informe y el anexo de integración citan **91** migraciones, y la evidencia de portabilidad **97**: son cortes anteriores; no usar esos números para el estado actual.

```powershell
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
npm run seed
```

- `migrate deploy` aplica el historial existente. Es el comando para bases nuevas, CI y Supabase.
- `migrate dev --name <descripcion>` **solo** contra PostgreSQL local descartable y con `SHADOW_DATABASE_URL`; Supabase no concede `CREATEDB` para la shadow database.
- El CLI lee `prisma7.config.ts`: usa `DIRECT_URL` y, si no existe, `DATABASE_URL`. Antes de un comando destructivo verificar el host de `DIRECT_URL` en la sesión. Nunca editar una migración ya aplicada: altera checksums.
- `npm run seed` carga datos de demostración y usuarios de prueba; es solo para local/demo. No lo ejecutar en un entorno público sin revisar y rotar sus credenciales.
- `npm run build` ejecuta `prebuild`: `prisma generate` y `node scripts/render-prisma-migrate.mjs`; este último **omite** la migración fuera de Render. Para desarrollo usar `npm run start:dev`.

### 3.5 Compilar, arrancar y comprobar

```powershell
npm run lint
npm run build
npm run start:prod        # requiere build previo y .env cargado; NODE_ENV=development en local
curl.exe -sS http://localhost:3000/health
```

Respuesta esperada de `/health`: HTTP 200 con `{"status":"ok","database":"connected","timestamp":"..."}`. Si la base no responde, HTTP 503. El servidor de desarrollo también se inicia con `npm run start:dev`. No usar `NODE_ENV=production` en local sin TLS/proxy: la app responderá 426.

## 4. Frontend — desarrollo local

### 4.1 Requisitos e instalación

- **Node.js 24** (`.nvmrc` = `24`, CI usa 24). El README menciona Node 20/22, pero la configuración vigente apunta a 24. npm y Git.
- Crear `.env` desde `.env.example`; Vite solo expone variables `VITE_*` en el bundle, por lo que nunca deben contener secretos.

```powershell
# Raíz del frontend
npm ci
Copy-Item .env.example .env
npm run dev
```

`.env` local recomendado (el README cita el puerto 8080 por error; el backend y el proxy de Vite usan 3000):

```env
VITE_API_URL=/api/v1
VITE_SUNAT_ENV=BETA
VITE_APP_NAME=SYNC-SUNAT
```

`/api/v1` usa el proxy de Vite definido en `vite.config.ts` (`/api` → `http://localhost:3000`). La alternativa directa es `VITE_API_URL=http://localhost:3000/api/v1`; CORS admite `localhost`/`127.0.0.1` en 5173 y 5174. Abrir `http://localhost:5173`.

### 4.2 Compilación y verificación local

```powershell
npm test
npm run build              # tsc -b && vite build → dist/
npm run preview            # sirve dist y conserva el proxy /api → localhost:3000
```

`npm run lint` existe, pero el CI no lo ejecuta porque hay deuda previa declarada en el workflow. El backend debe estar arriba para que el preview tenga API. Cambiar variables `VITE_*` exige reconstruir: quedan incrustadas en el bundle.

## 5. Despliegue del backend en Render (primero)

El informe y los archivos del frontend identifican Render como proveedor del backend. **No hay `render.yaml` ni workflow de despliegue versionado**: la configuración del panel no se puede verificar desde el repositorio. La siguiente es la configuración reproducible recomendada; contrastar con el panel.

1. **Preparar datos:** confirmar el proyecto Supabase, la URL de runtime y la directa; crear el bucket `sire` si se usarán archivos SIRE; obtener una copia de seguridad antes de migrar (ver sección 8).
2. **Crear el Web Service** en Render apuntando al repositorio del backend, con runtime Node. Fijar **Node 24.24.0** (`.nvmrc` y `engines`); el CI solo pide el major 24.
3. **Comandos recomendados:** Build `npm ci && npm run build`; Start `npm run start:prod`. El `prebuild` ya ejecuta `prisma generate` y, cuando detecta `RENDER=true` o `RENDER_SERVICE_ID`, `npx prisma migrate deploy`. Por eso `DIRECT_URL` debe estar disponible **en tiempo de build** y la base debe ser accesible.
4. **Variables:** cargar en Render las obligatorias y las operativas de la sección 3.2. Valores de referencia: `NODE_ENV=production`, `SUNAT_ENV=beta`, `SUNAT_SIRE_ENV=beta` (con `NODE_ENV=production` no se acepta `mock`) y `SUNAT_SIRE_INTEGRATION_ENABLED=false` mientras no se apruebe la integración real. Mantener `MOCK_DECOLECTA=false` y `SKIP_FILE_VALIDATION=false`. No usar el certificado mock de desarrollo para emisión real.
5. **Red y TLS:** Render expone HTTPS y termina TLS; la app confía en un salto de proxy únicamente con `NODE_ENV=production`. El puerto lo toma de `PORT`. No desactivar el middleware HTTPS: sobre HTTP directo responde 426.
6. **CORS:** la lista de `src/main.ts` permite `https://syncsunat.tech`, `https://www.syncsunat.tech`, orígenes locales y dominios heredados de Vercel/Pages; `CORS_ORIGIN` agrega orígenes. Un preview de Pages con subdominio aleatorio no está permitido salvo que se agregue. El proxy same-origin evita el preflight.
7. **Desplegar y verificar:** esperar el arranque (la capa gratuita puede tener arranque en frío), revisar logs de build/arranque y ejecutar `GET /health`. Solo continuar si responde 200 y `database: connected`. Confirmar que `npx prisma migrate status` no reporta pendientes.
8. **Rama y auto-deploy:** el README describe `main` como producción y `dev` como integración. La rama y el auto-deploy efectivos del servicio Render están **pendientes de confirmar** en el panel. El script de migración demuestra que el despliegue está pensado para ejecutarse en Render, no que el auto-deploy esté activo.

**Dominio del backend:** URL pública observada `https://sistema-mype-sunat-back.onrender.com`. No se encontró evidencia de un dominio propio para la API; DNS, certificado administrado y configuración de salud del panel quedan pendientes de confirmar.

## 6. Despliegue del frontend en Cloudflare Pages (después)

El frontend se publica como sitio estático en Cloudflare Pages con Pages Functions. `wrangler.toml` define `name = "sync-sunat"`, `pages_build_output_dir = "./dist"` y la variable `BACKEND_URL` con la URL de Render. El workflow de Lighthouse evidencia que Cloudflare Pages construye previews por PR (dominios `*.sync-sunat-ekt.pages.dev`).

1. **Proyecto Pages:** conectar el repositorio del frontend por integración Git (la rama de producción y el comando de build efectivos están pendientes de confirmar en el panel). Configuración recomendada: build `npm ci && npm run build`, salida `dist`, Node 24.
2. **Variables de build:** `VITE_API_URL`, `VITE_SUNAT_ENV=BETA`, `VITE_APP_NAME=SYNC-SUNAT`. Si se elige el proxy same-origin, `VITE_API_URL=/api/v1`; si se elige el acceso directo, la URL HTTPS absoluta del backend con `/api/v1`. Sin `VITE_API_URL`, el valor por defecto de producción es la URL absoluta de Render.
3. **Proxy `/api`:** `functions/api/[[catchall]].ts` reenvía al `BACKEND_URL` del entorno de Pages; si falta, usa `https://sistema-mype-sunat-back.onrender.com`. Verificar el valor real en el panel. Si el backend está caído o inaccesible, la función responde 502 JSON.
4. **Dominio y TLS:** asociar `syncsunat.tech` y `www` al proyecto Pages y crear los registros DNS correspondientes. Cloudflare sirve HTTPS; el certificado y los registros DNS reales no están versionados. El SPA no tiene `_redirects` versionado: comprobar que rutas profundas como `/login` devuelven la aplicación y no 404.
5. **Vercel es legado:** `vercel.json` conserva rewrites de SPA y de API hacia Render, y CORS aún lista `fronted-sistema-mype-sunat.vercel.app`. El informe y `wrangler.toml` sitúan el entorno publicado en Cloudflare Pages; no tratar Vercel como destino vigente sin confirmarlo.
6. **Después de publicar:** ejecutar las comprobaciones de la sección 7. Cambiar `BACKEND_URL` o `VITE_*` exige un nuevo despliegue.

## 7. CI/CD y verificación post-despliegue

### 7.1 Qué hace cada pipeline

| Pipeline | Disparadores y pasos | Qué no hace |
|---|---|---|
| Backend `.github/workflows/ci.yml` | Push/PR a `dev` y `main`, o manual. Ubuntu, servicio `postgres:16` en 5435. Node 24, `npm ci`, `prisma generate`, `migrate deploy` con `DIRECT_URL` de prueba, `npm run lint`, instalación de `scripts/m1/requirements.txt`, `npm run build`, `npm test -- --coverage`, SonarCloud con `SONAR_TOKEN` y Quality Gate. | No despliega a Render. No usa la base de producción. Lighthouse externo es informativo y `continue-on-error`. |
| Frontend `.github/workflows/ci.yml` | Push/PR a `dev`/`main`. Node 24, `npm ci`, `npm test`, `npm run build`. | No despliega a Pages; no ejecuta lint (deuda declarada). |
| Frontend `lighthouse.yml` | PR: espera el deployment de Cloudflare de ese commit y audita el preview. Semanal/manual: audita `syncsunat.tech`. | No publica; las aserciones son `warn`, no bloquean. |

**Despliegue continuo:** no existe job de despliegue en los workflows. Render ejecuta sus comandos al construir el servicio (el `prebuild` aplica migraciones) y Cloudflare Pages construye previews/producción desde su integración Git. Auto-deploy, rama protegida y rollback automático son configuración de proveedor: **pendientes de confirmar**. El CI no ejecuta `npm run check:secrets`, aunque el comando está disponible para revisión local.

### 7.2 Comprobaciones reproducibles

```powershell
# Smoke de solo lectura: backend /health=200, frontend /=200, proxy sin token=401
npm run smoke:deploy

# Opcional: aceptación con cuentas demo sembradas; BASE_URL apunta al backend directo
$env:BASE_URL = "https://sistema-mype-sunat-back.onrender.com"
$env:DEMO_PASSWORD = "<clave_demo_entregada_por_canal_seguro>"
npm run verify:prod
```

- `verify:prod` comprueba salud, 401 sin token, login, credenciales inválidas, rol Auditor, 403 y bandeja. Crea sesión/token de refresco y exige que las cuentas demo existan; no usarlo como smoke anónimo ni poner la contraseña en el repositorio.
- Comprobación manual: `curl.exe -sS -o NUL -w "%{http_code}\n" https://sistema-mype-sunat-back.onrender.com/health` → 200; `... https://syncsunat.tech/` → 200; `... https://syncsunat.tech/api/v1/invoices` → 401. Un 404/502 en la tercera indica proxy o backend mal configurado.
- En base de datos: `npm run smoke:readonly` (requiere `DATABASE_URL`; solo `SELECT` y verificación de tablas/columnas) y `npx prisma migrate status` con `DIRECT_URL`. No ejecutar `smoke:write`, `e2e:write` ni pruebas de integración contra el entorno publicado.
- **Checklist funcional:** login y refresco de sesión; navegación directa a una ruta profunda; cambio de empresa si aplica; listado de comprobantes; descarga XML/PDF con nombre de archivo; carga SIRE si está habilitada; mensaje de error controlado si se detiene el backend. Revisar logs sin secretos y confirmar que `/health` sigue en 200 tras la ventana de arranque en frío.

## 8. Rollback y backups

### 8.1 Rollback

1. **Solo aplicación:** en Render volver al deploy anterior sano y en Cloudflare Pages hacer rollback al deployment anterior (funciones del panel; no hay script versionado). Verificar `/health`, `/`, proxy 401 y una operación de lectura.
2. **Esquema:** las migraciones Prisma son SQL forward-only; la carpeta no contiene migraciones `down`. Si una migración rompe compatibilidad, no basta revertir el código: congelar escrituras, evaluar una migración compensatoria o restaurar un backup. No ejecutar `migrate reset`, `db push` ni `migrate dev` en producción.
3. **Claves:** un rollback debe conservar la misma `SOL_CREDENTIALS_ENCRYPTION_KEY` e `ISSUER_CONFIG_ENCRYPTION_KEY`. Volver a una versión que escriba secretos en claro o cambiar la clave sin recifrar deja datos ilegibles.
4. **Frontend desacoplado:** si el backend revirtió a una versión anterior, confirmar que el frontend publicado sigue siendo compatible; si no, revertir también Pages.
5. **Autorización:** para producción de pruebas se recomienda registrar quién aprobó el rollback, el commit/deploy restaurado y la ventana. No se verificó que exista un procedimiento automático de rollback.

### 8.2 Backups

- **No hay configuración de backup en los repositorios.** La disponibilidad de backups/PITR de Supabase depende del plan y debe confirmarse en su panel. No asumir que existe recuperación a un punto en el tiempo.
- Antes de una migración o cambio de alto impacto, tomar un backup lógico con `DIRECT_URL` y verificar que se puede listar/restaurar en una base aislada. En PowerShell:

```powershell
pg_dump "$env:DIRECT_URL" --format=custom --file="syncsunat-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
pg_restore --list "<archivo>.dump" | Select-Object -First 10
```

- Guardar el backup cifrado y fuera del repositorio; restringir su acceso porque contiene datos y hashes de credenciales. Usar una versión de `pg_dump` igual o superior a la del servidor (el informe indica PostgreSQL 17).
- **Restauración:** crear una base nueva o aislada, restaurar ahí primero y validar integridad; luego decidir el cambio de la base activa con la ventana de mantenimiento acordada. `pg_restore` sobre la base activa puede sobrescribir datos.
- Los backups de PostgreSQL no incluyen objetos de Supabase Storage ni secretos del gestor. Respaldar también el bucket `sire` y custodiar las claves de cifrado; sin ellas los datos cifrados son irrecuperables.
- Si Supabase Storage falla, la app guarda archivos en disco local (temporal por defecto o `SIRE_STORAGE_LOCAL_DIR`). En Render ese disco es efímero: un redeploy/reciclado puede perderlos. Configurar bucket y permisos, y revisar `backend_almacen` en las importaciones.

## 9. Seguridad operativa

- **Secretos:** solo en variables/secretos del proveedor o gestor; `.env` está ignorado por Git. No poner `JWT_SECRET`, `API_KEY`, claves de cifrado, certificados, contraseñas de base ni tokens en el frontend, capturas, logs, issues o este manual. Rotar cualquier valor expuesto.
- **Contraseñas y cifrado:** `JWT_SECRET` firma tokens de acceso de vida corta (900 s por defecto) y el refresco de 7 días viaja en cookie `HttpOnly`, `Secure` en producción, ruta `/api/v1/auth`. En acceso directo entre sitios se necesita `SameSite=None`; con proxy same-origin se recomienda `COOKIE_SAME_SITE=lax`. Verificar en el navegador; un 401 repetido puede ser cookie bloqueada.
- **CORS y aislamiento:** la lista es explícita y usa `credentials: true`; no añadir comodines. Cabeceras permitidas: `Content-Type`, `Authorization`, `X-Tenant-Id`, `Idempotency-Key`, `Accept`; se expone `Content-Disposition`. Las rutas protegidas usan JWT y la empresa de la sesión; `X-Tenant-Id` no debe considerarse autorización por sí solo.
- **Base de datos:** la migración `20261127190500_revocar_privilegios_anon` revoca privilegios de `anon` y `authenticated` en `public`. Mantener RLS/permisos mínimos y no exponer PostgREST/GraphQL al navegador. La clave `SUPABASE_KEY` es de servidor; ninguna clave de servicio debe entrar al bundle `VITE_*`.
- **TLS y proxy:** usar siempre HTTPS. `trust proxy=1` supone un solo proxy confiable que sobrescribe `X-Forwarded-Proto`; no exponer el backend directo sin control. No hay evidencia en `main.ts` de rate limiting o cabeceras Helmet: no asumirlos, evaluarlos antes de abrir el servicio a Internet.
- **Datos y roles:** los seeds y usuarios demo son públicos para quien tenga acceso al repositorio; rotar/deshabilitar cuentas demo y contraseñas antes de datos reales. No habilitar SUNAT real, SIRE real ni `ROLES_CUSTOM_ENABLED` sin aprobación, contrato verificado y respaldo.
- **Verificación local:** `npm run check:secrets` antes de commits; revisar el diff en busca de `.env`, `.pfx`, tokens o IPs internas.

## 10. Troubleshooting

| Síntoma | Causa probable y acción |
|---|---|
| El backend no arranca y el error nombra variables faltantes | Faltan `DATABASE_URL`, `API_KEY`, `JWT_SECRET`, `CERT_PASSWORD` o `CERT_BASE64`. Cargarlas en el panel y redeploy. |
| `SUNAT_SIRE_ENV=mock no está permitido...` | `NODE_ENV=production` con SIRE mock. Usar `SUNAT_SIRE_ENV=beta`, `SUNAT_SIRE_INTEGRATION_ENABLED=false` mientras siga fuera de alcance. |
| Rechazo de arranque por `MOCK_DECOLECTA` o `SKIP_FILE_VALIDATION` | Deben ser `false` en producción. No desactivar validaciones para “arreglar” el arranque. |
| HTTP 426 en pruebas locales con `start:prod` | `NODE_ENV=production` activa HTTPS sin TLS delante. Usar `development` en local o probar a través de HTTPS/proxy. |
| 401/403 de CORS en el navegador | Origen no listado (por ejemplo, un preview `*.pages.dev` nuevo) o barra final en `CORS_ORIGIN`. Agregar el origen exacto o usar `/api/v1` same-origin. Un 401 JSON de `/api/v1/invoices` sin token es el resultado esperado del smoke. |
| El login funciona pero el refresco falla | Cookie de terceros bloqueada o `SameSite`/`Secure` incompatible. Usar proxy same-origin y `COOKIE_SAME_SITE=lax`; confirmar `VITE_API_URL` con `/api/v1`. |
| 502 JSON del proxy de Pages | Backend caído, arrancando o `BACKEND_URL` incorrecto. Probar `/health` directo y revisar logs de Render; la función devuelve 502 con el mensaje de conexión. |
| Migración falla en el build de Render | `DIRECT_URL` ausente/incorrecta, base inaccesible o estado de migraciones divergente. Revisar logs, ejecutar `npx prisma migrate status` con la conexión directa y restaurar el último deploy sano si es necesario. No editar migraciones aplicadas. |
| `migrate dev` falla contra Supabase | Falta `CREATEDB`/shadow database. Generar migraciones solo contra PostgreSQL local descartable. `prisma db pull` sobre una base vacía puede devolver P4001; es esperable y no crea tablas. |
| `pg-boss` no conecta o no procesa | Revisar `DATABASE_URL`/`PG_BOSS_URL`, que apunten a la misma base y que el pooler admita el modo de conexión requerido. Si el pooler transaccional da problemas, probar una conexión de sesión/directa para `PG_BOSS_URL` sin cambiarla a otra base; confirmar compatibilidad antes de producción. |
| Frontend carga pero todas las llamadas fallan | `VITE_API_URL` incorrecta o sin `/api/v1` (el código normaliza la barra, no un puerto equivocado). El README cita 8080; usar 3000 en local. Reconstruir tras cambiar la variable. |
| Validación SFS falla en runtime | Falta Python/lxml o la ruta configurada. Instalar `scripts/m1/requirements.txt` y revisar `SUNAT_SFS_PYTHON`/timeouts. El CI sí instala lxml; confirmar el runtime real de Render. |
| Imágenes o XML/PDF bajan sin nombre | Verificar `exposedHeaders: ['Content-Disposition']` en el backend y que un proxy propio no elimine la cabecera; la Pages Function la repone. |

## 11. Datos pendientes de confirmar

| Dato | Estado | Cómo verificarlo |
|---|---|---|
| Servicio, plan, rama y auto-deploy de Render | No versionado | Panel de Render: Settings/Deploys |
| Comandos reales de build/start, versión Node y health check en Render | No versionado; este manual propone `npm ci && npm run build`, `npm run start:prod`, Node 24.24.0 y `/health` | Panel de Render; logs del último deploy |
| Presencia/valores de variables en Render y `ISSUER_CONFIG_ENCRYPTION_KEY`, `COOKIE_SAME_SITE`, `PG_BOSS_URL` | No verificable desde el repo; no leer valores en público | Panel de Render (solo revisar presencia) |
| `VITE_API_URL` efectiva del build publicado (directa o same-origin) | No verificable en el panel; el repo usa directa por defecto | Variables de entorno de Cloudflare Pages y red del navegador |
| Comando de build, rama, Node y `BACKEND_URL` reales de Cloudflare Pages | Parcialmente sugerido por `wrangler.toml`; no versionado | Panel de Cloudflare Pages y logs de build |
| DNS, proxy naranja/nube, certificado y asociación de `syncsunat.tech`/`www` | No versionado | Panel DNS/Cloudflare; `Resolve-DnsName syncsunat.tech` |
| Proveedor DNS y si Vercel sigue publicando algún dominio | No confirmado | Paneles de Cloudflare/Vercel y DNS |
| Versión real de PostgreSQL y región de Supabase | El informe afirma PostgreSQL 17; no se consultó la instancia | Panel de Supabase; `SELECT version()` en solo lectura |
| Modo de conexión al pooler, `PG_BOSS_URL` y rol de base usado por Render | No verificable | Panel de Render/Supabase y logs de conexión |
| Backups/PITR de Supabase y su retención | No hay evidencia en repos | Panel de Supabase → Backups; probar una restauración |
| Existencia y políticas del bucket `sire`, y rol de `SUPABASE_KEY` | No verificable | Panel de Supabase → Storage y API Keys |
| Estado de migraciones aplicadas en producción | El repo tiene 99; no se ejecutó `migrate status` contra Supabase | `npx prisma migrate status` con `DIRECT_URL` de solo lectura |
| Cuentas demo y si se ejecutó `seed` en el entorno publicado | No verificable | Panel/base de datos con autorización; no re-ejecutar seeds a ciegas |
| SUNAT real y SIRE real | El informe declara Beta y sin emisión real; integración SIRE real no verificada | Revisar variables/flags del backend y contrato vigente antes de habilitar |
| Rollback automático/zero-downtime | No hay configuración en repositorios | Documentación/paneles de Render y Cloudflare; prueba controlada |

## 12. Fuentes revisadas

- Backend: `README.md`, `package.json`, `.env.example`, `.nvmrc`, `prisma7.config.ts`, `prisma/README.md`, `prisma/schema/`, `prisma/migrations/` (conteo directo), `src/main.ts`, `src/appModule.ts`, `src/config/env.validation.ts`, `src/common/health/healthController.ts`, `src/common/middleware/httpsOnlyMiddleware.ts`, módulos de auth/SIRE/resiliencia, `docs/sire-security.md`, `.github/workflows/ci.yml`, `scripts/render-prisma-migrate.mjs`, `scripts/smoke-deploy.js`, `scripts/smoke-readonly.js`, `scripts/aceptacion-prod.mjs`.
- Frontend: `README.md`, `package.json`, `.nvmrc`, `.env.example`, `vite.config.ts`, `wrangler.toml`, `vercel.json`, `src/config/env.config.ts`, `src/lib/axios.ts`, `functions/api/[[catchall]].ts`, `.github/workflows/ci.yml`, `.github/workflows/lighthouse.yml`.
- Documentos: `Docs finales/Informe Final de Proyecto Integrador - SYNC-SUNAT.docx` (§4.6 y tabla de calidad), `Docs finales/Documentacion/4 - Integracion.md` y `6 - Carga.md`.
- Evidencia complementaria: `test/evidencia/portabilidad/RESUMEN_PORTABILIDAD.md`, `test/evidencia/escalabilidad-compras-ventas/CORRECCIONES.md`.

> **Discrepancias resueltas:** el README del backend sugiere `npm install` y `migrate dev --name init` contra Supabase; el procedimiento vigente es `npm ci` y, para desarrollo de migraciones, PostgreSQL local. El README del frontend cita Node 20/22 y el puerto 8080; los archivos de configuración y el backend usan Node 24 y el puerto 3000. Los conteos 91/97 de los documentos son históricos frente a las 99 migraciones actuales. Cuando un dato no pudo verificarse, quedó listado como pendiente; no debe completarse con supuestos.
