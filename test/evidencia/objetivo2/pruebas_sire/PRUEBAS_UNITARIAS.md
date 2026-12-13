# Pruebas Unitarias — Módulo SIRE

**Proyecto:** SYNC-SUNAT  
**Fecha de ejecución:** 10 de diciembre de 2026  
**Entorno:** Local / CI  
**Herramientas:** Jest 30 (backend), Vitest 5 (frontend)

## 1. Resumen de resultados

| Capa | Archivos/Suites | Tests aprobados | Tests fallidos | Tests omitidos | Cobertura statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Backend | 464 suites (30 omitidas) | 4,669 | 0 | 172 | 94.08% | 82.59% | 91.62% | 95.65% |
| Frontend | 237 archivos | 1,773 | 0 | 0 | 75.99% | 73.16% | 67.76% | 77.67% |

- Comando backend: `npm run test -- --runInBand --coverage`
- Comando frontend: `npm run test -- --coverage`
- Reporte HTML backend: `coverage/lcov-report/index.html`
- Reporte de cobertura frontend: `coverage/index.html`

## 2. Cobertura backend por carpeta

| Carpeta | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `src/common` | 97.14% | 85% | 95.24% | 97.39% |
| `src/config` | 98.9% | 84.91% | 100% | 98.73% |
| `src/database` | 92.86% | 0% | 50% | 90% |
| `src/modules/accounting` | 95.61% | 80.87% | 93.88% | 96.61% |
| `src/modules/auth` | 92.78% | 79.81% | 90.63% | 94.95% |
| `src/modules/collections` | 90.03% | 74.05% | 79.07% | 95.42% |
| `src/modules/customs` | 94.63% | 73.88% | 93.31% | 95.15% |
| `src/modules/expenses` | 88.5% | 71.43% | 76.32% | 93.65% |
| `src/modules/inventory` | 91.86% | 80.39% | 83.82% | 94.27% |
| `src/modules/invoices` | 93.44% | 86.09% | 91.66% | 95.34% |
| `src/modules/purchases` | 91.33% | 74.87% | 85.12% | 95.36% |
| `src/modules/resilience` | 84.29% | 78.18% | 78.74% | 84.94% |
| `src/modules/sales` | 93.33% | 79.12% | 79.49% | 100% |
| **`src/modules/sire`** | **98.87%** | **90.14%** | **97.76%** | **99.03%** |
| `src/modules/sunat` | 96.68% | 87.61% | 95.83% | 97.27% |

## 3. Cobertura frontend por carpeta

| Carpeta | Statements | Branches | Functions | Lines |
|---|---:|---:|---:|---:|
| `src/components` | 66.09% | 63.08% | 67.42% | 67.32% |
| `src/config` | 62.5% | 83.33% | 0% | 62.5% |
| `src/context` | 80.9% | 58% | 84.62% | 82.14% |
| `src/hooks` | 100% | 100% | 100% | 100% |
| `src/lib` | 63.12% | 61.23% | 54.55% | 63.89% |
| `src/modules/accounting` | 54.6% | 54.34% | 43.57% | 57.35% |
| `src/modules/auth` | 81.69% | 77.45% | 74.18% | 81.61% |
| `src/modules/company` | 74.21% | 59.33% | 63.83% | 76.76% |
| `src/modules/customs` | 63.84% | 67.9% | 44.69% | 64.73% |
| `src/modules/expenses` | 11.11% | 0% | 0% | 11.11% |
| `src/modules/inventory` | 23.04% | 40.93% | 15.85% | 23.68% |
| `src/modules/invoices` | 91.32% | 86.1% | 90.83% | 93.73% |
| `src/modules/purchases` | 54.17% | 51.94% | 40.35% | 54.95% |
| `src/modules/resilience` | 51.18% | 35.56% | 41.38% | 51.47% |
| `src/modules/sales` | 54.17% | 42.72% | 41.67% | 64.93% |
| **`src/modules/sire`** | **74.09%** | **57.92%** | **78.23%** | **77.64%** |
| `src/routes` | 59.3% | 74.51% | 13.95% | 93.33% |
| `src/stores` | 75% | 66.67% | 69.23% | 75% |

## 4. Build y lint

- Backend `npm run build`: **OK**.
- Backend `npm run lint`: **OK** (5 warnings preexistentes, 0 errores).
- Frontend `npm run build`: **OK** (`vite build` en 2.52 s).
- Frontend lint específico `npx eslint src/modules/sire`: **OK** (0 errores).
- Frontend lint global `npm run lint`: **FALLA** con 213 errores y 28 warnings en módulos ajenos al SIRE (inventario, facturación, compras, etc.). No se modificaron esos archivos por la regla de alcance.

## 5. Observaciones

La cobertura de `src/modules/sire` es alta en backend. En frontend, el módulo SIRE tiene cobertura de 74.09% en statements y 57.92% en branches; la cobertura global se ve reducida por otros módulos del frontend que no forman parte de esta prueba.
