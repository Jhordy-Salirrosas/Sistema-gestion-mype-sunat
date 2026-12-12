# Evidencias de Pruebas de Carga Determinísticas (Locust) — Importaciones e Inventario / Kardex

* **Herramienta:** Locust `2.46.0` (`test/load/.venv`)
* **Entorno:** Backend NestJS local (`http://localhost:3000`) + PostgreSQL
* **Scripts determinísticos:**
  * Común: `test/load/comun.py` (`wait_time = constant(0.5)`, autenticación JWT única cacheada, cero `random`)
  * Importaciones: `test/load/locust_customs.py` (`PC-IMP-01` a `PC-IMP-06`)
  * Inventario y Kardex: `test/load/locust_inventory.py` (`PC-INV-01` a `PC-INV-06`)
  * Generador JSON: `test/load/generar_resumenes.py`
* **Directorio de ejecución:** `cd Sistema-gestion-mype-sunat`
* **Carpetas de evidencias:**
  * Reportes HTML: `html/PC-*.html` (`12` archivos)
  * Estadísticas CSV: `csv/PC-*_stats.csv`, `*_stats_history.csv`, `*_failures.csv`, `*_exceptions.csv`
  * Logs: `logs/PC-*.log`
  * Reportes JSON: `json/customs-carga.json`, `json/inventory-carga.json` y `json/por-caso/PC-*.json` (`12` archivos)

---

## Comandos individuales determinísticos (`-u 10 -r 5 -t 20s`)

### 1. Módulo de Importaciones (`test/load/locust_customs.py`)
* **`PC-IMP-01`** (Panel General y Catálogos Aduaneros):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-01.html" --csv="test/evidencias/carga/csv/PC-IMP-01" --logfile="test/evidencias/carga/logs/PC-IMP-01.log"
  ```
* **`PC-IMP-02`** (Proveedores del Exterior y Cotizaciones RFQ):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_02 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-02.html" --csv="test/evidencias/carga/csv/PC-IMP-02" --logfile="test/evidencias/carga/logs/PC-IMP-02.log"
  ```
* **`PC-IMP-03`** (Pedidos al Exterior y Tránsito Aduanero):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_03 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-03.html" --csv="test/evidencias/carga/csv/PC-IMP-03" --logfile="test/evidencias/carga/logs/PC-IMP-03.log"
  ```
* **`PC-IMP-04`** (Despacho DAM y Liquidaciones CDA):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_04 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-04.html" --csv="test/evidencias/carga/csv/PC-IMP-04" --logfile="test/evidencias/carga/logs/PC-IMP-04.log"
  ```
* **`PC-IMP-05`** (Recepción Física y Costeo NIC 2):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_05 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-05.html" --csv="test/evidencias/carga/csv/PC-IMP-05" --logfile="test/evidencias/carga/logs/PC-IMP-05.log"
  ```
* **`PC-IMP-06`** (Contabilidad Aduanera y SIRE Compras):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_customs.py Usuario_PC_IMP_06 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-IMP-06.html" --csv="test/evidencias/carga/csv/PC-IMP-06" --logfile="test/evidencias/carga/logs/PC-IMP-06.log"
  ```

### 2. Módulo de Inventario y Kardex (`test/load/locust_inventory.py`)
* **`PC-INV-01`** (Existencias, Catálogo y Mantenedores SUNAT):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_01 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-01.html" --csv="test/evidencias/carga/csv/PC-INV-01" --logfile="test/evidencias/carga/logs/PC-INV-01.log"
  ```
* **`PC-INV-02`** (Saldo Inicial Op. 16 y Movimientos Internos):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_02 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-02.html" --csv="test/evidencias/carga/csv/PC-INV-02" --logfile="test/evidencias/carga/logs/PC-INV-02.log"
  ```
* **`PC-INV-03`** (Transferencias y Ajustes / Toma Física):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_03 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-03.html" --csv="test/evidencias/carga/csv/PC-INV-03" --logfile="test/evidencias/carga/logs/PC-INV-03.log"
  ```
* **`PC-INV-04`** (Kardex Valorizado General y Consolidado):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_04 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-04.html" --csv="test/evidencias/carga/csv/PC-INV-04" --logfile="test/evidencias/carga/logs/PC-INV-04.log"
  ```
