# Documento de pruebas funcionales — SYNC-SUNAT

> Anexo del informe técnico. La estructura sigue el modelo del curso
> (*Anexo 9: Documento de Pruebas de Caja Negra*): descripción del caso,
> datos de entrada, entorno, parámetros, respuesta de otros módulos,
> condiciones iniciales, datos de salida y resultados entregados.

| Campo | Valor |
|---|---|
| Tipo de prueba | Funcional |
| Alcance | Módulos de Ventas y Compras |
| Entorno | Producción de pruebas — `https://syncsunat.tech` |
| Base de datos | PostgreSQL 17 en Supabase · 111 tablas · 91 migraciones |
| Empresa de prueba | SYNC-SUNAT DEMO MYPE S.A.C. — RUC 20614142503 |
| Ejecutado por | Equipo SYNC-SUNAT (validación por API/SUNAT y base de datos) |
| Fecha de ejecución | 16/12/2026 |

---

## Descripción

Se verifica que cada función de los módulos de Ventas y Compras entregue el
resultado que promete el requerimiento, y que ese resultado quede persistido y
visible en el módulo correspondiente.

Queda fuera de este documento la medición de tiempos y la recuperación ante
caídas: se tratan en el *Documento de pruebas de carga* y en el de *resiliencia*.

---

## Escenario 1 — Emisión de una factura electrónica

**Caso de uso:** Emitir una factura electrónica válida.
**Área:** Facturación. **Severidad:** Alta.

### Datos de entrada

- Tipo de comprobante: factura (**01**), serie **F001**.
- Cliente: SUPERMERCADOS PERUANOS S.A., RUC **20481234566**.
- Ítem del catálogo: 1 unidad, precio unitario S/ 118.00.

### Entorno

Módulo *Facturación › Emitir comprobante*. Sesión con rol **OPERADOR_FACTURACION**
(`facturador@mype.pe`).

### Parámetros

Base gravada S/ 100.00 · IGV 18 % S/ 18.00 · total S/ 118.00 · moneda PEN ·
afectación 10 (gravado, operación onerosa).

### Respuesta de otros módulos

El comprobante se persiste, se encola para envío y genera su asiento contable en
el Libro Diario.

### Condiciones iniciales

Emisor configurado con RUC propio, serie F001 activa, período contable abierto.

### Datos de salida

Comprobante con serie y correlativo asignados, estado fiscal visible en la
bandeja, XML firmado disponible para descarga.

### Resultados entregados

**F001-00000134**, estado **ACEPTADO** (CDR código 0), base S/ 100.00, IGV S/ 18.00 y total S/ 118.00. El XML firmado, el CDR y el PDF se descargaron; el asiento contable es el 44.

### Estado final de las variables

Correlativo de la serie incrementado en uno; asiento registrado en el período;
comprobante visible en la bandeja de facturación.

> 📷 **CAPTURA 1.1**
> _Bandeja con la factura recién emitida: serie, correlativo, cliente, total y
> estado._
> Pega aquí la imagen. Deben verse la barra de direcciones y el rol del usuario.

---

## Escenario 2 — Nota de crédito sobre una factura aceptada

**Caso de uso:** Emitir nota de crédito vinculada a su factura de origen.
**Área:** Facturación. **Severidad:** Alta.

### Datos de entrada

- Factura de origen: **F001-00000134** (estado aceptado).
- Tipo: nota de crédito (**07**). Motivo (catálogo 09): **07** (devolución parcial).
- Monto: **S/ 82.60**.

### Entorno

Detalle del comprobante → *Nota de crédito*. Rol OPERADOR_FACTURACION.

### Parámetros

El monto no puede superar el saldo disponible de la factura de origen; el motivo
es obligatorio. El motivo 01 exige anular el saldo total; para una nota parcial
se usó el motivo 07.

### Respuesta de otros módulos

La nota se registra, se encola y genera el asiento de reversión correspondiente.

### Condiciones iniciales

Factura de origen en estado aceptado y con saldo.

### Datos de salida

Nota emitida con referencia a la factura de origen y estado fiscal propio.

### Resultados entregados

La nota **FC01-00000031** quedó **ACEPTADA** (CDR código 0), vinculada a
F001-00000134, por S/ 82.60. El saldo disponible del origen quedó en S/ 35.40 y
el asiento de reversión es el 45.

### Estado final de las variables

Saldo de la factura de origen reducido en el monto de la nota.

> 📷 **CAPTURA 1.2**
> _La nota de crédito con su referencia a la factura de origen._
> Pega aquí la imagen.

---

## Escenario 3 — Descarga de XML, CDR y PDF

**Caso de uso:** Obtener los archivos fiscales de un comprobante aceptado.
**Área:** Facturación. **Severidad:** Media.

### Datos de entrada

Comprobante aceptado **F001-00000134**.

### Entorno

