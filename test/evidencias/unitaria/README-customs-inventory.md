# Evidencias de Pruebas Unitarias Backend — Importaciones (`customs`) e Inventario / Kardex (`inventory`)

* **Total verificado:** 25 suites (`14` en `test/unit/customs` + `11` en `test/unit/inventory`) / 62 escenarios ejecutados al 100% de éxito.
* **Carpeta de logs reales:** [logs-customs-inventory](./logs-customs-inventory/)
* **Reportes JSON por módulo:** [json/customs.json](./json/customs.json) · [json/inventory.json](./json/inventory.json)
* **Comando global:**
  ```powershell
  npm test -- test/unit/customs test/unit/inventory
  ```

---

## 1. Módulo de Importaciones (`test/unit/customs`)

### CP-IMP-01 — Proveedores del Exterior
* **Caso de Uso:** `CU-IMP-01`: Gestionar Proveedores del Exterior
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-01` (`CP-IMP-01-01`, `CP-IMP-01-02`, `CP-IMP-01-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-01.proveedores-exterior.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-01-01`):* Registro, listado y actualización de un proveedor internacional con país ISO y datos bancarios receptores.
  * *Escenario Alternativo (`CP-IMP-01-02`):* Eliminación controlada de un proveedor que pertenece a la empresa autenticada.
  * *Escenario de Error (`CP-IMP-01-03`):* Bloqueo por Tax ID duplicado (`409 Conflict`), acceso a registro de otra empresa (`404 Not Found`) y consulta sin `companyId`.
* **Descripción:** Valida la gestión multempresa de proveedores del exterior en `ForeignSupplierService` y `ForeignSupplierController`, asegurando integridad de país/banco y aislamiento por empresa.
* **Workflow (Pasos):**
  1. Configurar mocks de Prisma para `foreignSupplier`, `businessPartner` y cuentas bancarias.
  2. Ejecutar `controller.create` con país `cn` y cuenta bancaria, seguido de `controller.list`.
  3. Ejecutar `service.remove` sobre un registro propio de la empresa.
  4. Simular error único `P2002`, ID inexistente en `update` y llamada `controller.list(undefined)`.
* **Resultado esperado:** Normaliza `country_code: 'CN'`, registra datos bancarios, permite eliminar registros propios y lanza `ConflictException`, `NotFoundException` y error de empresa obligatoria según corresponda.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-01.proveedores-exterior.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-01.log](./logs-customs-inventory/CP-IMP-01.log)

---

### CP-IMP-02 — Cotizaciones y Proformas (RFQ)
* **Caso de Uso:** `CU-IMP-02`: Gestionar Cotizaciones y Proformas (RFQ)
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-02` (`CP-IMP-02-01`, `CP-IMP-02-02`, `CP-IMP-02-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-02.cotizaciones-proformas.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-02-01`):* Creación de una mesa de negociación RFQ (`COT-2026-0001`) y filtrado por estado y término de búsqueda.
  * *Escenario Alternativo (`CP-IMP-02-02`):* Registro de una proforma de proveedor calculando automáticamente el total FOB y el CIF estimado desde sus ítems.
  * *Escenario de Error (`CP-IMP-02-03`):* Rechazo al registrar proforma en cotización inexistente (`404`), ya adjudicada (`400`), duplicada (`409`) o sin `companyId` (`401`).
* **Descripción:** Verifica las reglas de creación de mesas RFQ, cálculo de totales en proformas competidoras y restricciones de estado y unicidad en `ImportQuotationService` y `ImportQuotationController`.
* **Workflow (Pasos):**
  1. Simular tablas `importQuotation` e `importProforma` en Prisma.
  2. Invocar `controller.createQuotation` y luego `service.listQuotations` con filtros `status` y `search`.
  3. Invocar `service.addProforma` enviando 2 ítems, flete (`1200`) y seguro (`300`).
  4. Probar escenarios negativos: cotización nula, estado `ADJUDICADA`, número de proforma duplicado y `listQuotations(undefined)`.
* **Resultado esperado:** Genera `COT-2026-0001`, calcula `total_fob = 1200` y `total_cif = 2700`, y rechaza con `NotFoundException`, `BadRequestException`, estado `409` y `UnauthorizedException`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-02.cotizaciones-proformas.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-02.log](./logs-customs-inventory/CP-IMP-02.log)

---

