$ErrorActionPreference = 'Stop'
$base = if ($env:SIRE_API_URL) { $env:SIRE_API_URL.TrimEnd('/') } else { 'http://localhost:3000/api/v1' }
$log = Join-Path $PSScriptRoot 'scrypt.log'
$source = Join-Path (Get-Location) 'src/modules/auth/infrastructure/security/nativeCryptoHasherAdapter.ts'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

try {
  $content = Get-Content -LiteralPath $source -Raw
  $salt16 = $content -match 'randomBytes\(16\)'
  $derive64 = $content -match 'scryptSync\(plainText,\s*salt,\s*64\)'
  $timingSafe = $content -match 'timingSafeEqual'
  Write-Result ("salt_16_bytes={0}; scrypt_64_bytes={1}; timingSafeEqual={2}" -f $salt16, $derive64, $timingSafe)

  if ($env:SIRE_ADMIN_EMAIL -and $env:SIRE_ADMIN_PASSWORD) {
    $body = @{ email = $env:SIRE_ADMIN_EMAIL; password = $env:SIRE_ADMIN_PASSWORD } | ConvertTo-Json
    $response = Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json' -Body $body
    $serialized = $response | ConvertTo-Json -Depth 10
    $passwordLeak = $serialized -match 'password|solPassword|clientSecret'
    Write-Result ("login_status=200; respuesta_contiene_password={0}" -f $passwordLeak)
    if ($passwordLeak) { throw 'La respuesta de login contiene un campo de contraseña.' }
  } else {
    Write-Result 'LOGIN_SKIP: faltan SIRE_ADMIN_EMAIL/SIRE_ADMIN_PASSWORD.'
  }

  if ($salt16 -and $derive64 -and $timingSafe) {
    Write-Result 'PASS: scrypt con sal de 16 bytes, derivación de 64 bytes y comparación timing-safe.'
    exit 0
  }
  Write-Result 'FAIL: el hasher no cumple el contrato scrypt esperado.'
  exit 1
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
