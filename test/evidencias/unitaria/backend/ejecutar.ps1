param(
  [string]$Node = 'node'
)

$ErrorActionPreference = 'Stop'
$env:NODE_ENV = 'test'

& $Node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/unit
exit $LASTEXITCODE