### CP-IMP-03 — Adjudicar Proforma Ganadora
* **Caso de Uso:** `CU-IMP-03`: Adjudicar Proforma Ganadora
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-03` (`CP-IMP-03-01`, `CP-IMP-03-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-03.adjudicar-proforma.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-03-01`):* Selección transaccional de la proforma ganadora, descarte de ofertas competidoras y habilitación para registro de OC en Apartado 2.
  * *Escenario de Error (`CP-IMP-03-02`):* Rechazo de adjudicación cuando la cotización no existe o ya fue adjudicada previamente.
* **Descripción:** Valida la transacción atómica de adjudicación en `ImportQuotationService.awardProforma` y la transición de estados de las proformas.
* **Workflow (Pasos):**
  1. Simular cotización `EN_NEGOCIACION` con proforma ganadora y competidora.
  2. Ejecutar `service.awardProforma` indicando motivo de elección.
  3. Probar la misma llamada con cotización inexistente y con cotización en estado `ADJUDICADA`.
* **Resultado esperado:** Marca la ganadora como `GANADORA`, la competidora como `DESCARTADA_EN_CARTERA`, retorna `pendingOrderRegistration: true` y lanza `NotFoundException` / `ConflictException` en errores.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-03.adjudicar-proforma.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-03.log](./logs-customs-inventory/CP-IMP-03.log)

---

### CP-IMP-04 — Orden de Importación
* **Caso de Uso:** `CU-IMP-04`: Gestionar Orden de Importación
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-04` (`CP-IMP-04-01`, `CP-IMP-04-02`, `CP-IMP-04-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-04.orden-importacion.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-04-01`):* Emisión de OC internacional en estado inicial `PENDIENTE_COMPRA` con cálculo de FOB y CIF estimado.
  * *Escenario Alternativo (`CP-IMP-04-02`):* Registro de documento de respaldo en etapa válida generando hash SHA-256 verificable.
  * *Escenario de Error (`CP-IMP-04-03`):* Bloqueo de carga documental mientras la OC está en `PENDIENTE_COMPRA`, fuera de secuencia de etapa o sin `companyId`.
* **Descripción:** Valida el ciclo documental y secuencial de las órdenes de importación en `ImportOrderService` y `ImportOrderController`.
* **Workflow (Pasos):**
  1. Ejecutar `controller.createOrder` con 2 ítems, flete y seguro.
  2. Simular OC `APROBADA` con expediente y adjuntar documento `BL_GUIA_AEREA` mediante `service.addDocument`.
  3. Intentar adjuntar documentos en estado `PENDIENTE_COMPRA`, en etapa 3 sin expediente, y llamar `controller.listOrders(undefined)`.
* **Resultado esperado:** Emite `OC-2026-0001` (`totalFob: 17000`, `totalCif: 19500`, `PENDIENTE_COMPRA`), genera `fileHash` de 64 caracteres y bloquea con `BadRequestException` / `UnauthorizedException`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-04.orden-importacion.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-04.log](./logs-customs-inventory/CP-IMP-04.log)

---

### CP-IMP-05 — Generar Expediente Aduanero
* **Caso de Uso:** `CU-IMP-05`: Generar Expediente Aduanero
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-05` (`CP-IMP-05-01`, `CP-IMP-05-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-05.generar-expediente.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-05-01`):* Apertura de expediente aduanero único y registro automático del hito inicial `CREACION_EXPEDIENTE`.
  * *Escenario de Error (`CP-IMP-05-02`):* Rechazo por número de expediente duplicado (`409 Conflict`) o petición sin `companyId` (`401 Unauthorized`).
* **Descripción:** Verifica `CreateShipmentUseCase` y `CustomsShipmentController` durante la creación de expedientes de importación.
* **Workflow (Pasos):**
  1. Simular repositorio sin expediente previo y ejecutar `controller.createShipment`.
  2. Simular expediente existente en `findShipmentByNumber` y ejecutar `useCase.execute`.
  3. Invocar `controller.createShipment` con `companyId = undefined`.
* **Resultado esperado:** Crea el expediente, registra evento `CREACION_EXPEDIENTE` y lanza `ConflictException` / `UnauthorizedException` ante duplicidad o falta de empresa.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-05.generar-expediente.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-05.log](./logs-customs-inventory/CP-IMP-05.log)

---

### CP-IMP-06 — Expediente en Tránsito y Arribo
* **Caso de Uso:** `CU-IMP-06`: Gestionar Expediente en Tránsito y Arribo
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-06` (`CP-IMP-06-01`, `CP-IMP-06-02`, `CP-IMP-06-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-06.transito-arribo.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-06-01`):* Registro del evento `LLEGADA_MEDIO_TRANSPORTE` que transiciona el expediente de `EN_TRANSITO` a `ARRIBADO` y sincroniza Etapa 5 en la OC.
  * *Escenario Alternativo (`CP-IMP-06-02`):* Actualización de logística (B/L, naviera y ETA) y carga de documento VUCE válido (`FAC`).
  * *Escenario de Error (`CP-IMP-06-03`):* Bloqueo de evento `TERMINO_DESCARGA` cuando el expediente aún no registra arribo.
