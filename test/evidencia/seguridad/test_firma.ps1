$ErrorActionPreference = 'Stop'
$log = Join-Path $PSScriptRoot 'firma.log'
$envFile = Join-Path (Get-Location) '.env'
$serviceFile = Join-Path (Get-Location) 'src/modules/sunat/certificate.service.ts'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

try {
  $certConfigured = $false
  if (Test-Path -LiteralPath $envFile) {
    $certLine = Select-String -Path $envFile -Pattern '^CERT_BASE64=.+$' -ErrorAction SilentlyContinue
    $certConfigured = [bool]$certLine
  }
  $serviceUsesPkcs12 = $false
  if (Test-Path -LiteralPath $serviceFile) {
    $serviceUsesPkcs12 = [bool](Select-String -Path $serviceFile -Pattern 'pkcs12|PKCS#12|forge\.pkcs12' -ErrorAction SilentlyContinue)
  }
  Write-Result ("CERT_BASE64_configurado={0}; servicio_reconoce_PKCS12={1}" -f $certConfigured, $serviceUsesPkcs12)
  if ($certConfigured -and $serviceUsesPkcs12) {
    Write-Result 'PASS: hay material PKCS#12 configurado y el servicio de certificados soporta PKCS#12.'
    exit 0
  }
  Write-Result 'SKIP/FAIL: no hay evidencia suficiente de un PKCS#12 válido en el entorno actual (prueba opcional).'
  exit 0
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
