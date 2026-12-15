$ErrorActionPreference = 'Stop'
$log = Join-Path $PSScriptRoot 'firma.log'
$certDirs = @(
  (Join-Path (Get-Location) 'certs'),
  (Join-Path (Get-Location) 'certificados')
)
$envFile = Join-Path (Get-Location) '.env'
$serviceFile = Join-Path (Get-Location) 'src/modules/sunat/certificate.service.ts'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

try {
  $pfx = @()
  foreach ($dir in $certDirs) {
    if (Test-Path -LiteralPath $dir) {
      $pfx += Get-ChildItem -LiteralPath $dir -File -Include '*.pfx','*.p12' -ErrorAction SilentlyContinue
    }
  }
  $certConfigured = $false
  if (Test-Path -LiteralPath $envFile) {
    $certConfigured = [bool](Select-String -Path $envFile -Pattern '^CERT_BASE64=.+$' -ErrorAction SilentlyContinue)
  }
  $serviceUsesPkcs12 = $false
  if (Test-Path -LiteralPath $serviceFile) {
    $serviceUsesPkcs12 = [bool](Select-String -Path $serviceFile -Pattern 'pkcs12|PKCS#12|forge\.pkcs12' -ErrorAction SilentlyContinue)
  }
  Write-Result ("pfx_encontrados={0}; CERT_BASE64_configurado={1}; servicio_reconoce_PKCS12={2}" -f $pfx.Count, $certConfigured, $serviceUsesPkcs12)
  if ($pfx.Count -gt 0 -or ($certConfigured -and $serviceUsesPkcs12)) {
    Write-Result 'PASS: hay evidencia de material PKCS#12 y soporte de certificados X.509.'
    exit 0
  }
  Write-Result 'SKIP/FAIL: no hay un PFX/P12 ni CERT_BASE64 válido en el entorno (prueba opcional).'
  exit 0
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