* **Descripción:** Valida la trazabilidad de tránsito marítimo/aéreo, sincronización hacia la OC y reglas secuenciales de hitos en `AddShipmentEventUseCase`, `UpdateShipmentUseCase` y `AddShipmentDocumentUseCase`.
* **Workflow (Pasos):**
  1. Ejecutar `AddShipmentEventUseCase` con `LLEGADA_MEDIO_TRANSPORTE` sobre expediente `EN_TRANSITO`.
  2. Ejecutar `UpdateShipmentUseCase` con `bl_number`, `issuer_name` y `eta_date`, y luego `AddShipmentDocumentUseCase` con `storage_url`.
  3. Intentar registrar `TERMINO_DESCARGA` sin arribo previo.
* **Resultado esperado:** Actualiza a `ARRIBADO`, sincroniza etapa 5 (`Arribo`), guarda documento VUCE y lanza `BadRequestException` ante secuencia inválida.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-06.transito-arribo.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-06.log](./logs-customs-inventory/CP-IMP-06.log)

---

### CP-IMP-07 — Simular y Calcular Tributos Aduaneros
* **Caso de Uso:** `CU-IMP-07`: Simular y Calcular Tributos Aduaneros (DUA / DAM)
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-07` (`CP-IMP-07-01`, `CP-IMP-07-02`, `CP-IMP-07-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-07.simular-tributos.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-07-01`):* Cálculo de base CIF y liquidación tributaria SUNAT (AdValorem, IGV, IPM, Percepción) en memoria sin persistencia.
  * *Escenario Alternativo (`CP-IMP-07-02`):* Detección de mercancía restringida (MTC para SPN `8517.13.00.00`) y cálculo con tasa AdValorem 6%.
  * *Escenario de Error (`CP-IMP-07-03`):* Rechazo cuando el valor FOB es menor o igual a cero.
* **Descripción:** Evalúa `CalculateCifRule`, `CalculateCustomsTaxesRule` y `SimulateDamTaxesUseCase`.
* **Workflow (Pasos):**
  1. Invocar `CalculateCifRule.execute` y `SimulateDamTaxesUseCase.execute` con laptops (0% ad valorem).
  2. Invocar `CalculateCustomsTaxesRule.execute` (6%) y simular subpartida restringida MTC.
  3. Invocar `CalculateCifRule.execute` con `fobUsd = 0`.
* **Resultado esperado:** Calcula `cifUsd = 11100`, `cifPen = 42180`, detecta `vuceWarnings` de entidad `MTC` y rechaza `fobUsd <= 0`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-07.simular-tributos.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-07.log](./logs-customs-inventory/CP-IMP-07.log)

---

### CP-IMP-08 — Registrar y Numerar Declaración Aduanera (DAM)
* **Caso de Uso:** `CU-IMP-08`: Registrar y Numerar Declaración Aduanera (DAM)
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-08` (`CP-IMP-08-01`, `CP-IMP-08-02`, `CP-IMP-08-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-08.registrar-dam.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-08-01`):* Numeración de DAM mediante Wizard generando cuotas CDA (`0010` y `0026`), aplicando seguro supletorio TPPS y registrando evento `NUMERACION`.
  * *Escenario de Validación (`CP-IMP-08-02`):* Validación de `DuaNumberVO` y normalización de subpartida nacional en `HsCodeVO` (10 dígitos).
  * *Escenario de Error (`CP-IMP-08-03`):* Rechazo de DUA/SPN con formato inválido o expediente inexistente en el Wizard.
* **Descripción:** Valida `RegisterDuaWizardUseCase` y los Value Objects de dominio aduanero.
* **Workflow (Pasos):**
  1. Simular expediente existente y ejecutar `RegisterDuaWizardUseCase.execute` con `insurance_value_usd = 0`.
  2. Instanciar `DuaNumberVO('118-2026-10-001234')` y `HsCodeVO('8471.30.00.00')`.
  3. Instanciar VOs inválidos y ejecutar Wizard con `shipment_id` inexistente.
* **Resultado esperado:** Aplica TPPS (`isInsuranceTppsApplied: true`), crea 2 liquidaciones CDA, normaliza SPN a `8471300000` y lanza excepción ante formato inválido o expediente ausente.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-08.registrar-dam.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-08.log](./logs-customs-inventory/CP-IMP-08.log)

---

