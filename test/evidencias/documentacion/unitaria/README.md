# Documento de pruebas unitarias — SYNC-SUNAT

> Anexo del informe técnico. Cada escenario de este documento se ejecuta con un
> comando que está escrito aquí mismo: no hay que adivinar qué correr para
> obtener la captura.
>
> Las pruebas de cortocircuito y de cola pertenecen al documento de **Carga y
> resiliencia**; aquí solo se prueba la unidad de código.

| Campo | Valor |
|---|---|
| Tipo de prueba | Unitaria |
| Alcance | Todos los módulos del backend |
| Entorno | Local — Jest con módulos ESM |
| Archivos de prueba | **447** en `test/unit` |
| Umbral exigido | 80 % en sentencias, ramas, funciones y líneas |
| Ejecutado por | _(completar)_ |
| Fecha de ejecución | _(completar)_ |

---

## Descripción

Se verifica el comportamiento de cada unidad de código de forma aislada:
casos de uso, reglas de cálculo y servicios. La base de datos y los servicios
externos se sustituyen por dobles, de modo que un fallo se localice en la pieza
que lo produce.

**Todos los comandos se ejecutan desde la carpeta del backend:**

```powershell
cd "C:\Users\Oliver\Documents\Taller\Sistema-gestion-mype-sunat"
```

---

## Escenario 1 — Inicio de sesión con credenciales válidas

**Caso de uso:** El caso de uso de login autentica y devuelve la sesión.
**Área:** Autenticación. **Severidad:** Alta.

### Datos de Entrada

Usuario activo en el repositorio simulado, con contraseña que corresponde al hash.

### Entorno

`test/unit/auth/loginUseCase.spec.ts` — repositorio, hasher y emisor de tokens
sustituidos por dobles.

### Parámetros

```powershell
npm test -- test/unit/auth/loginUseCase.spec.ts -t "debería autenticar correctamente con credenciales válidas"
```

### Respuesta de otros módulos

El repositorio devuelve el usuario y el hasher confirma la contraseña. No hay base
de datos real.

### Condiciones iniciales

Ninguna: la suite construye sus propios dobles.

### Datos de Salida

```
Tests: 4 skipped, 1 passed, 5 total
```

### Resultados entregados

_(completar: pegar el resultado observado)_

### Estado final de las variables

Sin estado persistente; el token emitido es simulado.

> 📷 **CAPTURA 2.1**
> _La terminal con `1 passed` y el nombre de la prueba ejecutada._
> Pega aquí la imagen.

---

## Escenario 2 — Usuario inactivo rechazado con mensaje genérico

**Caso de uso:** Un usuario desactivado no puede iniciar sesión, y el mensaje no
revela su estado.
**Área:** Autenticación. **Severidad:** Alta.

### Datos de Entrada

Usuario existente pero inactivo, con contraseña correcta.

### Entorno

El mismo archivo de la suite de login.

### Parámetros

```powershell
npm test -- test/unit/auth/loginUseCase.spec.ts -t "rechaza a un usuario inactivo con el mensaje genérico de credenciales"
```

### Respuesta de otros módulos

El repositorio devuelve el usuario con su marca de inactividad.

### Condiciones iniciales

Ninguna.

### Datos de Salida

Excepción de credenciales con el mismo mensaje que un usuario inexistente.

### Resultados entregados

Conforme: la prueba `rechaza a un usuario inactivo con el mensaje genérico de
credenciales` pasa (`1 passed, 4 skipped`, 0.746 s). El caso de uso devuelve el
mensaje genérico sin revelar que la cuenta está desactivada.

> Este escenario es el que demuestra que el sistema **no distingue** entre
> «usuario que no existe» y «usuario desactivado», que es lo que exige la prueba
> de caja negra del escenario 2 del otro documento.

### Estado final de las variables

Sin token emitido.

> 📷 **CAPTURA 2.2**
> _La prueba del usuario inactivo en verde, con su nombre visible._
> Pega aquí la imagen.

---

## Escenario 3 — Importes persistidos sin recalcular

**Caso de uso:** Al proyectar un comprobante ya emitido, el monto guardado se
respeta y no se recalcula.
**Área:** Facturación. **Severidad:** Media.

### Datos de Entrada

Comprobante con monto persistido, detracción y retención ya calculadas.

### Entorno

`test/unit/invoices/m1-pulido6b-importes.spec.ts`.

### Parámetros

```powershell
npm test -- test/unit/invoices/m1-pulido6b-importes.spec.ts -t "proyecta el monto persistido, sin recalcular 009 ni retención"
```

### Respuesta de otros módulos

Ninguna: la unidad recibe el objeto ya armado.

### Condiciones iniciales

Ninguna.

### Datos de Salida

El importe proyectado es idéntico al persistido, incluido el caso de cero.

### Resultados entregados

_(completar)_

### Estado final de las variables

Sin estado persistente.

> 📷 **CAPTURA 2.3**
> _La prueba de importes en verde._
> Pega aquí la imagen.

---

## Ejecución completa de la suite

**Comando**

```powershell
npm test
```

**Duración aproximada:** 5 minutos.

**Resultado esperado:** todas las suites en verde.

```
Test Suites: ____ passed, ____ total
Tests:       ____ passed, ____ total
```

**Si guardas la salida a archivo** (recomendado, para adjuntarla en digital):

```powershell
npm test *> "C:\Users\Oliver\Documents\Taller\Docs finales\Evidencias\05-unitarias\jest.txt"
```

> 📷 **CAPTURA 2.4**
> _El resumen final de `npm test` con suites y pruebas en verde._
> Pega aquí la imagen.

> 🎬 **VIDEO 2.1 (opcional)**
> _Los primeros segundos de la corrida y el resumen final._
> Pega aquí el video.

---

## Cobertura

**Comando**

```powershell
npm run test:cov
```

El proyecto exige **80 %** en las cuatro métricas; por debajo de eso el comando
termina con error y no puede presentarse como aprobado.

| Métrica | Umbral | Obtenido |
|---|---|---|
| Sentencias | 80 % | _(completar)_ |
| Ramas | 80 % | _(completar)_ |
| Funciones | 80 % | _(completar)_ |
| Líneas | 80 % | _(completar)_ |

> 📷 **CAPTURA 2.5**
> _La tabla de cobertura con los cuatro totales._
> Pega aquí la imagen.

---

## Resumen de la matriz

| Escenario | Archivo de prueba | Estado | Severidad |
|---|---|---|---|
| Login con credenciales válidas | `auth/loginUseCase.spec.ts` | _(PASE / OBSERVADO)_ | Alta |
| Usuario inactivo rechazado | `auth/loginUseCase.spec.ts` | _(PASE / OBSERVADO)_ | Alta |
| Importes persistidos sin recalcular | `invoices/m1-pulido6b-importes.spec.ts` | _(PASE / OBSERVADO)_ | Media |
| Suite completa | `test/unit` | _(PASE / OBSERVADO)_ | Alta |
| Cobertura | `npm run test:cov` | _(PASE / OBSERVADO)_ | Media |

---

## Lista de evidencias

- [ ] Captura 2.1 — Login con credenciales válidas
- [ ] Captura 2.2 — Usuario inactivo rechazado
- [ ] Captura 2.3 — Importes persistidos
- [ ] Captura 2.4 — Resumen de `npm test`
- [ ] Captura 2.5 — Reporte de cobertura
- [ ] Video 2.1 *(opcional)* — Corrida completa
- [ ] Archivo `jest.txt` con la salida completa