* **`PC-INV-05`** (Libros Oficiales PLE 12.1 / 13.1):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_05 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-05.html" --csv="test/evidencias/carga/csv/PC-INV-05" --logfile="test/evidencias/carga/logs/PC-INV-05.log"
  ```
* **`PC-INV-06`** (Configuración de Costeo e Integración Compras):
  ```powershell
  .\test\load\.venv\Scripts\locust.exe -f test/load/locust_inventory.py Usuario_PC_INV_06 --headless -H http://localhost:3000 -u 10 -r 5 -t 20s --html="test/evidencias/carga/html/PC-INV-06.html" --csv="test/evidencias/carga/csv/PC-INV-06" --logfile="test/evidencias/carga/logs/PC-INV-06.log"
  ```

### 3. Regenerar JSONs por caso y por módulo
```powershell
.\test\load\.venv\Scripts\python.exe test/load/generar_resumenes.py
```

---

## 3. Carga — Contabilidad (`PC-CON-01` a `PC-CON-06`)

* **Script:** `test/load/locust_accounting.py` (6 escenarios, 22 pasos sobre los 14 endpoints de consulta del módulo)
* **Generador de resúmenes:** `test/load/generar_resumenes_accounting.py`
* **Ejecución:**
  ```powershell
  cd Sistema-gestion-mype-sunat
  .\test\load\.venv\Scripts\Activate.ps1
  locust -f test/load/locust_accounting.py Usuario_PC_CON_01 --headless -u 10 -r 5 -t 20s `
    --host http://localhost:3000 --html test/evidencias/carga/html/PC-CON-01.html `
    --csv test/evidencias/carga/csv/PC-CON-01
  ```
* **Capturas:** `html/PC-CON-*.html` (6 reportes)
* **CSV:** `csv/PC-CON-*` (24 archivos)
* **JSON:** `json/accounting-carga.json` y `json/por-caso/PC-CON-*.json` (6 archivos)
* **Logs:** `logs/PC-CON-*.log` (6 archivos)
* **Resultado:** 874 peticiones, 0 fallos
* **Entorno de esta corrida:** despliegue en Render (`https://sistema-mype-sunat-back.onrender.com`) sobre la misma base PostgreSQL; el backend local no estaba disponible por falta de `.env`.

* `PC-CON-01` · Catálogo de cuentas, tesorería, reglas y mapeos: `locust -f test/load/locust_accounting.py Usuario_PC_CON_01 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-01.html` · `json/por-caso/PC-CON-01.json` (163 reqs, 0 fallos, p95 1600 ms)
* `PC-CON-02` · Libro Diario por período (219, 43 y 1 asiento): `locust -f test/load/locust_accounting.py Usuario_PC_CON_02 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-02.html` · `json/por-caso/PC-CON-02.json` (180 reqs, 0 fallos, p95 1500 ms)
* `PC-CON-03` · Libro Mayor por cuenta, con y sin consolidado: `locust -f test/load/locust_accounting.py Usuario_PC_CON_03 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-03.html` · `json/por-caso/PC-CON-03.json` (93 reqs, 0 fallos, p95 2500 ms)
* `PC-CON-04` · Balance de comprobación, resultados y balance general: `locust -f test/load/locust_accounting.py Usuario_PC_CON_04 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-04.html` · `json/por-caso/PC-CON-04.json` (156 reqs, 0 fallos, p95 1600 ms)
* `PC-CON-05` · Períodos, vista previa del cierre y auditoría: `locust -f test/load/locust_accounting.py Usuario_PC_CON_05 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-05.html` · `json/por-caso/PC-CON-05.json` (112 reqs, 0 fallos, p95 2500 ms)
* `PC-CON-06` · Conciliación de IGV, mapeos y validación del PLE: `locust -f test/load/locust_accounting.py Usuario_PC_CON_06 --headless -u 10 -r 5 -t 20s` → `html/PC-CON-06.html` · `json/por-caso/PC-CON-06.json` (170 reqs, 0 fallos, p95 1500 ms)
