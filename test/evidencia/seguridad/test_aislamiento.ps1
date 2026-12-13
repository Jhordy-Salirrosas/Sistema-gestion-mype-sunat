$ErrorActionPreference = 'Stop'
$base = if ($env:SIRE_API_URL) { $env:SIRE_API_URL.TrimEnd('/') } else { 'http://localhost:3000/api/v1' }
$log = Join-Path $PSScriptRoot 'aislamiento.log'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

function Login([string]$email, [string]$password) {
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  $session = Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json' -Body $body
  if (-not $session.accessToken) { throw "Login sin accessToken para $email" }
  return $session.accessToken
}

try {
  if (-not $env:SIRE_ADMIN_EMAIL -or -not $env:SIRE_ADMIN_PASSWORD) {
    Write-Result 'SKIP: faltan SIRE_ADMIN_EMAIL/SIRE_ADMIN_PASSWORD para la prueba de aislamiento.'
    exit 0
  }
  if (-not $env:SIRE_OTHER_COMPANY_ID) {
    Write-Result 'SKIP: falta SIRE_OTHER_COMPANY_ID para probar acceso cruzado.'
    exit 0
  }

  $adminToken = Login $env:SIRE_ADMIN_EMAIL $env:SIRE_ADMIN_PASSWORD
  if ($env:SIRE_TOKEN_B) {
    $secondToken = $env:SIRE_TOKEN_B
    $secondRole = 'TOKEN_B'
  } elseif ($env:SIRE_CONTADOR_EMAIL -and $env:SIRE_CONTADOR_PASSWORD) {
    $secondToken = Login $env:SIRE_CONTADOR_EMAIL $env:SIRE_CONTADOR_PASSWORD
    $secondRole = 'CONTADOR'
  } else {
    Write-Result 'SKIP: falta SIRE_TOKEN_B o credenciales del segundo usuario.'
    exit 0
  }

  $adminStatus = Invoke-RestMethod -Uri "$base/sire/configuracion/status" -Headers @{ Authorization = "Bearer $adminToken" } -Method Get
  Write-Result ("TOKEN_A status=200 configured={0}" -f [bool]$adminStatus.configured)

  $crossStatus = $null
  try {
    $crossStatus = Invoke-RestMethod -Uri "$base/sire/configuracion/status?companyId=$($env:SIRE_OTHER_COMPANY_ID)" -Headers @{ Authorization = "Bearer $secondToken" } -Method Get
    Write-Result ("TOKEN_B({0}) status=200 configured={1}" -f $secondRole, [bool]$crossStatus.configured)
    Write-Result 'FAIL: el segundo token pudo consultar con un companyId ajeno.'
    exit 1
  } catch {
    $statusCode = $null
    if ($_.Exception.Response) {
      $statusCode = [int]$_.Exception.Response.StatusCode
    }
    if ($statusCode -eq 403 -or $statusCode -eq 401) {
      Write-Result ("PASS: acceso cruzado rechazado con HTTP {0}; no se devolvieron datos de la otra empresa." -f $statusCode)
      exit 0
    }
    Write-Result ("FAIL: se esperaba 401/403 y se obtuvo {0}." -f $statusCode)
    exit 1
  }
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