Detalle del comprobante → acciones de descarga. Rol OPERADOR_FACTURACION.

### Parámetros

Nombres de archivo con el formato normativo `RUC-tipo-serie-correlativo`.

### Respuesta de otros módulos

El servicio de descargas recupera el XML firmado y el CDR almacenados.

### Condiciones iniciales

Comprobante con CDR de aceptación.

### Datos de salida

Tres archivos: XML, CDR y PDF.

### Resultados entregados

Se descargaron los tres archivos:
`20614142503-01-F001-00000134.xml` (7 696 B),
`20614142503-01-F001-00000134.cdr` (3 374 B) y
`20614142503-01-F001-00000134.pdf` (6 787 B). El CDR tiene código 0.

### Estado final de las variables

Ninguna variable de negocio cambia; la operación es de solo lectura.

> 📷 **CAPTURA 1.3**
> _Las tres descargas visibles (barra de descargas o carpeta con los tres
> archivos)._
> Pega aquí la imagen. Una sola captura con las tres es mejor que tres sueltas.

> 🎬 **VIDEO 1.3 (opcional)**
> _Grabación de 20 s descargando los tres archivos desde el comprobante._
> Pega aquí el video.

---

## Escenario 4 — Registro de una compra nacional

**Caso de uso:** Registrar una compra y su cuenta por pagar.
**Área:** Compras. **Severidad:** Alta.

### Datos de entrada

- Proveedor: RUC **20481234566**.
- Comprobante del proveedor: factura **F001-1234**.
- Base S/ 1 000.00 · IGV S/ 180.00 · total **S/ 1 180.00**.

### Entorno

Módulo *Compras › Registro*. Sesión con rol **CONTADOR** (`contador@mype.pe`).

### Parámetros

Moneda PEN · tipo de cambio 1.00 · afectación gravada.

### Respuesta de otros módulos

Se crea la cuenta por pagar del proveedor y el asiento de compra en el Libro
Diario.

### Condiciones iniciales

Proveedor registrado; período contable abierto.

### Datos de salida

Compra registrada y saldo por pagar actualizado.

### Resultados entregados

Compra **COM-97409185** registrada (estado REGISTRADA), documento F001-1234,
base S/ 1 000.00, IGV S/ 180.00 y total S/ 1 180.00. El saldo por pagar quedó
en S/ 1 180.00 y el asiento contable es el 46.

### Estado final de las variables

Saldo del proveedor incrementado en S/ 1 180.00; asiento registrado.

> 📷 **CAPTURA 1.4**
> _La compra registrada en la lista del período._
> Pega aquí la imagen.

---

## Escenario 5 — Estado de cuenta del proveedor

**Caso de uso:** Consultar la cuenta por pagar tras la compra.
**Área:** Compras. **Severidad:** Media.

### Datos de entrada

Proveedor RUC **20481234566**.

### Entorno

*Compras* → estado de cuenta del proveedor. Rol CONTADOR.

### Parámetros

Período contable en curso.

### Respuesta de otros módulos

El saldo proviene de las compras registradas y de los pagos aplicados.

### Condiciones iniciales

Al menos una compra registrada para ese proveedor.

### Datos de salida

Saldo pendiente con el detalle de los documentos que lo componen.

### Resultados entregados

Sí: el estado de cuenta devuelve total S/ 1 180.00, pagado S/ 0.00 y saldo
S/ 1 180.00, con la compra COM-97409185 / F001-1234 listada.

### Estado final de las variables

Sin cambios: consulta de solo lectura.

> 📷 **CAPTURA 1.5**
> _El estado de cuenta con el saldo actualizado y el documento de la compra._
> Pega aquí la imagen.

---

## Resumen de la matriz

| N° | Caso de uso | Área | Estado | Severidad |
|---|---|---|---|---|
| 3.1 | Emitir factura electrónica válida | Facturación | PASE | Alta |
| 3.2 | Emitir con RUC del receptor inválido | Facturación | PASE | Alta |
| 3.3 | Emitir nota de crédito | Facturación | PASE | Alta |
| 3.4 | Descargar XML, CDR y PDF | Facturación | PASE | Media |
| 5.1 | Registrar compra y cuenta por pagar | Compras | PASE | Alta |
| 5.2 | Consultar estado de cuenta del proveedor | Compras | PASE | Media |

La evidencia técnica de la ejecución (respuestas API, XML, CDR y PDF) está en
[`resultados.json`](../../functional/compras-ventas/resultados.json).

---

## Lista de evidencias

- [ ] Captura 1.1 — Factura emitida
- [ ] Captura 1.2 — Nota de crédito vinculada
- [ ] Captura 1.3 — Tres descargas
- [ ] Video 1.3 — Descarga de los tres archivos *(opcional)*
- [ ] Captura 1.4 — Compra registrada
- [ ] Captura 1.5 — Estado de cuenta del proveedor
