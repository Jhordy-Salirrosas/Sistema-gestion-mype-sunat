# Documento de pruebas de integración — SYNC-SUNAT

> Anexo del informe técnico. La prueba verifica la interacción real entre la
> aplicación y PostgreSQL: migraciones, restricciones, transacciones y
> repositorios. No se usan dobles.

| Campo | Valor |
|---|---|
| Tipo de prueba | Integración |
| Alcance | Base de datos, migraciones y repositorios |
| Entorno | Local — PostgreSQL 16 en contenedor (idéntico al del CI) |
| Suites | **38** en `test/integration` · **37 ejecutadas** |
| Migraciones aplicadas | **91** |
| Ejecutado por | _(completar)_ |
| Fecha de ejecución | _(completar)_ |

---

## Descripción

Se verifica que la aplicación funcione contra una base real creada desde cero y
migrada. Cada suite levanta su propia base temporal, aplica las migraciones, la
usa y la destruye al terminar, de modo que una corrida no contamina a la
siguiente.

Estas pruebas no se ejecutan contra el entorno desplegado porque crean y eliminan
bases de datos: hacerlo contra producción sería destructivo.

---

## Escenario 1 — Migraciones desde cero

**Caso de uso:** Aplicar el historial completo sobre una base vacía.
**Área:** Infraestructura de datos. **Severidad:** Alta.

### Datos de entrada

Base de datos vacía `ta13_test`.

### Entorno

Contenedor PostgreSQL en el puerto 5435. Comando: `npx prisma migrate deploy`.

### Parámetros

Las **91** migraciones del repositorio, aplicadas en orden.

### Respuesta de otros módulos

Ninguna: es la base de todo lo demás.

### Condiciones iniciales

Contenedor arriba y variables de entorno apuntando a esa base.

### Datos de salida

91 migraciones aplicadas, sin pendientes.

### Resultados entregados

_(completar: `91 migrations applied` o `No pending migrations`)_

### Estado final de las variables

Tabla `_prisma_migrations` con las 91 filas y sus checksums.

> 📷 **CAPTURA 4.1**
> _La salida de `npx prisma migrate deploy` con las migraciones aplicadas._
> Pega aquí la imagen.

---

## Escenario 2 — La conversión de roles conserva los datos

**Caso de uso:** Migrar el esquema de roles sin perder información.
**Área:** Autorización. **Severidad:** Alta.

### Datos de entrada

Base en el esquema anterior, con cinco roles y sus permisos.

### Entorno

`test/integration/auth/rolesCutover.integration.spec.ts`.

### Parámetros

La prueba compara instantáneas (checksums de filas) antes y después de la
conversión, y verifica el checksum de cada migración aplicada contra el archivo en
disco.

### Respuesta de otros módulos

La conversión debe añadir solo el menú de guía y cinco permisos; nada más cambia.

### Condiciones iniciales

Base creada desde la plantilla del esquema anterior.

### Datos de salida

Instantáneas idénticas y un fallo a mitad de la conversión revierte todo.

### Resultados entregados

Conforme: **20 de 20 pruebas** en verde en 39.9 s sobre PostgreSQL 16 local,
incluidas la preservación de las instantáneas, las compuertas de validación y la
verificación de que un fallo al final revierte el DDL y los datos.

### Estado final de las variables

Base íntegra y utilizable tras la conversión, y también tras un fallo simulado.

> 📷 **CAPTURA 4.2**
> _La suite de conversión de roles en verde (`20 passed`)._
> Pega aquí la imagen.

---

## Escenario 3 — Notas de saldo por HTTP

**Caso de uso:** Consultar notas y saldos con el servidor compilado en ejecución.
**Área:** Facturación. **Severidad:** Media.

### Datos de entrada

Servidor compilado (`dist/`) y base de pruebas.

### Entorno

Suite de integración HTTP; el servidor se levanta en un puerto libre.

### Parámetros

Rutas de notas y saldos del módulo de facturación.

### Respuesta de otros módulos

El repositorio consulta la base real y devuelve el saldo calculado.

### Condiciones iniciales

Comprobantes y notas cargados en la base de la suite.

### Datos de salida

Respuestas HTTP con el saldo correcto.

### Resultados entregados

Conforme: **16 pruebas** en verde en 18.7 s. El servidor compilado responde las
rutas de notas con el saldo correcto, revalidando firma, XSD y XSL reales antes de
responder, y rechaza los saldos falsificados y los campos arbitrarios sin numerar.

### Estado final de las variables

Sin cambios persistentes.

> 📷 **CAPTURA 4.3**
> _La suite HTTP en verde._
> Pega aquí la imagen.