### CP-IMP-09 — Control de Canal SUNAT y Levante Autorizado
* **Caso de Uso:** `CU-IMP-09`: Control de Canal SUNAT y Levante Autorizado
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-09` (`CP-IMP-09-01`, `CP-IMP-09-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-09.canal-levante.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-09-01`):* Asignación de Canal `VERDE` con liquidación CDA ya pagada, otorgando Levante Autorizado automático y pasando el expediente a `CON_LEVANTE`.
  * *Escenario de Error (`CP-IMP-09-02`):* Bloqueo de cambio de canal cuando ya existe `CON_LEVANTE` y bloqueo de levante cuando la CDA sigue impaga (`GENERADA`).
* **Descripción:** Verifica `AssignDeclarationChannelUseCase` y `GrantDeclarationReleaseUseCase`.
* **Workflow (Pasos):**
  1. Simular DAM `PENDIENTE`, expediente `EN_DESPACHO` y CDA `PAGADA`; ejecutar `assignChannelUseCase.execute` con `VERDE`.
  2. Simular expediente `CON_LEVANTE` e intentar reasignar canal a `ROJO`.
  3. Simular CDA `GENERADA` e intentar ejecutar `grantReleaseUseCase.execute`.
* **Resultado esperado:** Otorga `levante_granted: true` en Canal Verde pagado y lanza `BadRequestException` en ambos escenarios de bloqueo.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-09.canal-levante.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-09.log](./logs-customs-inventory/CP-IMP-09.log)

---

### CP-IMP-10 — Liquidar y Pagar Tributos CDA
* **Caso de Uso:** `CU-IMP-10`: Liquidar y Pagar Tributos CDA
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-10` (`CP-IMP-10-01`, `CP-IMP-10-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-10.tributos-cda.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-10-01`):* Liquidación matemática CDA en `TaxLiquidationEngine` y envío de la obligación tributaria a Cuentas por Pagar del módulo Compras (`GARANTIZADA`).
  * *Escenario de Error (`CP-IMP-10-02`):* Rechazo al intentar pagar una liquidación inexistente (`404`) o ya pagada (`400`).
* **Descripción:** Valida la liquidación tributaria CDA y la integración bidireccional hacia Compras en `SendSettlementToPayablesUseCase` y `PaySettlementUseCase`.
* **Workflow (Pasos):**
  1. Ejecutar `TaxLiquidationEngine.calculate` con FOB, flete, seguro y tipo de cambio.
  2. Ejecutar `SendSettlementToPayablesUseCase.execute` sobre una CDA `GENERADA`.
  3. Ejecutar `PaySettlementUseCase.execute` con ID inexistente y con CDA `PAGADA`.
* **Resultado esperado:** Genera deuda en `nationalPurchase`, marca CDA como `GARANTIZADA` y lanza `NotFoundException` / `BadRequestException` según corresponda.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-10.tributos-cda.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-10.log](./logs-customs-inventory/CP-IMP-10.log)

---

### CP-IMP-11 — Confirmar Recepción Física en Almacén
* **Caso de Uso:** `CU-IMP-11`: Confirmar Recepción Física en Almacén
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-11` (`CP-IMP-11-01`, `CP-IMP-11-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-11.recepcion-fisica.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-11-01`):* Firma del Acta de Recepción en estado `CONFORME` (cantidad recibida igual a declarada) y emisión del evento de dominio.
  * *Escenario de Error (`CP-IMP-11-02`):* Rechazo cuando la DAM asociada no existe para la empresa (`404 Not Found`).
* **Descripción:** Verifica `ConfirmGoodsReceiptUseCase` en la etapa de recojo en almacén.
* **Workflow (Pasos):**
  1. Simular DAM válida y ejecutar `useCase.execute` con `declaredQuantity: 10` y `receivedQuantity: 10`.
  2. Simular `findDeclarationById` retornando `null` y volver a ejecutar.
* **Resultado esperado:** Guarda acta `CONFORME`, dispara `publishReceiptConfirmed` y lanza `NotFoundException` si no existe DAM.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-11.recepcion-fisica.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-11.log](./logs-customs-inventory/CP-IMP-11.log)

---

### CP-IMP-12 — Costear Importación (Landed Cost NIC 2)
* **Caso de Uso:** `CU-IMP-12`: Costear Importación (Landed Cost NIC 2)
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-12` (`CP-IMP-12-01`, `CP-IMP-12-02`, `CP-IMP-12-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-12.costeo-nic2.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-12-01`):* Prorrateo bivariado NIC 2 de gastos locales (por `PESO_BRUTO` y `VALOR_FOB`) calculando el costo unitario nacionalizado exacto.
  * *Escenario Alternativo (`CP-IMP-12-02`):* Aprobación de hoja de costeo discriminando ítems comerciales (`MERCADERIA`) de activos fijos (`ACTIVO_FIJO`) y publicación de evento hacia Kardex.
  * *Escenario de Error (`CP-IMP-12-03`):* Rechazo al aprobar si no existe hoja de costos para el expediente (`404`).
