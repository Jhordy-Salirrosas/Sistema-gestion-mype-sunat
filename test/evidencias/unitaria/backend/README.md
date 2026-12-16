# Evidencia — suite unitaria del backend

**Ejecución:** 16/12/2026. **Runtime:** Node 24.24.0, Jest con `--runInBand`. **Comando:**

```powershell
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/unit
```

**Resultado:** 422 suites / 4 305 pruebas / 12 snapshots, todo PASS; salida del proceso `EXIT=0`. La corrida tardó 301,279 s.
**Log:** [`unitarias.log`](unitarias.log). Se redactaron las credenciales demo que imprimen los logs del seed.
**Script:** [`ejecutar.ps1`](ejecutar.ps1) (equivalente al comando anterior; acepta `-Node` para indicar el ejecutable).

Esta suite cubre todo el backend, incluidos los módulos de compras y ventas. El detalle de pruebas por módulo está en `test/unit`.
