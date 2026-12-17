# Pruebas de Carga con Locust — Importaciones e Inventario / Kardex

Documentación de las pruebas de carga ejecutadas sobre los módulos de **Importaciones (`customs`)** e **Inventario / Kardex (`inventory`)** del backend NestJS (`http://localhost:3000`).

---

## 1. Herramienta Utilizada

* **Locust `2.46.0`** (Python, ejecutado desde el entorno aislado `test/load/.venv` definido en `requirements.txt`).
* **Entorno evaluado:** API REST Backend NestJS (`http://localhost:3000`) + Prisma ORM + PostgreSQL.

---

## 2. ¿Cómo se realizaron las pruebas y qué hacen los scripts?

Cada escenario se ejecutó de forma independiente en modo consola (`--headless`) simulando **10 usuarios concurrentes** (`-u 10`), con una rampa de inicio de **5 usuarios por segundo** (`-r 5`) durante **20 segundos** (`-t 20s`). Al finalizar cada corrida, Locust exporta automáticamente las métricas en formato HTML, CSV y logs, los cuales luego se consolidan en JSON.

### ¿Qué hace cada archivo en `test/load/`?

* **`comun.py`**: Centraliza la conexión y autenticación contra `POST /api/v1/auth/login` (por defecto con `admin@mype.pe`). Obtiene y reutiliza el token JWT junto con el header `x-company-id`, y provee la clase base que ejecuta las peticiones `GET` validando que todas respondan con código HTTP `2xx`.
* **`locust_customs.py`**: Define 6 escenarios (`Usuario_PC_IMP_01` a `Usuario_PC_IMP_06`) que recorren los endpoints de los 11 controladores del módulo de **Importaciones**: catálogos maestros aduaneros, proveedores del exterior, cotizaciones RFQ, órdenes de importación, embarques en tránsito, declaraciones DAM, liquidaciones CDA, actas de recepción, costeo NIC 2, reglas contables y conciliación SIRE Compras.
* **`locust_inventory.py`**: Define 6 escenarios (`Usuario_PC_INV_01` a `Usuario_PC_INV_06`) que recorren los endpoints de los 8 controladores del módulo de **Inventario y Kardex**: almacenes, existencias, productos, catálogos SUNAT, saldo inicial (Op. 16), movimientos internos, transferencias, ajustes físicos, Kardex valorizado general/consolidado, libros electrónicos PLE 12.1 / 13.1, configuración de costeo e integración con compras.
* **`generar_resumenes.py`**: Lee los archivos CSV generados por Locust y construye los reportes resumidos en JSON por caso (`PC-*.json`) y por módulo (`customs-carga.json`, `inventory-carga.json`).
* **`requirements.txt`**: Fija la dependencia de prueba (`locust==2.46.0`).

---

## 3. Resultados Obtenidos

### Resumen Global

* **Escenarios aprobados:** `12 / 12` (`100%`)
* **Peticiones totales:** `1,195` (`598` en Importaciones + `597` en Inventario / Kardex)
* **Fallos totales:** `0` (`0.00%` de error)

### Módulo de Importaciones (`locust_customs.py`) — `598` peticiones, `0` fallos

| Caso | Escenario / Controladores | Peticiones | Fallos | RPS | Promedio | p50 | p95 | p99 | Estado |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **PC-IMP-01** | Panel General y Catálogos Aduaneros (`customsController.ts`, `masterDataController.ts`) | 121 | 0 (0.00%) | 6.29 req/s | 803.2 ms | 460 ms | 3800 ms | 4000 ms | APROBADO |
| **PC-IMP-02** | Proveedores del Exterior y Cotizaciones RFQ (`foreignSupplierController.ts`, `importQuotationController.ts`) | 100 | 0 (0.00%) | 5.22 req/s | 1139.0 ms | 1100 ms | 2700 ms | 3200 ms | APROBADO |
| **PC-IMP-03** | Pedidos al Exterior y Tránsito Aduanero (`importOrderController.ts`, `customsShipmentController.ts`) | 94 | 0 (0.00%) | 4.90 req/s | 1220.7 ms | 960 ms | 3500 ms | 3900 ms | APROBADO |
| **PC-IMP-04** | Despacho DAM y Liquidaciones CDA (`customsController.ts`, `customsSettlementController.ts`) | 96 | 0 (0.00%) | 5.06 req/s | 1153.4 ms | 800 ms | 3400 ms | 3500 ms | APROBADO |
| **PC-IMP-05** | Recepción Física y Costeo NIC 2 (`goodsReceiptController.ts`, `landedCostController.ts`) | 107 | 0 (0.00%) | 5.56 req/s | 1014.7 ms | 800 ms | 2900 ms | 2900 ms | APROBADO |
| **PC-IMP-06** | Contabilidad Aduanera y SIRE Compras (`customsAccountingController.ts`, `customsSirePurchasesController.ts`) | 80 | 0 (0.00%) | 4.24 req/s | 1499.6 ms | 1300 ms | 3100 ms | 3100 ms | APROBADO |

