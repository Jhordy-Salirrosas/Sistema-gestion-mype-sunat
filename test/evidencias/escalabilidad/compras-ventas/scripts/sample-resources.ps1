param(
  [string]$Out = "resources.csv",
  [int]$Seconds = 120,
  [int]$IntervalMs = 2000,
  [string]$Container = "dsh-ci-pg",
  [string]$Ports = "3201,3202,3203,3204"
)

$portList = $Ports.Split(',') | ForEach-Object { [int]$_.Trim() }
$rows = New-Object System.Collections.Generic.List[string]
$rows.Add("timestamp,port,pid,cpu_seconds,rss_mb,db_cpu_percent,db_mem_usage,db_connections")
$end = (Get-Date).AddSeconds($Seconds)
while ((Get-Date) -lt $end) {
  $ts = (Get-Date).ToString('o')
  $dbCpu = ''; $dbMem = ''; $dbConn = ''
  try {
    $stats = docker stats --no-stream --format '{{.CPUPerc}}|{{.MemUsage}}' $Container 2>$null
    if ($stats) { $parts = $stats.Trim().Split('|'); $dbCpu = $parts[0]; if ($parts.Length -gt 1) { $dbMem = $parts[1] } }
  } catch {}
  try {
    $dbConn = (docker exec -e PGPASSWORD=test $Container psql -U postgres -d escalabilidad_cv -tAc "SELECT count(*) FROM pg_stat_activity WHERE datname='escalabilidad_cv';" 2>$null).Trim()
  } catch {}
  foreach ($port in $portList) {
    $conn = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $conn) { continue }
    $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
    if (-not $proc) { continue }
    $rss = [math]::Round($proc.WorkingSet64 / 1MB, 1)
    $rows.Add("$ts,$port,$($proc.Id),$($proc.CPU),$rss,$dbCpu,$dbMem,$dbConn")
  }
  Start-Sleep -Milliseconds $IntervalMs
}
$rows | Set-Content -Encoding utf8 $Out
Write-Output "sampled $($rows.Count - 1) rows -> $Out"
