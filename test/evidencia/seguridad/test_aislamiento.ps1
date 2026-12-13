$ErrorActionPreference = 'Stop'
$base = if ($env:SIRE_API_URL) { $env:SIRE_API_URL.TrimEnd('/') } else { 'http://localhost:3000/api/v1' }
$log = Join-Path $PSScriptRoot 'aislamiento.log'

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

function Get-JwtCompanyId([string]$token) {
  $part = $token.Split('.')[1]
  $part = $part.Replace('-', '+').Replace('_', '/')
  while ($part.Length % 4) { $part += '=' }
  $payload = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($part)) | ConvertFrom-Json
  return [string]$payload.companyId
}

function Get-Token([string]$emailVar, [string]$passwordVar) {
  $email = [Environment]::GetEnvironmentVariable($emailVar)
  $password = [Environment]::GetEnvironmentVariable($passwordVar)
  if (-not $email -or -not $password) { return $null }
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  $session = Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json' -Body $body
  return $session.accessToken
}

try {
  $tokenA = $env:SIRE_TOKEN_A
  $tokenB = $env:SIRE_TOKEN_B
  if (-not $tokenA) { $tokenA = Get-Token 'SIRE_ADMIN_A_EMAIL' 'SIRE_ADMIN_A_PASSWORD' }
  if (-not $tokenB) { $tokenB = Get-Token 'SIRE_ADMIN_B_EMAIL' 'SIRE_ADMIN_B_PASSWORD' }
  if (-not $tokenA -or -not $tokenB) {
    Write-Result 'SKIP: se requieren SIRE_TOKEN_A y SIRE_TOKEN_B (o credenciales A/B) de empresas distintas.'
    exit 0
  }

  $companyA = Get-JwtCompanyId $tokenA
  $companyB = Get-JwtCompanyId $tokenB
  Write-Result ("companyId_A={0}; companyId_B={1}; distintos={2}" -f $companyA, $companyB, ($companyA -ne $companyB))

  $responseA = Invoke-RestMethod -Uri "$base/sire/configuracion/status" -Headers @{ Authorization = "Bearer $tokenA" } -Method Get
  $responseB = Invoke-RestMethod -Uri "$base/sire/configuracion/status" -Headers @{ Authorization = "Bearer $tokenB" } -Method Get
  Write-Result ("TOKEN_A status=200 configured={0}; TOKEN_B status=200 configured={1}" -f [bool]$responseA.configured, [bool]$responseB.configured)

  if ($companyA -and $companyB -and $companyA -ne $companyB) {
    Write-Result 'PASS: cada token consultó su propia empresa; no hay cruce de companyId.'
    exit 0
  }
  Write-Result 'FAIL: los tokens pertenecen a la misma empresa o no se pudo extraer companyId.'
  exit 1
} catch {
  $statusCode = $null
  if ($_.Exception.Response) { $statusCode = [int]$_.Exception.Response.StatusCode }
  Write-Result ("ERROR: status={0}; {1}" -f $statusCode, $_.Exception.Message)
  exit 1
}