### Módulo de Inventario y Kardex (`locust_inventory.py`) — `597` peticiones, `0` fallos

| Caso | Escenario / Controladores | Peticiones | Fallos | RPS | Promedio | p50 | p95 | p99 | Estado |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **PC-INV-01** | Existencias, Catálogo y Mantenedores SUNAT (`inventoryStocksController.ts`, `inventoryCatalogsController.ts`) | 110 | 0 (0.00%) | 5.79 req/s | 993.4 ms | 710 ms | 3300 ms | 3300 ms | APROBADO |
| **PC-INV-02** | Saldo Inicial Op. 16 y Movimientos Internos (`inventoryOpeningController.ts`, `inventoryMovementsController.ts`) | 92 | 0 (0.00%) | 4.85 req/s | 1200.9 ms | 930 ms | 3600 ms | 3700 ms | APROBADO |
| **PC-INV-03** | Transferencias y Ajustes / Toma Física (`inventoryTransfersController.ts`) | 110 | 0 (0.00%) | 5.93 req/s | 965.0 ms | 790 ms | 2800 ms | 2800 ms | APROBADO |
| **PC-INV-04** | Kardex Valorizado General y Consolidado (`inventoryKardexController.ts`) | 86 | 0 (0.00%) | 4.45 req/s | 1380.0 ms | 1200 ms | 3500 ms | 3500 ms | APROBADO |
| **PC-INV-05** | Libros Oficiales PLE 12.1 / 13.1 (`inventoryPleController.ts`) | 120 | 0 (0.00%) | 6.21 req/s | 876.3 ms | 680 ms | 3000 ms | 3000 ms | APROBADO |
| **PC-INV-06** | Configuración de Costeo e Integración Compras (`inventoryKardexController.ts`, `inventoryPurchasesController.ts`) | 79 | 0 (0.00%) | 4.36 req/s | 1437.4 ms | 1000 ms | 3100 ms | 3200 ms | APROBADO |

### Evidencias Generadas

* **Reportes HTML:** `test/evidencias/carga/html/PC-*.html`
* **Estadísticas CSV:** `test/evidencias/carga/csv/PC-*_stats.csv`, `*_stats_history.csv`, `*_failures.csv`, `*_exceptions.csv`
* **Logs de ejecución:** `test/evidencias/carga/logs/PC-*.log`
* **Resúmenes JSON:** `test/evidencias/carga/json/customs-carga.json`, `inventory-carga.json` y `por-caso/PC-*.json`

---

## 4. Comandos de Terminal para Verificar y Ejecutar las Pruebas

Todos los comandos deben ejecutarse desde la carpeta del backend:

```powershell
cd Sistema-gestion-mype-sunat
```

### 4.1. Requisitos previos y preparación del entorno (paso a paso)

Antes de ejecutar los comandos de Locust, realiza estos **3 pasos** desde `Sistema-gestion-mype-sunat`:

1. **Crear el entorno virtual e instalar Locust** (la carpeta `test/load/.venv/` está en `.gitignore`, por lo que al clonar o cambiar de rama no existe hasta crearla):
   ```powershell
   python -m venv test/load/.venv
   .\test\load\.venv\Scripts\pip.exe install --no-cache-dir --prefer-binary -r test/load/requirements.txt
   ```
   *(Opcional) Si deseas usar `locust` directamente sin anteponer la ruta completa, activa el entorno en tu terminal:*
   ```powershell
   .\test\load\.venv\Scripts\Activate.ps1
   ```

