# Documento de pruebas End-to-End — SYNC-SUNAT

> Anexo del informe técnico. La prueba recorre el flujo completo, desde la
> pantalla hasta el efecto en otro módulo.

| Campo | Valor |
|---|---|
| Tipo de prueba | End-to-End |
| Alcance | Flujo de venta completo y flujo de compra completo |
| Entorno | Producción de pruebas — `https://syncsunat.tech` |
| Suites automatizadas | 12 en `test/e2e` (complemento opcional) |
| Ejecutado por | _(completar)_ |
| Fecha de ejecución | _(completar)_ |

---

## Descripción

Se verifica que un flujo completo del negocio termina bien de punta a punta. A
diferencia de la prueba funcional —que comprueba cada pantalla—, aquí importa el
**efecto en el módulo siguiente**: que la emisión llegue a la bandeja fiscal y que
la compra llegue al Libro Diario.

---

## Escenario 1 — De la emisión a la bandeja fiscal

**Caso de uso:** Emitir un comprobante y consultarlo con su estado fiscal.
**Área:** Facturación. **Severidad:** Alta.

### Datos de entrada

Sesión `facturador@mype.pe` · factura tipo 01, serie F001 · cliente RUC
**20481234566** · 1 unidad.

### Entorno

Navegador en `https://syncsunat.tech`. Backend en Render, base en Supabase.

### Parámetros

Período 2026-11. Estado esperado del comprobante tras la sincronización: en cola
y luego aceptado.

### Respuesta de otros módulos

La emisión encola el envío, y la bandeja muestra el estado que devuelve el
servicio externo.

### Condiciones iniciales

Emisor configurado; serie activa; sesión válida.

### Datos de salida

Comprobante en la bandeja con estado fiscal y XML disponible.

### Resultados entregados

_(completar: número de comprobante y estado observado)_

### Estado final de las variables

Correlativo incrementado; comprobante accesible desde la bandeja.

> 📷 **CAPTURA 3.1**
> _Detalle del comprobante en la bandeja: serie-correlativo, estado y acción de
> descarga._
> Pega aquí la imagen.

> 🎬 **VIDEO 3.1**
> _Grabación del recorrido: emitir → ir a la bandeja → abrir el comprobante →
> descargar el XML._
> Pega aquí el video. Es la evidencia más elocuente de este escenario.

---

## Escenario 2 — De la compra al asiento contable

**Caso de uso:** Registrar una compra y comprobar su propagación a contabilidad.
**Área:** Compras y Contabilidad. **Severidad:** Alta.

### Datos de entrada

Sesión `contador@mype.pe` · proveedor RUC **20481234566** · comprobante
**F001-1234** · total **S/ 1 180.00**.

### Entorno

Módulos de Compras y de Contabilidad, misma sesión.

### Parámetros

Base S/ 1 000.00 · IGV S/ 180.00 · moneda PEN.

### Respuesta de otros módulos

Compras crea la cuenta por pagar y genera el asiento en el Libro Diario del
período.

### Condiciones iniciales

Proveedor registrado; período 2026-11 abierto.

### Datos de salida

Compra registrada · saldo del proveedor actualizado · asiento con Debe y Haber
iguales.

### Resultados entregados

_(completar: ¿aparece el asiento? ¿cuadra?)_

### Estado final de las variables

Saldo del proveedor incrementado; asiento registrado en el período.

> 📷 **CAPTURA 3.2**
> _El asiento de la compra en el Libro Diario, con Debe y Haber iguales._
> Pega aquí la imagen. Es el paso que convierte el registro en prueba E2E.

> 📷 **CAPTURA 3.3**
> _El estado de cuenta del proveedor con el saldo actualizado._
> Pega aquí la imagen.

> 🎬 **VIDEO 3.2**
> _Grabación del recorrido: registrar la compra → abrir el asiento → volver al
> saldo del proveedor._
> Pega aquí el video.

---

## Complemento — Suites automatizadas de E2E

Existe una batería automatizada que recorre doce flujos completos contra una base
real: alta de usuario, emisión y consulta, configuración del emisor, SIRE y
aduanas, entre otros.

### Entorno

Local, con PostgreSQL en `localhost:5435` y las variables
`TEST_DATABASE_URL` y `DIRECT_URL` apuntando a `ta13_test`.

### Comando

```powershell
npm run test:e2e
```

### Resultados entregados

_(completar: `Test Suites: 12 passed`)_

> 📷 **CAPTURA 3.4**
> _La salida de `npm run test:e2e` con las 12 suites en verde._
> Pega aquí la imagen. Es opcional si ya tienes los videos de los dos flujos.

---

## Resumen de la matriz

| N° | Caso de uso | Área | Estado | Severidad |
|---|---|---|---|---|
| 3.1 | Emisión → bandeja fiscal | Facturación | _(PASE / OBSERVADO)_ | Alta |
| 5.1 | Compra → asiento contable | Compras y Contabilidad | _(PASE / OBSERVADO)_ | Alta |
| — | Suites automatizadas E2E | Varias | _(PASE / OBSERVADO)_ | Media |

---

## Lista de evidencias

- [ ] Captura 3.1 — Comprobante en la bandeja
- [ ] Video 3.1 — Recorrido de emisión a descarga
- [ ] Captura 3.2 — Asiento de la compra
- [ ] Captura 3.3 — Saldo del proveedor
- [ ] Video 3.2 — Recorrido de compra a asiento
- [ ] Captura 3.4 — Suites E2E *(opcional)*
