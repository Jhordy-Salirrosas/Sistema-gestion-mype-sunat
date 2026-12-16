# Documento de pruebas de caja negra — SYNC-SUNAT

> Anexo del informe técnico. Se prueba el sistema desde fuera, sin conocer su
> implementación: se introducen entradas y se observa la respuesta. Lo que se
> busca no es que funcione, sino que **falle bien**.

| Campo | Valor |
|---|---|
| Tipo de prueba | Caja negra |
| Alcance | Autenticación, autorización, ventas y compras |
| Entorno | Producción de pruebas — `https://syncsunat.tech` |
| Ejecutado por | _(completar)_ |
| Fecha de ejecución | _(completar)_ |

---

## Descripción

Se cubren las interfaces, la respuesta a entradas inválidas y la secuencia de
mensajes. Ninguna prueba mira el código: se observa únicamente lo que el sistema
devuelve.

Criterio de aceptación común: **el sistema rechaza, informa sin revelar
información interna y no deja datos a medias**.

---

## Escenario 1 — Correo con formato inválido

**Caso de uso:** Iniciar sesión con un correo que no tiene forma de correo.
**Área:** Autenticación. **Severidad:** Media.

### Datos de Entrada

Correo `usuario-sin-arroba` · contraseña cualquiera.

### Entorno

Pantalla de acceso de `https://syncsunat.tech/login`.

### Parámetros

Validación de formato en el cliente antes de enviar la petición.

### Respuesta de otros módulos

No se llama al backend; la validación ocurre en el formulario.

### Condiciones iniciales

Ninguna.

### Datos de Salida

Aviso de correo inválido; sin petición HTTP.

### Resultados entregados

Conforme: el formulario marca el correo como inválido y no envía la petición.
Verificado también en la API: un correo mal formado devuelve **400** con el
detalle de validación.

### Estado final de las variables

Sin sesión creada; sin token emitido.

> 📷 **CAPTURA 5.1**
> _El formulario con el mensaje de validación del correo._
> Pega aquí la imagen. Debe verse el mensaje, no solo el campo escrito.

> 📷 **CAPTURA 5.1b**
> _DevTools → Network sin petición de login (la validación evitó el envío)._
> Pega aquí la imagen. *(opcional, pero es la que demuestra que no viajó nada)*

---

## Escenario 2 — Contraseña incorrecta

**Caso de uso:** Iniciar sesión con correo existente y contraseña errónea.
**Área:** Autenticación. **Severidad:** Alta.

### Datos de Entrada

Correo `admin@mype.pe` · contraseña `Incorrecta123`.

### Entorno

Pantalla de acceso. La API responde por HTTPS.

### Parámetros

Comparación contra el hash almacenado (scrypt).

### Respuesta de otros módulos

El servicio de sesión no emite token.

### Condiciones iniciales

Usuario activo.

### Datos de Salida

Mensaje genérico de credenciales.

### Resultados entregados

Conforme: **401** con el mensaje «Credenciales de acceso incorrectas», sin
distinguir entre correo inexistente y contraseña equivocada.

### Estado final de las variables

Sin sesión; sin cookie de refresco.

> 📷 **CAPTURA 5.2**
> _El mensaje genérico de credenciales._
> Pega aquí la imagen.

---

## Escenario 3 — Contraseña demasiado corta

**Caso de uso:** Iniciar sesión con una contraseña de cuatro caracteres.
**Área:** Autenticación. **Severidad:** Media.

### Datos de Entrada

Correo `admin@mype.pe` · contraseña `1234`.

### Entorno

Pantalla de acceso.

### Parámetros

La política de contraseñas aplica al registro y al cambio, no al inicio de sesión:
solo se exige que no esté vacía.

### Respuesta de otros módulos

Se intenta comparar el hash, no se rechaza por longitud.

### Condiciones iniciales

Usuario activo.

### Datos de Salida

Mensaje de credenciales, **no** un aviso de longitud.

### Resultados entregados

Conforme: **401** de credenciales. Antes de la corrección D-02 se devolvía **400**
por «mínimo 8 caracteres», que es exactamente el defecto que esta prueba vigila.

### Estado final de las variables

Sin sesión.

> 📷 **CAPTURA 5.3**
> _El login con `1234` mostrando el mensaje de credenciales y no el de longitud._
> Pega aquí la imagen.

---

## Escenario 4 — RUC del receptor inválido

