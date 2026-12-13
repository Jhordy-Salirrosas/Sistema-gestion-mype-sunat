$ErrorActionPreference = 'Stop'
$base = if ($env:SIRE_API_URL) { $env:SIRE_API_URL.TrimEnd('/') } else { 'http://localhost:3000/api/v1' }
$log = Join-Path $PSScriptRoot 'errores.log'
$bodyFile = Join-Path $env:TEMP ('sire-error-' + [guid]::NewGuid().ToString('N') + '.json')
$url = "$base/endpoint-inexistente-rfc7807"

function Write-Result([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
  Add-Content -LiteralPath $log -Value $line -Encoding UTF8
  Write-Output $line
}

try {
  $status = curl.exe -sS -m 20 -o $bodyFile -w '%{http_code}' $url
  $raw = if (Test-Path -LiteralPath $bodyFile) { Get-Content -LiteralPath $bodyFile -Raw } else { '' }
  $problem = $null
  try { $problem = $raw | ConvertFrom-Json } catch { }
  $fields = @('type', 'title', 'status', 'detail', 'instance')
  $present = @()
  if ($problem) {
    foreach ($field in $fields) {
      if ($null -ne $problem.$field) { $present += $field }
    }
  }
  Write-Result ("HTTP={0}; fields={1}" -f $status, ($present -join ','))
  if ($problem) {
    Write-Result ("type={0}; title={1}; status={2}; detail={3}; instance={4}" -f $problem.type, $problem.title, $problem.status, $problem.detail, $problem.instance)
  }
  if ($status -eq '404' -and $present.Count -eq 5) {
    Write-Result 'PASS: el error cumple RFC 7807 (Problem Details).'
    exit 0
  }
  Write-Result 'FAIL: el error no cumple el contrato RFC 7807 esperado.'
  exit 1
} catch {
  Write-Result ("ERROR: {0}" -f $_.Exception.Message)
  exit 1
} finally {
  Remove-Item -LiteralPath $bodyFile -Force -ErrorAction SilentlyContinue
}
