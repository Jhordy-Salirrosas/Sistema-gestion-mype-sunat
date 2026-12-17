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