---

## Escenario 4 — Cola de salida (outbox)

**Caso de uso:** Emitir con el servicio externo caído y comprobar los reintentos.
**Área:** Resiliencia. **Severidad:** Alta.

### Datos de entrada

Emisión con el servicio externo simulado en falla.

### Entorno

Suite de integración de la cola de salida.

### Parámetros

Reintentos con retroceso exponencial; el trabajo sale de la cola al restablecerse
el servicio.

### Respuesta de otros módulos

El comprobante no se pierde; queda pendiente y se reintenta.

### Condiciones iniciales

Cola vacía y servicio externo en falla.

### Datos de salida

Trabajo encolado y, tras restablecer, procesado.

### Resultados entregados

Conforme: **3 pruebas** en verde en 5.8 s. La transacción revierte si el encolado
falla y la fila del comprobante no persiste; 10 envíos simultáneos generan 10 filas
y 10 trabajos sin duplicados; y con el servicio externo caído, 9 de 10 facturas
responden **202** (encoladas) en menos de 500 ms.

### Estado final de las variables

Cola drenada y comprobante con su estado fiscal final.

> 📷 **CAPTURA 4.4**
> _La suite de outbox en verde._
> Pega aquí la imagen.

---

## Ejecución completa

### Comandos

```powershell
# 1. Base principal y bases auxiliares que exigen algunas suites
docker run -d --name ci-pg -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=test -e POSTGRES_DB=ta13_test -p 5435:5432 postgres:16
cd "C:\Users\Oliver\Documents\Taller\Sistema-gestion-mype-sunat"

# 2. Variables de las suites
$env:TEST_DATABASE_URL              = 'postgresql://postgres:test@localhost:5435/ta13_test'
$env:ROLES_TEST_DATABASE_URL        = 'postgresql://postgres:test@localhost:5435/roles_test'
$env:M1_PARTNER_TEST_DATABASE_URL   = 'postgresql://postgres:test@localhost:5435/m1_partner'
$env:M1_AGGREGATE_TEST_DATABASE_URL = 'postgresql://postgres:test@localhost:5435/m1_aggregate'
$env:D1_TEST_DATABASE_URL           = 'postgresql://postgres:test@localhost:5435/ta13_test'
$env:RUN_D1_DB_TESTS                = '1'

# 3. Migrar cada base
foreach ($db in 'ta13_test','roles_test','m1_partner','m1_aggregate') {
  $env:DATABASE_URL = "postgresql://postgres:test@localhost:5435/$db"
  $env:DIRECT_URL   = $env:DATABASE_URL
  npx prisma migrate deploy
}

# 4. Ejecutar
npm run test:integration:db
```

> Las suites que levantan la aplicación compilada contra PostgreSQL local ya no
> necesitan `PGSSLMODE`: `test/setup.ts` fija `disable` solo durante las pruebas,
> porque el `.env` del repositorio apunta a Supabase con SSL obligatorio.

### Resultados entregados

```
Test Suites: 1 skipped, 37 passed, 37 of 38 total
Tests:       1 skipped, 232 passed, 233 total
Time:        121.433 s
```

La suite omitida es `sunatBetaConnection.integration.spec.ts`: verifica la conexión
con el servicio **SUNAT beta** y requiere credenciales reales del servicio, por lo
que no se ejecuta en el laboratorio.

> 📷 **CAPTURA 4.5**
> _Resumen final de `npm run test:integration:db` con 37 suites ejecutadas y 1 omitida._
> Pega aquí la imagen.

> 🎬 **VIDEO 4.1 (opcional)**
> _Grabación de la corrida completa en la terminal._
> Pega aquí el video.

---

## Resumen de la matriz

| N° | Caso de uso | Área | Estado | Severidad |
|---|---|---|---|---|
| — | Migraciones desde cero | Infraestructura | _(PASE / OBSERVADO)_ | Alta |
| — | Conversión de roles sin pérdida | Autorización | _(PASE / OBSERVADO)_ | Alta |
| — | Notas de saldo por HTTP | Facturación | _(PASE / OBSERVADO)_ | Media |
| — | Cola de salida con reintentos | Resiliencia | _(PASE / OBSERVADO)_ | Alta |

---

## Lista de evidencias

- [ ] Captura 4.1 — Migraciones aplicadas
- [ ] Captura 4.2 — Conversión de roles
- [ ] Captura 4.3 — Notas de saldo por HTTP
- [ ] Captura 4.4 — Cola de salida
- [ ] Captura 4.5 — Resumen de las suites ejecutadas
- [ ] Video 4.1 *(opcional)* — Corrida completa
