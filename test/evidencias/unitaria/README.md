# Evidencia de Pruebas Unitarias — Módulo M1 (`invoices`)

## Escenario

Ejecución secuencial completa (`--runInBand`) de la suite unitaria del módulo M1 (`test/unit/invoices`) sobre `origin/main` sincronizado (`81aaa020` + ajustes de las Partes A y B), bajo entorno Windows (`win32`):

- `.gitattributes` incluye `assets/sunat-sfs/** -text` y los archivos de `assets/sunat-sfs/` se mantienen en LF para preservar las huellas SHA-256 verificadas por `ta31-xsl-oficial.spec.ts`.
- `sunatSfsRuntime.ts` (`sfsPythonCommand()`) resuelve `py` en Windows (`Python 3.11.9` + `lxml`) y `scripts/m1/validate_sfs.py` convierte URIs `file:` a rutas Windows manteniendo intacto `is_relative_to(self.commons)`.
- `test/unit/invoices/8f-retention-seed-source.spec.ts` conserva el symlink directo cuando el sistema lo permite y usa `junction` NTFS hacia `scripts/data` en Windows sin privilegios elevados (`EPERM`), ejecutando realmente `realpathSync` sin omitir el caso.
- `test/unit/invoices/ta70-sfs.spec.ts` ejecuta el caso de timeout en Windows mediante `sitecustomize.py` temporal en `PYTHONPATH` sobre el ejecutable Python real, manteniendo el script shebang en sistemas POSIX sin omitir el caso.
- `test:evidencias:unitaria` utiliza `--runInBand` para evitar contención de CPU/E/S al compilar XSD/XSLT con Python en paralelo.

## Datos técnicos

- **Módulo evaluado:** M1 (`test/unit/invoices`)
- **Comando de ejecución:** `npm run test:evidencias:unitaria`
  - Expansión en `package.json`: `node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/unit/invoices --json --outputFile=test/evidencias/unitaria/resultados.json`
- **Configuración Jest:** `jest.config.ts` (`testRegex: '.*\\.spec\\.ts$'`, `setupFiles: ['<rootDir>/test/setup.ts']`)
- **Runtime:** Node.js `v26.13.0`, Jest `30.5.2`, Python `3.11.9` (`py`) sobre Windows (`win32`)
- **Timestamp de inicio (UTC):** `2026-12-09T17:23:33.721Z`
- **Archivo JSON generado:** `test/evidencias/unitaria/resultados.json`
- **Tabulación derivada:** `test/evidencias/tabulacion.md`
- **Regresión cruzada en terceros (`customs`):** `test/unit/customs` aprobó `57/57` suites (`280/280` casos)

## Salidas

- **Suites ejecutadas:** 172 totales — **172 pasadas**, **0 fallidas**, **0 omitidas**
- **Casos ejecutados:** 2466 totales — **2466 pasados**, **0 fallidos**, **0 omitidos** (tasa de aprobación de casos: **100.00%**)
- **Snapshots:** 12 totales — **12 pasados**, 0 sin coincidencia
- **Duración registrada:** 385.55 s
- **Código de salida del proceso:** `0` (`success: true`)

## Resultado

- **Estado reportado por Jest:** **PASS** (`172/172` suites aprobadas; `2466/2466` casos aprobados; `12/12` snapshots aprobados).
- Toda la suite unitaria del módulo M1 ejecuta y aprueba al 100% en Windows sin casos fallidos ni omitidos.