**Caso de uso:** Emitir una factura con un RUC de receptor mal formado.
**Área:** Facturación. **Severidad:** Alta.

### Datos de Entrada

Sesión `facturador@mype.pe` · factura tipo 01 · RUC de receptor **1234567890**
(10 dígitos).

### Entorno

*Facturación › Emitir comprobante*.

### Parámetros

El RUC debe tener 11 dígitos y superar la validación de dígito verificador.

### Respuesta de otros módulos

No se persiste comprobante ni se encola envío.

### Condiciones iniciales

Formulario de emisión abierto.

### Datos de Salida

Mensaje de validación del documento del receptor.

### Resultados entregados

_(completar: mensaje exacto observado)_

### Estado final de las variables

Correlativo **no** consumido; bandeja sin el comprobante.

> 📷 **CAPTURA 5.4**
> _El mensaje de validación del RUC._
> Pega aquí la imagen.

> 📷 **CAPTURA 5.4b**
> _La bandeja después del intento, sin el comprobante._
> Pega aquí la imagen. Un rechazo que igual crea el dato es peor que un error.

---

## Escenario 5 — Rol sin permiso

**Caso de uso:** Un rol de facturación intenta cambiar la configuración del emisor.
**Área:** Autorización. **Severidad:** Alta.

### Datos de Entrada

Sesión `facturador@mype.pe` (rol OPERADOR_FACTURACION) · intención de guardar un
cambio en *Facturación › Configuración*.

### Entorno

Módulo de configuración del emisor.

### Parámetros

El cambio requiere rol ADMIN.

### Respuesta de otros módulos

El guard de permisos rechaza la operación.

### Condiciones iniciales

Sesión válida con rol sin privilegios de administración.

### Datos de Salida

Respuesta **403** con el mensaje «Solo el administrador puede gestionar permisos».

### Resultados entregados

Conforme: **403** verificado contra la API. La configuración no cambia.

### Estado final de las variables

Sin cambios en la configuración del emisor.

> 📷 **CAPTURA 5.5**
> _El bloqueo al facturador en la pantalla de configuración._
> Pega aquí la imagen. Si el módulo no aparece en el menú, captura el menú.

---

## Escenario 6 — RUC del proveedor inválido

**Caso de uso:** Registrar una compra con un RUC de proveedor mal formado.
**Área:** Compras. **Severidad:** Media.

### Datos de Entrada

Sesión `contador@mype.pe` · compra con un RUC de proveedor inválido.

### Entorno

*Compras › Registro*.

### Parámetros

Mismo validador de RUC que en ventas.

### Respuesta de otros módulos

No se crea la compra ni su cuenta por pagar.

### Condiciones iniciales

Formulario de compra abierto.

### Datos de Salida

Rechazo con mensaje de validación.

### Resultados entregados

_(completar: mensaje exacto observado)_

### Estado final de las variables

Compra **no** registrada; saldo del proveedor intacto.

> 📷 **CAPTURA 5.6**
> _El mensaje de rechazo del RUC del proveedor._
> Pega aquí la imagen.

> 📷 **CAPTURA 5.6b**
> _La lista de compras sin el registro fallido._
> Pega aquí la imagen.

---

## Resumen de la matriz

| N° | Caso de uso | Área | Estado | Severidad |
|---|---|---|---|---|
| 1.3 | Correo con formato inválido | Autenticación | PASE | Media |
| 1.2 | Contraseña incorrecta | Autenticación | PASE | Alta |
| 1.4 | Contraseña demasiado corta | Autenticación | PASE | Media |
| 3.2 | RUC del receptor inválido | Facturación | _(PASE / OBSERVADO)_ | Alta |
| 2.2 | Rol sin permiso | Autorización | PASE | Alta |
| 5.2 | RUC del proveedor inválido | Compras | _(PASE / OBSERVADO)_ | Media |

---

## Lista de evidencias

- [ ] Captura 5.1 — Correo inválido
- [ ] Captura 5.1b — Sin petición enviada *(opcional)*
- [ ] Captura 5.2 — Credenciales incorrectas
- [ ] Captura 5.3 — Contraseña corta
- [ ] Captura 5.4 — RUC del receptor inválido
- [ ] Captura 5.4b — Bandeja sin el comprobante
- [ ] Captura 5.5 — Rol sin permiso
- [ ] Captura 5.6 — RUC del proveedor inválido
- [ ] Captura 5.6b — Compras sin el registro fallido