* **Descripción:** Evalúa `ProrationEngine` y `ApproveLandedCostSheetUseCase`.
* **Workflow (Pasos):**
  1. Ejecutar `ProrationEngine.calculateLandedCost` con 4 gastos locales por peso y FOB.
  2. Simular hoja `BORRADOR` con 1 mercadería y 1 activo fijo, y ejecutar `ApproveLandedCostSheetUseCase.execute`.
  3. Simular hoja nula y ejecutar aprobación.
* **Resultado esperado:** Obtiene `totalLocalExpensesPen = 7700`, `unitLandedCostPen = 2120.75`, discrimina `1` mercadería / `1` activo, publica evento y lanza `NotFoundException` cuando falta hoja.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-12.costeo-nic2.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-12.log](./logs-customs-inventory/CP-IMP-12.log)

---

### CP-IMP-13 — Ajustar Costo Tardío de Importación
* **Caso de Uso:** `CU-IMP-13`: Ajustar Costo Tardío de Importación
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-13` (`CP-IMP-13-01`, `CP-IMP-13-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-13.ajuste-costo-tardio.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-13-01`):* Registro de comprobante local posterior (`DEMURRAGE`) marcando la hoja de costos en estado `A_RECALCULAR`.
  * *Escenario de Error (`CP-IMP-13-02`):* Rechazo si el expediente indicado no existe (`404`).
* **Descripción:** Verifica `AdjustLateImportCostUseCase`.
* **Workflow (Pasos):**
  1. Simular expediente y hoja de costos existente; ejecutar `useCase.execute` con factura de demurrage.
  2. Simular expediente nulo y ejecutar nuevamente.
* **Resultado esperado:** Retorna `requiresRecalculation: true`, guarda hoja en `A_RECALCULAR` y lanza `NotFoundException` si no existe expediente.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-IMP-13.ajuste-costo-tardio.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-13.log](./logs-customs-inventory/CP-IMP-13.log)

---

### CP-IMP-14 — Contabilidad y Catálogos de Importación
* **Caso de Uso:** `CU-IMP-14`: Sincronizar Contabilidad y Catálogos de Importación
* **Caso de Prueba asociado al Caso de Uso:** `CP-IMP-14` (`CP-IMP-14-01`, `CP-IMP-14-02`, `CP-IMP-14-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/customs/CP-IMP-14.contabilidad-catalogos.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-IMP-14-01`):* Consulta de reglas PCGE 2019 y cuadre matemático de los 6 asientos contables de importación.
  * *Escenario Alternativo (`CP-IMP-14-02`):* Delegación de catálogos aduaneros (puertos, bancos autorizados, incoterms) desde `MasterDataController`.
  * *Escenario de Error (`CP-IMP-14-03`):* Bloqueo de endpoints protegidos de catálogos cuando falta `companyId` (`401`).
* **Descripción:** Valida `CustomsAccountingService` y `MasterDataController`.
* **Workflow (Pasos):**
  1. Ejecutar `getMappingRules` y `getAccountingSummary` sobre expediente con DAM y costeo.
  2. Invocar `listPorts`, `listAuthorizedBanks` y `listIncoterms`.
  3. Invocar `controller.listCustomsServices(undefined)`.
* **Resultado esperado:** Verifica cuentas `6011`/`20111`, `entriesCount = 6`, `isAuditBalanced = true`, retorna catálogos y lanza `UnauthorizedException` sin `companyId`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-IMP-14.contabilidad-catalogos.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-IMP-14.log](./logs-customs-inventory/CP-IMP-14.log)

---

## 2. Módulo de Inventario y Kardex (`test/unit/inventory`)

### CP-INV-01 — Catálogo de Productos y Existencias
* **Caso de Uso:** `CU-INV-01`: Gestionar Catálogo de Productos y Existencias
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-01` (`CP-INV-01-01`, `CP-INV-01-02`, `CP-INV-01-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-01.catalogo-existencias.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-01-01`):* Listado de productos del catálogo y validación de unidades oficiales SUNAT Tabla 6 (`NIU`, `GLI`, `BAL`).
  * *Escenario Alternativo (`CP-INV-01-02`):* Registro de nuevo producto con SKU único, unidad SUNAT y precios coherentes.
  * *Escenario de Error (`CP-INV-01-03`):* Rechazo por SKU duplicado (`409`), SPN inválido en producto importado (`400`) o falta de `companyId` (`401`).
