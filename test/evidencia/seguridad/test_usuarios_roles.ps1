$ErrorActionPreference = 'Stop'
$base = if ($env:SIRE_API_URL) { $env:SIRE_API_URL.TrimEnd('/') } else { 'http://localhost:3000/api/v1' }
$log = Join-Path $PSScriptRoot 'usuarios_roles.log'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

function Get-JwtPayload([string]$token) {
  $part = $token.Split('.')[1].Replace('-', '+').Replace('_', '/')
  while ($part.Length % 4) { $part += '=' }
  return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json
}

$stamp = Get-Date -Format 'yyyyMMddHHmmss'
$email = if ($env:SIRE_REGISTER_EMAIL) { $env:SIRE_REGISTER_EMAIL } else { "test_user_$stamp@mype.pe" }
$password = if ($env:SIRE_REGISTER_PASSWORD) { $env:SIRE_REGISTER_PASSWORD } else { 'TestSeguro2026!#' }
$ruc = if ($env:SIRE_REGISTER_RUC) { $env:SIRE_REGISTER_RUC } else { '20100070970' }
$registerBody = @{
  ruc = $ruc
  legalName = 'EMPRESA PRUEBA SEGURIDAD S.A.C.'
  tradeName = 'PRUEBA SEGURIDAD'
  solUser = 'TEST_SEGURIDAD'
  solPassword = 'TestSolSeguridad2026'
  fullName = 'Usuario Prueba Seguridad'
  email = $email
  password = $password
} | ConvertTo-Json

try {
  $registerStatus = $null
  try {
    $register = Invoke-WebRequest -Uri "$base/auth/register" -Method Post -ContentType 'application/json' -Body $registerBody -UseBasicParsing
    $registerStatus = [int]$register.StatusCode
    Write-Result ("REGISTER status={0}; email={1}" -f $registerStatus, $email)
  } catch {
    $registerStatus = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
    Write-Result ("REGISTER status={0}; email={1}" -f $registerStatus, $email)
    throw
  }

  $loginBody = @{ email = $email; password = $password } | ConvertTo-Json
  $session = Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json' -Body $loginBody
  if (-not $session.accessToken) { throw 'Login sin accessToken.' }
  $payload = Get-JwtPayload $session.accessToken
  Write-Result ("LOGIN status=200; role={0}; companyId={1}" -f $payload.role, $payload.companyId)
  if ($payload.role -ne 'FACTURADOR') {
    Write-Result ("FAIL: se esperaba rol FACTURADOR y se obtuvo {0}." -f $payload.role)
    exit 1
  }

  try {
    Invoke-WebRequest -Uri "$base/sire/mapeo-contable" -Headers @{ Authorization = "Bearer $($session.accessToken)" } -Method Get -UseBasicParsing | Out-Null
    Write-Result 'FAIL: el usuario pudo acceder a /sire/mapeo-contable.'
    exit 1
  } catch {
    $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
    $reader = New-Object IO.StreamReader($_.Exception.Response.GetResponseStream())
    $body = $reader.ReadToEnd() | ConvertFrom-Json
    Write-Result ("ACCESO_MAPEO status={0}; message={1}" -f $code, $body.message)
    if ($code -eq 403 -and $body.message -eq 'Acceso denegado: Se requiere uno de los roles [ADMIN, ADMINISTRADOR]') {
      Write-Result 'PASS: creación, login con rol y denegación RBAC verificados.'
      exit 0
    }
    Write-Result 'FAIL: el acceso no devolvió el 403 esperado.'
    exit 1
  }
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
}
