$ErrorActionPreference = 'Stop'
$log = Join-Path $PSScriptRoot 'scrypt.log'
$source = Join-Path (Get-Location) 'src/modules/auth/infrastructure/security/nativeCryptoHasherAdapter.ts'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

try {
  if (-not (Test-Path -LiteralPath $source)) {
    Write-Result "FAIL: no se encontró $source"
    exit 1
  }
  $content = Get-Content -LiteralPath $source -Raw
  $salt16 = $content -match 'randomBytes\(16\)'
  $derive64 = $content -match 'scryptSync\(plainText,\s*salt,\s*64\)'
  $timingSafe = $content -match 'timingSafeEqual'
  Write-Result ("salt_16_bytes={0}; scrypt_64_bytes={1}; timingSafeEqual={2}" -f $salt16, $derive64, $timingSafe)
  if ($salt16 -and $derive64 -and $timingSafe) {
    Write-Result 'PASS: contraseñas derivadas con scrypt, sal aleatoria de 16 bytes y clave derivada de 64 bytes.'
    exit 0
  }
  Write-Result 'FAIL: no se encontraron todas las garantías esperadas en el hasher.'
  exit 1
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