* **Descripción:** Valida `InventoryStocksController` y `SunatTable6VO`.
* **Workflow (Pasos):**
  1. Invocar `controller.listAllProducts` e instanciar `SunatTable6VO` con `GLI` y `BAL`.
  2. Simular SKU libre y ejecutar `controller.registerProduct` con `PIN-01`.
  3. Probar SKU duplicado, producto `IMPORTADO` con `hs_code: '123'` y `listAllProducts(undefined)`.
* **Resultado esperado:** Lista y registra productos válidos y lanza `ConflictException`, `BadRequestException` y `UnauthorizedException` ante incumplimientos.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-INV-01.catalogo-existencias.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-01.log](./logs-customs-inventory/CP-INV-01.log)

---

### CP-INV-02 — Catálogos Auxiliares y Almacenes
* **Caso de Uso:** `CU-INV-02`: Administrar Catálogos Auxiliares y Almacenes
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-02` (`CP-INV-02-01`, `CP-INV-02-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-02.catalogos-auxiliares.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-02-01`):* Consulta de tablas oficiales SUNAT (T.5 Tipos de Existencia y T.6 Unidades) y creación de marca nueva.
  * *Escenario de Error (`CP-INV-02-02`):* Prevención de marca duplicada (`409`) y exigencia de `companyId` autenticado (`401`).
* **Descripción:** Valida `InventoryCatalogsService` e `InventoryCatalogsController`.
* **Workflow (Pasos):**
  1. Invocar `controller.listUnits()` y `controller.listExistenceTypes()`.
  2. Ejecutar `service.createBrand` con marca inexistente.
  3. Simular marca duplicada en `findFirst` y ejecutar `controller.listBrands(undefined)`.
* **Resultado esperado:** Retorna códigos oficiales (`NIU`, `01`), crea marca `Anypsa` y lanza `ConflictException` / `UnauthorizedException`.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-02.catalogos-auxiliares.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-02.log](./logs-customs-inventory/CP-INV-02.log)

---

### CP-INV-03 — Saldo Inicial de Inventario (Op. 16)
* **Caso de Uso:** `CU-INV-03`: Registrar Saldo Inicial de Inventario (Op. 16)
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-03` (`CP-INV-03-01`, `CP-INV-03-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-03.saldo-inicial.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-03-01`):* Registro de saldo inicial Op. 16 con documento sustentatorio (`INV01-000001`), actualizando balance del almacén.
  * *Escenario de Error (`CP-INV-03-02`):* Rechazo por SKUs repetidos en el lote (`400`) o almacén inexistente (`404`).
* **Descripción:** Verifica `InventoryOpeningService`.
* **Workflow (Pasos):**
  1. Simular almacén `ALM-01` y producto `CEM-001` válidos; ejecutar `service.create` con 50 und. a S/ 28.
  2. Enviar lote con `SKU-1` repetido y luego un almacén `ALM-99` inexistente.
* **Resultado esperado:** Registra 1 ítem con `resultingStock = 50`, actualiza `inventoryBalance` y lanza `BadRequestException` / `NotFoundException`.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-03.saldo-inicial.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-03.log](./logs-customs-inventory/CP-INV-03.log)

---

### CP-INV-04 — Movimiento Manual de Inventario
* **Caso de Uso:** `CU-INV-04`: Registrar Movimiento Manual de Inventario
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-04` (`CP-INV-04-01`, `CP-INV-04-02`, `CP-INV-04-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-04.movimiento-manual.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-04-01`):* Registro de entrada manual recalculando existencias y costo promedio ponderado (CPP).
  * *Escenario Alternativo (`CP-INV-04-02`):* Registro de salida manual reduciendo stock al CPP vigente.
  * *Escenario de Error (`CP-INV-04-03`):* Bloqueo de salida cuando el stock disponible en almacén es insuficiente.
* **Descripción:** Evalúa `RegisterManualMovementUseCase`.
* **Workflow (Pasos):**
  1. Ejecutar `useCase.execute` con `ENTRADA` de 20 und. a S/ 600.
  2. Simular saldo de 20 und. y ejecutar `SALIDA` de 5 und.
  3. Simular saldo de 2 und. e intentar `SALIDA` de 10 und.
* **Resultado esperado:** Entrada deja `resultingStock = 20` (`CPP = 600`), salida deja `resultingStock = 15` (`9000`) y salida sin stock lanza `BadRequestException`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-INV-04.movimiento-manual.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-04.log](./logs-customs-inventory/CP-INV-04.log)

---

### CP-INV-05 — Transferencia entre Almacenes
* **Caso de Uso:** `CU-INV-05`: Transferir Mercadería entre Almacenes
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-05` (`CP-INV-05-01`, `CP-INV-05-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-05.transferencias-almacen.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-05-01`):* Transferencia atómica entre `ALM-01` y `ALM-02` generando salida en origen e ingreso en destino.
  * *Escenario de Error (`CP-INV-05-02`):* Rechazo si origen y destino son el mismo almacén (`400`) o si el número de transferencia está duplicado (`409`).
