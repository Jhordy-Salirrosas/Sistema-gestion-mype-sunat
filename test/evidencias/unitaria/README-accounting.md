# Evidencias de pruebas Unitarias — Contabilidad

Resultado de la corrida: **294/294 pruebas aprobadas** en 40 suites.

## Estructura

```
test/evidencias/unitaria/
├── json/customs.json          Importaciones (compañero)
├── json/inventory.json        Inventario y Kardex (compañero)
├── json/accounting.json       Contabilidad (este módulo)
└── README.md
```

## Cómo ejecutar

```powershell
cd Sistema-gestion-mype-sunat
npm test -- test/unit/accounting
```

Resultado esperado: **40 suites y 294 pruebas aprobadas**. No requiere base de datos.

## Cómo se generan

```powershell
cd Sistema-gestion-mype-sunat
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand `
  test/unit/accounting --json --outputFile=test/evidencias/unitaria/json/accounting.json
```

## Datos de la corrida

* **Suites:** 40 — todas aprobadas.
* **Pruebas:** 294 — todas aprobadas.
* **Duración:** 14.8 s.
* **Archivo JSON:** `json/accounting.json`.

## Requisitos

* Node.js 24 y Jest con `--experimental-vm-modules`.
* No requiere PostgreSQL: las unitarias usan dobles de Prisma.
