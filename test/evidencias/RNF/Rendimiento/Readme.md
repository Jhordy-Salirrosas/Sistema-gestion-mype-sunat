# Evidencias RNF de Rendimiento

Cada ejecución conserva sus artefactos dentro de una carpeta única con corrida
identificada. Los scripts generan JSON, logs, CSV y manifiestos de ambiente sin
guardar credenciales.

```text
Rendimiento/
├── README.md
├── ambiente/                         # Logs de preparación PostgreSQL
├── ejecuciones/
│   ├── api-real/<invoice|validation|ple|sire|mixed>/corrida-*/
│   │   ├── logs/                     # API, k6 y reset de base de datos
│   │   ├── json/                     # Resumen/raw de k6 y resultado
│   │   ├── csv/                      # Muestreo de memoria y CPU
│   │   ├── ambiente/                 # Manifiesto y checksums
│   │   └── report.md
│   ├── local-controlada/sire-reconciliation/corrida-*/
│   │   ├── logs/
│   │   ├── json/
│   │   ├── csv/
│   │   ├── ambiente/
│   │   └── report.md
│   └── resiliencia/corrida-*/
│       ├── logs/
│       ├── json/
│       └── ambiente/
└── resumen/                           # Consolidado de las repeticiones
    ├── api-real.json
    ├── api-verificacion-abreviada.json
    ├── sire-rule.json
    └── resiliencia.json
```

Los resultados son evidencia de los alcances que describe
`test/RNF/Rendimiento/Readme.md`; no se extrapolan a rutas no medidas.
En `invoice`, el JSON `k6-summary.json` redacta el JWT sintético de setup;
los logs y manifiestos no deben contener credenciales ni tokens.
Si una corrida se interrumpe, `json/interruption.json` registra que los datos
raw son parciales y que no existe un veredicto de aceptación para esa ejecución.