* **Descripción:** Valida `InventoryTransferService.createTransfer`.
* **Workflow (Pasos):**
  1. Simular `ALM-01` con `current_stock: 50` y `ALM-02`; ejecutar `createTransfer` por 10 und.
  2. Intentar transferir de `ALM-01` a `ALM-01` y luego simular `TRF-001` duplicado.
* **Resultado esperado:** Crea transferencia generando 2 movimientos (`SALIDA` y `ENTRADA`) y lanza `BadRequestException` / `ConflictException`.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-05.transferencias-almacen.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-05.log](./logs-customs-inventory/CP-INV-05.log)

---

### CP-INV-06 — Ajuste y Toma Física (Op. 28)
* **Caso de Uso:** `CU-INV-06`: Realizar Ajuste y Toma Física (Op. 28)
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-06` (`CP-INV-06-01`, `CP-INV-06-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-06.ajuste-toma-fisica.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-06-01`):* Registro de ajuste por toma física ante sobrante de inventario (`ENTRADA` Op. 28).
  * *Escenario de Error (`CP-INV-06-02`):* Rechazo cuando un ajuste de faltante (`SALIDA`) supera el stock disponible en almacén.
* **Descripción:** Verifica `InventoryTransferService.createAdjustment`.
* **Workflow (Pasos):**
  1. Simular saldo de 20 und. y ejecutar `createAdjustment` tipo `ENTRADA` por +5 und.
  2. Simular saldo de 3 und. e intentar ajuste tipo `SALIDA` por 10 und.
* **Resultado esperado:** Registra ajuste y movimiento Op. 28 en sobrante y lanza `BadRequestException` si la salida excede el stock.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-06.ajuste-toma-fisica.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-06.log](./logs-customs-inventory/CP-INV-06.log)

---

### CP-INV-07 — Kardex Valorizado y Reportes
* **Caso de Uso:** `CU-INV-07`: Consultar Kardex Valorizado y Reportes
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-07` (`CP-INV-07-01`, `CP-INV-07-02`, `CP-INV-07-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-07.kardex-valorizado.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-07-01`):* Cálculo de valorización bajo Promedio Ponderado Móvil y FIFO por capas.
  * *Escenario Alternativo (`CP-INV-07-02`):* Consulta de Kardex consolidado por almacén conservando formato documental completo 8e.
  * *Escenario de Error (`CP-INV-07-03`):* Rechazo de salida FIFO mayor al stock disponible en capas.
* **Descripción:** Evalúa `MovingWeightedAverageEngine`, `FifoCostEngine` e `InventoryKardexService`.
* **Workflow (Pasos):**
  1. Ejecutar `MovingWeightedAverageEngine.calculate` y `FifoCostEngine.calculate` (entrada + salida parcial).
  2. Simular movimiento Op. 18 con DAM `118-2026-10-001234` y consultar `service.getKardex`.
  3. Ejecutar `FifoCostEngine.calculate` solicitando salida de 5 und. con capa de 2 und.
* **Resultado esperado:** MWA obtiene `CPP = 100`, FIFO `resultingStock = 6` (`120`), consulta retorna 1 movimiento con documento completo y FIFO sin stock lanza error.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-INV-07.kardex-valorizado.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-07.log](./logs-customs-inventory/CP-INV-07.log)

---

### CP-INV-08 — Configurar Método de Costeo y Simular
* **Caso de Uso:** `CU-INV-08`: Configurar Método de Costeo y Simular
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-08` (`CP-INV-08-01`, `CP-INV-08-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-08.configuracion-costeo.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-08-01`):* Consulta de configuración vigente (`FIFO`) y cambio de método de costeo a `PROMEDIO`.
  * *Escenario de Error (`CP-INV-08-02`):* Rechazo de método no permitido (`LIFO`) y bloqueo de consulta sin `companyId`.
* **Descripción:** Valida `InventoryCostLayerService` e `InventoryKardexController`.
* **Workflow (Pasos):**
  1. Ejecutar `service.getCostConfig('c1')` y `service.updateCostMethod('c1', 'PROMEDIO')`.
  2. Ejecutar `service.updateCostMethod('c1', 'LIFO')` y `controller.getCostConfig(undefined)`.
* **Resultado esperado:** Retorna `currentMethod: 'FIFO'`, actualiza a `'PROMEDIO'` y lanza `BadRequestException` / `UnauthorizedException`.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-08.configuracion-costeo.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-08.log](./logs-customs-inventory/CP-INV-08.log)

---

### CP-INV-09 — Recalcular Costeo Integral
* **Caso de Uso:** `CU-INV-09`: Recalcular Costeo Integral
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-09` (`CP-INV-09-01`, `CP-INV-09-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-09.recalculo-costeo.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-09-01`):* Recálculo integral de capas de costo y saldos de inventario sobre movimientos históricos.
  * *Escenario de Error (`CP-INV-09-02`):* Bloqueo del recálculo cuando falta `companyId` en controlador.
