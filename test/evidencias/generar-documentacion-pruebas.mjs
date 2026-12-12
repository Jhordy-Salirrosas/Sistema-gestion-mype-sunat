/**
 * Genera la documentación .md y los README de evidencias de las pruebas
 * funcionales e de integración a partir de:
 *  - los títulos reales de cada spec (describe / it)
 *  - el resumen real de la corrida (resumen-ejecucion.json)
 * y un diccionario curado con objetivo, caso de uso y resultado esperado.
 *
 * Uso: node test/evidencias/generar-documentacion-pruebas.mjs
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..', '..');
const RAIZ_PROYECTO = resolve(REPO_ROOT, '..');

const META = {
  'CF-IMP-01': ['CU-IMP-01', 'Proveedores del Exterior', 'Verificar el alta, listado, edición y baja de proveedores del exterior aislados por empresa.', 'Normaliza el país a ISO-2 y acepta el proveedor; rechaza Tax ID duplicado (409) y proveedor ajeno (404).'],
  'CF-IMP-02': ['CU-IMP-02', 'Cotizaciones y Proformas (RFQ)', 'Comprobar la creación de la mesa RFQ, el registro de la proforma con documento y el cálculo de FOB/CIF.', 'Genera COT-YYYY-NNNN, guarda la oferta y calcula total_fob/total_cif; rechaza duplicados y empresa ausente.'],
  'CF-IMP-03': ['CU-IMP-03', 'Adjudicar Proforma Ganadora', 'Validar la adjudicación transaccional de la oferta ganadora y el descarte de las competidoras.', 'Marca GANADORA, descarta las demás y deja la cotización ADJUDICADA; rechaza motivo vacío y doble adjudicación.'],
  'CF-IMP-04': ['CU-IMP-04', 'Orden de Importación', 'Comprobar el alta de la orden internacional, sus totales y el avance de etapas hacia Compras.', 'Emite la orden con FOB/CIF calculados y permite confirmar la compra; rechaza país PE y duplicados.'],
  'CF-IMP-05': ['CU-IMP-05', 'Generar Expediente Aduanero', 'Verificar la creación del expediente único y su generación desde una orden aprobada.', 'Crea el expediente en BORRADOR con su hito y evita duplicados; rechaza formatos inválidos.'],
  'CF-IMP-06': ['CU-IMP-06', 'Expediente en Tránsito y Arribo', 'Comprobar eventos de embarque, actualización logística y documentos del expediente.', 'Registra EMBARQUE y LLEGADA, cambia a EN_TRANSITO/ARRIBADO y adjunta documentos; rechaza eventos fuera de secuencia.'],
  'CF-IMP-07': ['CU-IMP-07', 'Simular y Calcular Tributos Aduaneros', 'Validar el cálculo de CIF, Ad Valorem, IGV, IPM y percepción, y la simulación de la DAM.', 'Calcula los tributos sin persistir y rechaza FOB cero o tasas inválidas.'],
  'CF-IMP-08': ['CU-IMP-08', 'Registrar y Numerar DAM', 'Verificar la numeración DAM por wizard y por registro directo, con sus cuotas CDA.', 'Numera la DAM con cuotas 0010/0026 y la expone en el listado; rechaza DUA inválida y cuadre FOB errado.'],
  'CF-IMP-09': ['CU-IMP-09', 'Control de Canal SUNAT y Levante', 'Comprobar la asignación de canal y el otorgamiento de levante con sus requisitos.', 'Persiste el canal y otorga levante solo con CDA pagadas y expediente vinculado; rechaza repeticiones.'],
  'CF-IMP-10': ['CU-IMP-10', 'Liquidar y Pagar Tributos CDA', 'Validar el listado, pago y envío a Cuentas por Pagar de las liquidaciones CDA.', 'Paga la liquidación (PAGADA) y la envía a CxP (GARANTIZADA); rechaza doble pago y datos bancarios incompletos.'],
  'CF-IMP-11': ['CU-IMP-11', 'Recepción Física en Almacén', 'Comprobar el acta de recepción total y parcial con sus diferencias.', 'Guarda el acta CONFORME o CON_DISCREPANCIA con sus ítems; rechaza duplicados y averiadas mayores a lo recibido.'],
  'CF-IMP-12': ['CU-IMP-12', 'Costeo Landed Cost NIC 2', 'Verificar gastos locales, prorrateo NIC 2, aprobación de la hoja e ingreso al Kardex.', 'Prorratea por valor FOB, aprueba la hoja con acta y deja el expediente COSTEADO.'],
  'CF-IMP-13': ['CU-IMP-13', 'Ajustar Costo Tardío', 'Comprobar el registro de gastos extemporáneos y la marca de recálculo.', 'Marca la hoja A_RECALCULAR y suma el gasto; registra sin hoja cuando no existe.'],
  'CF-IMP-14': ['CU-IMP-14', 'Contabilidad y Catálogos', 'Validar reglas PCGE, resumen de asientos, sincronización contable y catálogos maestros.', 'Devuelve 6 asientos equilibrados, sincroniza al Libro Diario de forma idempotente y expone los catálogos.'],
  'CF-INV-01': ['CU-INV-01', 'Catálogo de Productos y Existencias', 'Verificar el alta y listado de productos, almacenes y existencias.', 'Registra el producto con su unidad SUNAT y expone stock; rechaza SKU duplicado y SPN inválido.'],
  'CF-INV-02': ['CU-INV-02', 'Catálogos Auxiliares y Almacenes', 'Comprobar unidades SUNAT, tipos de existencia y mantenimiento de marcas, modelos y etiquetas.', 'Administra los catálogos por empresa y rechaza duplicados lógicos.'],
  'CF-INV-03': ['CU-INV-03', 'Saldo Inicial de Inventario (Op. 16)', 'Validar la carga del saldo inicial con su movimiento 16, capa y asiento de apertura.', 'Registra saldos y asiento balanceado; rechaza SKU inexistente, cantidad cero y duplicados del día.'],
  'CF-INV-04': ['CU-INV-04', 'Movimiento Manual de Inventario', 'Comprobar entradas y salidas manuales con recálculo de stock.', 'Actualiza el saldo resultante; rechaza cantidad cero, stock insuficiente y operación incompatible.'],
  'CF-INV-05': ['CU-INV-05', 'Transferencia entre Almacenes', 'Verificar la transferencia con sus movimientos 22/21 y saldos por almacén.', 'Mueve el stock entre almacenes; rechaza mismo almacén, duplicado y stock insuficiente.'],
  'CF-INV-06': ['CU-INV-06', 'Ajuste y Toma Física (Op. 28)', 'Comprobar el ajuste por sobrante y por faltante con su operación 28.', 'Registra el ajuste y la diferencia de conteo; impide stock negativo.'],
  'CF-INV-07': ['CU-INV-07', 'Kardex Valorizado y Reportes', 'Validar el kardex general, consolidado, por SKU y la caja.', 'Devuelve saldo inicial, totales, CPP y saldo corriente consistentes.'],
  'CF-INV-08': ['CU-INV-08', 'Configurar Método de Costeo', 'Comprobar la configuración del método de costeo y su cambio.', 'Expone métricas reales y cambia PROMEDIO/FIFO; rechaza métodos inválidos.'],
  'CF-INV-09': ['CU-INV-09', 'Recalcular Costeo Integral', 'Verificar el recálculo de valuación, movimientos y capas de costo.', 'Revalúa y es idempotente al repetir; rechaza método inválido.'],
  'CF-INV-10': ['CU-INV-10', 'Libros Electrónicos PLE y Art. 35 LIR', 'Validar la evaluación del Art. 35 LIR y la exportación de los libros 12.1 y 13.1.', 'Determina la obligación por tramos UIT y exporta el libro con sus líneas.'],
  'CF-INV-11': ['CU-INV-11', 'Ingreso por Importación Op. 18', 'Comprobar la compra nacional y el ingreso Op. 18 por DUA tipo 50 al aprobar el costeo.', 'Registra el movimiento Op. 18/Tipo 50 con su stock; no duplica al reaprobar.'],
  'CI-IMP-01': ['CU-IMP-08', 'Numeración DAM y cuotas CDA', 'Verificar que la numeración DAM y sus cuotas CDA queden consistentes en PostgreSQL.', 'Genera la DAM con su correlativo y exactamente las cuotas 0010/0026, sin huérfanas.'],
  'CI-IMP-02': ['CU-IMP-07', 'Tributos con Decimal real de PostgreSQL', 'Comprobar la precisión del cálculo tributario sobre columnas numeric persistidas.', 'CIF y tributos cuadran al centavo contra el cálculo hecho en PostgreSQL.'],
  'CI-IMP-03': ['CU-IMP-12', 'Costeo aprobado → evento → Kardex Op.18', 'Validar la cadena costeo → evento → listener → movimiento de Kardex, incluida la idempotencia.', 'Registra un único movimiento Op.18/Tipo 50 y no duplica stock al reprocesar.'],
  'CI-IMP-04': ['CU-IMP-10', 'CDA → Cuentas por Pagar', 'Verificar el envío de la liquidación a CxP, su asiento y el pago posterior.', 'Crea la obligación y deja el CDA GARANTIZADA; el pago lo pasa a PAGADA sin duplicar.'],
  'CI-IMP-05': ['CU-IMP-01', 'Multitenencia de Aduanas', 'Comprobar el aislamiento por empresa en los recursos de aduanas.', 'Cada listado solo expone lo propio y un id ajeno responde 404.'],
  'CI-IMP-06': ['CU-IMP-06', 'Sincronización OC ↔ expediente', 'Verificar que el arribo actualice la orden y el expediente de forma consistente.', 'El arribo avanza la orden a etapa 5 y deja el expediente ARRIBADO sin duplicar eventos.'],
  'CI-INV-01': ['CU-INV-04', 'Movimiento manual y transacción', 'Comprobar que saldo, CPP y capas se actualicen en una sola transacción.', 'La entrada y la salida dejan saldo/CPP/capas coherentes y el fallo tardío revierte todo.'],
  'CI-INV-02': ['CU-INV-04', 'Concurrencia de salidas', 'Verificar que dos salidas simultáneas no dejen stock negativo.', 'Una salida prospera, la otra falla y el stock queda consistente.'],
  'CI-INV-03': ['CU-INV-05', 'Transferencia atómica', 'Comprobar la atomicidad de la transferencia entre almacenes.', 'Éxito consistente en ambos almacenes; el fallo deja el origen intacto.'],
  'CI-INV-04': ['CU-INV-09', 'Recálculo idempotente', 'Verificar que recalcular no altere la valuación ni duplique capas.', 'Dos recálculos iguales dan diferencia cero; el cambio de método sí revalúa.'],
  'CI-INV-05': ['CU-INV-03', 'Apertura atómica Op. 16', 'Comprobar que la apertura escriba movimiento, saldo, capa y asiento en una transacción.', 'Todo se confirma junto y los rechazos no dejan rastros parciales.'],
  'CI-INV-06': ['CU-INV-11', 'Ingreso Op. 18 idempotente', 'Verificar la idempotencia del ingreso por importación ante reproceso del evento.', 'Un único movimiento Op.18/50 y el mismo stock tras reprocesar.'],
  'CI-INV-07': ['CU-INV-10', 'PLE con datos reales', 'Comprobar la exportación PLE 12.1/13.1 desde movimientos persistidos.', 'Exporta las líneas reales en orden y deja vacío el mes sin movimientos.'],
};

const PROBLEMAS = {
  'CF-IMP-02': 'El puerto de origen del maestro es dato global y puede quedarse sin registros útiles; la suite resuelve un puerto activo (o crea PECLL) en lugar de fijar un código. La cotización permanece EN_NEGOCIACION al agregar la oferta; el cambio de estado ocurre en la adjudicación.',
  'CF-IMP-03': 'La adjudicación responde `pendingOrderRegistration: true` y `generatedOrder: null`: no crea la orden, que se formaliza en CU-IMP-04.',
  'CF-IMP-04': 'Una orden nace PENDIENTE_COMPRA y su `GET /orders/:id` responde 400 hasta confirmarla en Compras; la confirmación devuelve `importOrderStatus: APROBADA` con `status: PENDIENTE` (estado de pago), lo que puede confundir al frontend.',
  'CF-IMP-06': 'El arribo exige el B/L registrado previamente y rechaza fechas futuras; registrar el B/L ya adelanta la orden a etapa 3.',
  'CF-IMP-07': 'No es posible probar intereses moratorios (TIPO_0027) porque el endpoint no recibe fechas de vencimiento ni de pago.',
  'CF-IMP-08': 'El wizard serializa la entidad de dominio (`props`) y no el DTO plano; una DUA duplicada responde 5xx (P2002 sin traducir) en lugar de 409; el validador de emisor rechaza comas en la razón social.',
  'CF-IMP-09': 'El levante exige canal distinto de PENDIENTE, expediente vinculado y todas las liquidaciones pagadas; repetirlo devuelve 400 (no 409).',
  'CF-IMP-10': 'El envío a Cuentas por Pagar exige reglas contables GASTO y cuentas PCGE existentes; sin ellas responde 400.',
  'CF-IMP-11': 'La respuesta de recepción física es `{ props, itemsList }` (entidad de dominio), a diferencia del resto de la API.',
  'CF-IMP-12': 'La aprobación del costeo exige Acta de Recepción; sin acta responde 400. El evento hacia Kardex se publica aunque el asiento contable falle por catálogo incompleto.',
  'CF-IMP-14': 'La sincronización contable omite asientos si falta una cuenta del catálogo (`6091`), por lo que el resumen cuadra pero `createdCount` puede ser menor.',
  'CF-INV-01': 'El primer listado de catálogos siembra valores por defecto (efecto lateral del GET). Almacén ALM-01 se crea con Prisma porque no hay endpoint de alta de almacenes.',
  'CF-INV-03': 'El duplicado de apertura se controla por día (`OPENING-<almacén>-<fecha>-<sku>`), no por período contable.',
  'CF-INV-04': 'No se valida la pertenencia a la Tabla 12 SUNAT: `operation_type_code: 99` se acepta; solo se controla la compatibilidad entrada/salida.',
  'CF-INV-05': 'No existe endpoint de alta de almacenes; ALM-02 se crea con Prisma para la empresa de la prueba.',
  'CF-INV-06': 'Las reglas contables AJUSTE son obligatorias y no existen en empresas nuevas; la suite las siembra por empresa.',
  'CF-INV-07': 'Caja y Bancos no tiene endpoint de alta: las filas de tesorería se preparan con Prisma y el servicio autosincroniza cuando hay movimientos.',
  'CF-INV-08': '`lastRecalculatedAt` expone en realidad `company.updated_at`, por lo que cambia con cualquier actualización de la empresa.',
  'CF-INV-10': '`evaluate` decide solo con UIT y régimen del cuerpo, sin contrastar ingresos reales ni exigir RUC (se valida al exportar). El controlador declara ISO-8859-1 pero Express responde UTF-8.',
  'CF-INV-11': 'El ingreso Op. 18 no nace de `/inventory/purchases` sino del evento de costeo aprobado; el asiento de nacionalización falla por falta de la cuenta 40151 y el listener lo absorbe.',
  'CI-IMP-01': 'La numeración DAM no es atómica con las cuotas CDA: la DAM y sus ítems van en transacción pero las cuotas se crean después; un fallo deja la DAM sin cuotas. Una DUA duplicada responde 500 en lugar de 409.',
  'CI-IMP-03': 'La idempotencia del Kardex se apoya en `shipment_number`, no en el UUID del expediente: si cambia el número, un reintento duplicaría stock.',
  'CI-IMP-04': 'El envío del CDA a CxP no abre transacción: un fallo contable dejaría la obligación creada con el CDA en GENERADA. El pago en Compras sí es transaccional.',
  'CI-IMP-05': 'Las liquidaciones no tienen `company_id`: se aíslan vía `declaration.company_id`, y `GET /settlements/declaration/:id` de una DAM ajena responde 200 con arreglo vacío en lugar de 404.',
  'CI-IMP-06': 'Registrar el B/L ya adelanta la orden a etapa 3; el arribo la lleva a 5. `TERMINO_DESCARGA` no regresa el estado del expediente.',
  'CI-INV-01': 'El asiento contable de la prueba se apoya en el catálogo PCGE de la base; con cuentas faltantes el fallo tardío se usa para demostrar el rollback.',
  'CI-INV-02': 'El bloqueo es un advisory lock por almacén, no por SKU: garantiza consistencia pero serializa SKUs distintos del mismo almacén.',
  'CI-INV-04': 'El recálculo a PROMEDIO no elimina las capas FIFO previas (no afectan la valuación); el recálculo FIFO sí las reconstruye.',
  'CI-INV-05': 'El asiento de apertura se crea dentro de la transacción pero con `try/catch`: un fallo del asiento no revierte el inventario.',
  'CI-INV-06': 'El asiento de nacionalización falla por falta de la cuenta 40151 y el listener solo lo registra; el Kardex queda persistido.',
  'CI-INV-07': 'El adaptador PLE formatea con fecha local (`getDate()`): una fecha a medianoche UTC se exportaría como el día anterior en America/Lima.',
};

const HALLAZGOS = {
  functional: [
    'Sin `companyId` en el token, el interceptor de permisos responde **500** en lugar de 401 (consulta Prisma con `company_id` indefinido). Se documentó y la aserción exige rechazo (≥400).',
    'La asignación de canal acepta `AUTO` de forma no determinista; se cubrió con canales explícitos.',
    'El levante es más restrictivo que el canal: exige expediente vinculado, todas las liquidaciones pagadas y estado distinto de BORRADOR/EN_TRANSITO; repetirlo devuelve 400 (no 409).',
    'La respuesta del wizard DAM y del acta de recepción serializa la entidad de dominio (`props`), a diferencia del resto de endpoints (DTO plano).',
    'Algunos GET con `companyId` ausente devuelven 500 por el mismo interceptor; se validó el rechazo, no el código exacto.',
    'El catálogo global de cuentas PCGE de la base de pruebas está incompleto (faltan 20111, 40151, 659, 759), por lo que el asiento automático falla y el servicio lo absorbe con un log.',
    'Los movimientos manuales con costo > 0 generan asiento y fallan con el PCGE incompleto; se usó `source_reference_id` (flujo real de los puentes) o costo 0.',
    'La transferencia y el ajuste exigen reglas contables (`AJUSTE`, `TRANSFERENCIA`) que no existen en empresas nuevas; las suites las siembran por empresa.',
    '`POST /inventory/purchases` no genera movimiento de Kardex: el ingreso Op. 18 nace del evento de costeo aprobado.',
    '`GET /settlements/declaration/:id` devuelve 200 con arreglo vacío para una DAM inexistente (no 404).',
  ],
  integration: [
    'La numeración DAM no es atómica con las cuotas CDA: la DAM y sus ítems van en transacción, pero las cuotas se crean después. Un fallo inducido deja la DAM numerada sin cuotas (no se crean huérfanas por FK).',
    'El envío del CDA a Cuentas por Pagar no abre transacción: encadena CxP, asiento y estado; un fallo contable dejaría la CxP creada con el CDA en GENERADA. El pago en Compras sí es transaccional.',
    'Una DUA duplicada responde 500 (P2002 sin traducir) en lugar de 409.',
    'La idempotencia del Kardex se apoya en `shipment_number` (EXP-...), no en el UUID del expediente: si cambia el número, el reintento duplicaría stock.',
    'La clave de idempotencia del ingreso Op. 18 es (shipment number, operación 18, producto); reprocesar el evento no duplica.',
    'El asiento de nacionalización falla por falta de la cuenta 40151 y el listener solo lo registra: el Kardex queda igualmente persistido.',
    'Las transferencias toman un advisory lock por **almacén**, no por SKU: protege la consistencia, pero serializa SKUs distintos del mismo almacén (observación de rendimiento).',
    'El adaptador PLE usa fechas locales (`getDate()`), por lo que una fecha a medianoche UTC puede exportarse como el día anterior en America/Lima.',
    'La apertura Op. 16 controla el duplicado por día (`OPENING-<almacén>-<fecha>-<sku>`), no por período contable.',
    'El asiento de apertura se crea dentro de la transacción pero con `try/catch`: un fallo del asiento no revierte el inventario.',
  ],
};

function leerSpecs(modo) {
  const modulos = ['customs', 'inventory'];
  const casos = [];
  for (const modulo of modulos) {
    const dir = join(REPO_ROOT, 'test', modo === 'functional' ? 'functional' : 'integration', modulo);
    if (!existsSync(dir)) continue;
    for (const archivo of readdirSync(dir).filter((f) => f.endsWith('.spec.ts')).sort()) {
      if (modo === 'integration' && !archivo.startsWith('CI-')) continue;
      const texto = readFileSync(join(dir, archivo), 'utf8');
      const codigo = archivo.replace(/\.spec\.ts$/, '').split('.')[0];
      const escenarios = [...texto.matchAll(/it\('((?:CF|CI)-[A-Z]+-\d{2}-\d{2}[^']*)'/g)]
        .map((m) => m[1].trim())
        .filter((t, i, arr) => arr.indexOf(t) === i);
      casos.push({ codigo, modulo, archivo, escenarios });
    }
  }
  return casos;
}

function formatear(mo) {
  const esFuncional = mo === 'functional';
  const modo = esFuncional ? 'Funcionales' : 'Integración';
  const carpeta = esFuncional ? 'functional' : 'integracion';
  const specsDir = esFuncional ? 'test/functional' : 'test/integration';
  const config = esFuncional ? 'test/jest-functional.json' : 'test/jest-integration.json';
  const resumen = JSON.parse(
    readFileSync(join(REPO_ROOT, 'test', 'evidencias', carpeta, 'resumen-ejecucion.json'), 'utf8'),
  );
  const porCaso = new Map(
    resumen.casos.map((c) => [c.caso.replace('.integration', ''), c]),
  );
  const casos = leerSpecs(mo);

  const totalPruebas = resumen.casos.reduce((a, c) => a + c.pruebas, 0);
  const totalOk = resumen.casos.reduce((a, c) => a + c.aprobadas, 0);
  const duracion = resumen.casos.reduce((a, c) => a + c.duracionSegundos, 0);

  const lineas = [];
  lineas.push(`# Documentación de Pruebas ${esFuncional ? "Funcionales" : "de Integración"} — Importaciones e Inventario / Kardex`);
  lineas.push('');
  lineas.push(
    `Este documento registra las pruebas **${modo.toLowerCase()}** ejecutadas sobre el backend del sistema, con base de datos PostgreSQL real y sin dobles de Prisma, para los módulos de **Importaciones** y **Inventario y Kardex**.`,
  );
  lineas.push('');
  lineas.push(`* **Tipo de prueba:** ${esFuncional ? 'Funcional (API HTTP de punta a punta por caso de uso)' : 'Integración (costuras entre casos de uso, repositorios y PostgreSQL)'}`);
  lineas.push('* **Herramienta:** Jest + Supertest + Prisma Client sobre PostgreSQL 16 de pruebas');
  lineas.push(`* **Configuración:** \`${config}\``);
  lineas.push(`* **Directorio de ejecución:** \`cd Sistema-gestion-mype-sunat\``);
  lineas.push(`* **Comando global:** \`node --experimental-vm-modules node_modules/jest/bin/jest.js --config ./${config} --runInBand --forceExit\``);
  lineas.push(`* **Comando por caso:** \`npx jest --config ./${config} --runInBand ${specsDir}/<módulo>/<CASO>.spec.ts\``);
  lineas.push(`* **Base de datos:** \`TEST_DATABASE_URL\` (PostgreSQL de pruebas; las suites se omiten si no está definida)`);
  lineas.push(`* **Evidencias:** [README de evidencias ${esFuncional ? 'funcionales' : 'de integración'}](./Sistema-gestion-mype-sunat/test/evidencias/${carpeta}/README${esFuncional ? '' : '-customs-inventory'}.md)`);
  lineas.push(
    `* **Resultado global consolidado:** **${totalOk}/${totalPruebas} pruebas aprobadas** en ${resumen.casos.length} casos (${(duracion / 60).toFixed(1)} min de corrida secuencial).`,
  );
  lineas.push('');
  lineas.push('---');
  lineas.push('');

  let ultimoModulo = null;
  let numero = 0;
  for (const caso of casos) {
    const meta = META[caso.codigo];
    if (!meta) continue;
    const [cu, titulo, objetivo, esperado] = meta;
    const datos = porCaso.get(caso.codigo);
    if (caso.modulo !== ultimoModulo) {
      ultimoModulo = caso.modulo;
      const nombre = caso.modulo === 'customs' ? 'Importaciones' : 'Inventario y Kardex';
      lineas.push(`## Módulo de ${nombre}`);
      lineas.push('');
    }
    numero += 1;
    lineas.push(`### ${numero}. \`${caso.codigo}\` — ${titulo}`);
    lineas.push('');
    lineas.push(`* **Caso de Uso ligado:** \`${cu}\``);
    lineas.push(
      `* **Comando de ejecución:** \`npx jest --config ./${config} --runInBand ${specsDir}/${caso.modulo}/${caso.archivo}\``,
    );
    lineas.push(`* **Objetivo:** ${objetivo}`);
    lineas.push('* **Workflow (Pasos a seguir):**');
    lineas.push(
      '  1. Levantar la aplicación Nest con `AppModule` contra el PostgreSQL de pruebas (`TEST_DATABASE_URL`), sustituyendo solo la cola y la pertenencia de sesión.',
    );
    lineas.push(
      '  2. Crear la empresa de la corrida y firmar el token `ADMIN` de esa empresa (roles del sistema incluidos).',
    );
    lineas.push(`  3. Ejecutar en orden los escenarios del caso: ${caso.escenarios.map((e) => `\`${e.split(' · ')[0]}\``).join(', ')}.`);
    lineas.push(
      '  4. Limpiar los datos de la empresa con `cleanupCompany` y cerrar la aplicación.',
    );
    lineas.push('* **Escenarios ejecutados:**');
    for (const escenario of caso.escenarios) {
      lineas.push(`  * \`${escenario.replace(/\s·\s/, ' · ')}\``);
    }
    lineas.push(`* **Resultado esperado:** ${esperado}`);
    if (datos) {
      lineas.push(
        `* **Resultado obtenido:** **${datos.estado}** — \`${datos.aprobadas}/${datos.pruebas}\` pruebas en \`${datos.duracionSegundos}s\`.`,
      );
      lineas.push(
        `* **Problemas encontrados:** ${PROBLEMAS[caso.codigo] ?? 'Ninguno — ejecución conforme.'}`,
      );
      lineas.push(
        `* **Evidencias:** [${caso.codigo}.json](./Sistema-gestion-mype-sunat/${datos.json}) · [${caso.codigo}.log](./Sistema-gestion-mype-sunat/${datos.log})`,
      );
    }
    lineas.push('');
    lineas.push('---');
    lineas.push('');
  }

  lineas.push('## Hallazgos y correcciones detectadas');
  lineas.push('');
  for (const hallazgo of HALLAZGOS[mo]) {
    lineas.push(`* ${hallazgo}`);
  }
  lineas.push('');
  lineas.push('## Limitaciones conocidas de la corrida');
  lineas.push('');
  lineas.push(
    '* La base de pruebas se crea aplicando las 96 migraciones del repositorio; el esquema queda alineado con `prisma/schema` mediante `test/functional/support/alignTestSchema.cjs`.',
  );
  lineas.push(
    '* Las suites crean su propia empresa y limpian con `cleanupCompany`; no se usan datos de la base del sistema en ningún momento.',
  );
  lineas.push(
    '* El catálogo contable (PCGE) de la base de pruebas está incompleto, por lo que los asientos automáticos se validan de forma indirecta.',
  );
  lineas.push(
    '* No se cubren interfaces de usuario, SUNAT real, Redis ni concurrencia multi-proceso salvo donde se indica.',
  );
  lineas.push('');

  const destino = join(RAIZ_PROYECTO, `Documentacion-Pruebas-${esFuncional ? 'Funcional' : 'Integracion'}.md`);
  writeFileSync(destino, lineas.join('\n'), 'utf8');
  console.log('escrito:', destino, `(${casos.length} casos, ${totalOk}/${totalPruebas})`);

  // README de evidencias
  const readme = [];
  readme.push(`# Evidencias de pruebas ${modo} — Importaciones e Inventario / Kardex`);
  readme.push('');
  readme.push(
    `Resultado de la corrida: **${totalOk}/${totalPruebas} pruebas aprobadas** en ${resumen.casos.length} casos (${(duracion / 60).toFixed(1)} min).`,
  );
  readme.push('');
  readme.push('## Estructura');
  readme.push('');
  readme.push('```');
  readme.push(`test/evidencias/${carpeta}/`);
  readme.push('├── customs/logs/<CASO>.log   Salida completa de Jest por caso');
  readme.push('├── customs/json/<CASO>.json  Resultado JSON de Jest por caso');
  readme.push('├── inventory/logs|json/      Idem para inventario');
  readme.push('└── resumen-ejecucion.json    Consolidado con estado y duración por caso');
  readme.push('```');
  readme.push('');
  readme.push('## Cómo se generan');
  readme.push('');
  readme.push('```powershell');
  readme.push('cd Sistema-gestion-mype-sunat');
  readme.push('$env:TEST_DATABASE_URL="postgresql://postgres@127.0.0.1:5435/ta13_test?schema=public"');
  readme.push(`npm run test:evidencias:${esFuncional ? 'functional' : 'integration'}`);
  readme.push('```');
  readme.push('');
  readme.push('Cada caso se ejecuta por separado con `--json --outputFile`, de modo que el `.json` y el `.log` corresponden exactamente a ese caso.');
  readme.push('');
  readme.push('## Índice de casos');
  readme.push('');
  readme.push('| Caso | Escenarios | Resultado | Duración | Evidencias |');
  readme.push('|---|---|---|---|---|');
  for (const caso of casos) {
    const datos = porCaso.get(caso.codigo);
    if (!datos) continue;
    readme.push(
      `| \`${caso.codigo}\` | ${datos.pruebas} | ${datos.estado} (${datos.aprobadas}/${datos.pruebas}) | ${datos.duracionSegundos}s | [json](${caso.modulo}/json/${caso.codigo}.json) · [log](${caso.modulo}/logs/${caso.codigo}.log) |`,
    );
  }
  readme.push('');
  readme.push('## Requisitos del entorno');
  readme.push('');
  readme.push('* PostgreSQL 16 local con la base de pruebas migrada (96 migraciones).');
  readme.push('* `TEST_DATABASE_URL` apuntando a esa base; sin la variable las suites se auto-omiten.');
  readme.push('* Si aparece `ColumnNotFound`/P2022, ejecutar `node test/functional/support/alignTestSchema.cjs` (alinea el esquema con `prisma/schema`).');
  readme.push('* Las suites crean y eliminan su propia empresa; si una corrida se interrumpe, `node test/functional/support/purgeTestCompanies.cjs` borra los restos de empresas de prueba.');
  readme.push('');
  readme.push(`Documento principal: [Documentacion-Pruebas-${esFuncional ? 'Funcional' : 'Integracion'}.md](../../../Documentacion-Pruebas-${esFuncional ? 'Funcional' : 'Integracion'}.md)`);
  readme.push('');

  const destinoReadme = join(
    REPO_ROOT,
    'test',
    'evidencias',
    carpeta,
    esFuncional ? 'README.md' : 'README-customs-inventory.md',
  );
  writeFileSync(destinoReadme, readme.join('\n'), 'utf8');
  console.log('escrito:', destinoReadme);
}

formatear('functional');
formatear('integration');