2. **Levantar el backend NestJS en otra terminal** (`http://localhost:3000`):
   * Asegúrate de tener el archivo `.env` configurado con acceso a PostgreSQL.
   * En una segunda terminal dentro de `Sistema-gestion-mype-sunat`, ejecuta:
     ```powershell
     npm run start
     ```
   * Espera a que en consola aparezca el mensaje: **`Servidor corriendo en el puerto: 3000`**.
   * Si el servidor no está levantado, las pruebas `--headless` fallarán por timeout al intentar autenticarse contra `POST /api/v1/auth/login`.

3. **Variables opcionales:** Si usas otro host o credenciales distintas a `admin@mype.pe`, configura `LOCUST_HOST`, `LOCUST_EMAIL`, `LOCUST_PASSWORD`, `LOCUST_TOKEN` o `LOCUST_COMPANY_ID`.

### 4.2. Verificación rápida (sin sobrescribir evidencias)

**Listar escenarios disponibles (sin enviar carga):**
```powershell
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py --list
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py --list
```

**Prueba rápida contra `http://localhost:3000` (sin modificar `test/evidencias/carga/`):**
```powershell
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_01 --headless -H http://localhost:3000 -u 5 -r 5 -t 8s --only-summary
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_01 --headless -H http://localhost:3000 -u 5 -r 5 -t 8s --only-summary
```

### 4.3. Ejecutar pruebas del Módulo de Importaciones (`PC-IMP-01` a `PC-IMP-06`)

```powershell
# PC-IMP-01: Panel General y Catálogos Aduaneros
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-01.html" --csv="test/evidencias/carga/csv/PC-IMP-01" --logfile="test/evidencias/carga/logs/PC-IMP-01.log"

# PC-IMP-02: Proveedores del Exterior y Cotizaciones RFQ
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_02 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-02.html" --csv="test/evidencias/carga/csv/PC-IMP-02" --logfile="test/evidencias/carga/logs/PC-IMP-02.log"

# PC-IMP-03: Pedidos al Exterior y Tránsito Aduanero
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_03 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-03.html" --csv="test/evidencias/carga/csv/PC-IMP-03" --logfile="test/evidencias/carga/logs/PC-IMP-03.log"

# PC-IMP-04: Despacho DAM y Liquidaciones CDA
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_04 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-04.html" --csv="test/evidencias/carga/csv/PC-IMP-04" --logfile="test/evidencias/carga/logs/PC-IMP-04.log"

# PC-IMP-05: Recepción Física y Costeo NIC 2
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_05 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-05.html" --csv="test/evidencias/carga/csv/PC-IMP-05" --logfile="test/evidencias/carga/logs/PC-IMP-05.log"

# PC-IMP-06: Contabilidad Aduanera y SIRE Compras
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_06 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-06.html" --csv="test/evidencias/carga/csv/PC-IMP-06" --logfile="test/evidencias/carga/logs/PC-IMP-06.log"
```

### 4.4. Ejecutar pruebas del Módulo de Inventario y Kardex (`PC-INV-01` a `PC-INV-06`)

```powershell
# PC-INV-01: Existencias, Catálogo y Mantenedores SUNAT
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-01.html" --csv="test/evidencias/carga/csv/PC-INV-01" --logfile="test/evidencias/carga/logs/PC-INV-01.log"

# PC-INV-02: Saldo Inicial Op. 16 y Movimientos Internos
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_02 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-02.html" --csv="test/evidencias/carga/csv/PC-INV-02" --logfile="test/evidencias/carga/logs/PC-INV-02.log"

# PC-INV-03: Transferencias y Ajustes / Toma Física
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_03 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-03.html" --csv="test/evidencias/carga/csv/PC-INV-03" --logfile="test/evidencias/carga/logs/PC-INV-03.log"

# PC-INV-04: Kardex Valorizado General y Consolidado
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_04 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-04.html" --csv="test/evidencias/carga/csv/PC-INV-04" --logfile="test/evidencias/carga/logs/PC-INV-04.log"

# PC-INV-05: Libros Oficiales PLE 12.1 / 13.1
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_05 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-05.html" --csv="test/evidencias/carga/csv/PC-INV-05" --logfile="test/evidencias/carga/logs/PC-INV-05.log"

# PC-INV-06: Configuración de Costeo e Integración Compras
.\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_06 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-06.html" --csv="test/evidencias/carga/csv/PC-INV-06" --logfile="test/evidencias/carga/logs/PC-INV-06.log"
```

### 4.5. Regenerar los resúmenes JSON

```powershell
.\test\load\.venv\Scripts\python.exe test/load/generar_resumenes.py
```