* **Descripción:** Verifica `InventoryCostLayerService.recalculateCosting` e `InventoryKardexController`.
* **Workflow (Pasos):**
  1. Simular movimientos históricos y ejecutar `service.recalculateCosting('c1')`.
  2. Invocar `controller.recalculateCosting(undefined, {})`.
* **Resultado esperado:** Procesa `movementsCount = 1`, actualiza `inventoryBalance` y lanza `UnauthorizedException` sin `companyId`.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-09.recalculo-costeo.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-09.log](./logs-customs-inventory/CP-INV-09.log)

---

### CP-INV-10 — Libros Electrónicos PLE (12.1 / 13.1) y Art. 35 LIR
* **Caso de Uso:** `CU-INV-10`: Gestionar Libros Electrónicos PLE (12.1 / 13.1) y Art. 35 LIR
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-10` (`CP-INV-10-01`, `CP-INV-10-02`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-10.libros-ple.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-10-01`):* Evaluación de obligatoriedad según Art. 35 LIR (<= 500 UIT -> `EXCEPTUADO`) y generación de archivos PLE `13.1` y `12.1`.
  * *Escenario de Error (`CP-INV-10-02`):* Rechazo de exportación PLE cuando falta `companyId` o RUC de la empresa.
* **Descripción:** Valida `EvaluateBookObligationUseCase` y `GeneratePleBookUseCase`.
* **Workflow (Pasos):**
  1. Ejecutar `EvaluateBookObligationUseCase.execute` con `450` UIT.
  2. Ejecutar `GeneratePleBookUseCase.execute` para libro `13.1` y `12.1`.
  3. Invocar exportación con `companyId = ''` y `companyRuc = ''`.
* **Resultado esperado:** Determina `EXCEPTUADO`, genera ambos libros con `recordsCount = 1` y lanza `BadRequestException` ante parámetros faltantes.
* **Resultado obtenido:** **APROBADO** (`2/2` escenarios pasando en `CP-INV-10.libros-ple.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-10.log](./logs-customs-inventory/CP-INV-10.log)

---

### CP-INV-11 — Ingreso por Importación (Op. 18)
* **Caso de Uso:** `CU-INV-11`: Procesar Ingreso por Importación (Op. 18)
* **Caso de Prueba asociado al Caso de Uso:** `CP-INV-11` (`CP-INV-11-01`, `CP-INV-11-02`, `CP-INV-11-03`)
* **Comando de ejecución:**
  ```powershell
  npm test -- test/unit/inventory/CP-INV-11.ingreso-importacion.spec.ts --verbose
  ```
* **Escenarios:**
  * *Escenario Principal (`CP-INV-11-01`):* Ingreso automático al Kardex de mercadería nacionalizada bajo Op. `18` y sustento DUA Tipo `50`.
  * *Escenario Alternativo (`CP-INV-11-02`):* Omisión de activos fijos en Kardex comercial e idempotencia ante eventos repetidos.
  * *Escenario de Error (`CP-INV-11-03`):* Propagación de fallos críticos en `ImportCostApprovedEventListener` sin silenciar errores.
* **Descripción:** Verifica la integración final de Importaciones hacia Inventario en `ProcessImportCostOrderUseCase` e `ImportCostApprovedEventListener`.
* **Workflow (Pasos):**
  1. Ejecutar `ProcessImportCostOrderUseCase` con 50 laptops `MERCADERIA`.
  2. Ejecutar con 1 `ACTIVO_FIJO` y 1 `MERCADERIA` ya registrada (`findBySourceReference` no nulo).
  3. Simular fallo en el caso de uso al disparar `ImportCostApprovedEventListener`.
* **Resultado esperado:** Registra 1 movimiento Op. `18` / Tipo `50`, omite activos sin duplicar y propaga `'Fallo en Kardex'`.
* **Resultado obtenido:** **APROBADO** (`3/3` escenarios pasando en `CP-INV-11.ingreso-importacion.spec.ts`).
* **Captura:** *`[Colocar aquí la captura de pantalla de la ejecución del comando]`*
* **Archivo Log:** [CP-INV-11.log](./logs-customs-inventory/CP-INV-11.log)
