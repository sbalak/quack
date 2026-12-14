# Quack local DEV launcher.
# Starts LocalDB, migrates, then starts API + Expo.
# Closing this window (or Ctrl+C) stops every child process.

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Server = Join-Path $Root 'backend'
$Client = Join-Path $Root 'mobile'
$PidFile = Join-Path $env:TEMP 'quack-dev-pids.txt'

function Write-Banner {
  Write-Host ''
  Write-Host '========================================' -ForegroundColor Cyan
  Write-Host ' Quack local DEV' -ForegroundColor Cyan
  Write-Host '========================================' -ForegroundColor Cyan
  Write-Host ' API (Go)            http://localhost:8080'
  Write-Host ' Expo / client       http://localhost:8081  (Metro; phone via QR)'
  Write-Host ' Database            (localdb)\MSSQLLocalDB / quack-db'
  Write-Host ' Close this window or Ctrl+C to stop everything.'
  Write-Host ' Do not run alongside.bat at the same time (ports 8080/8081).'
  Write-Host '========================================' -ForegroundColor Cyan
  Write-Host ''
}

function Stop-PortListeners {
  param([int[]]$Ports)
  foreach ($port in $Ports) {
    Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      ForEach-Object {
        try { & taskkill.exe /PID $_.OwningProcess /T /F 2>$null | Out-Null } catch {}
      }
  }
}

function Stop-Tracked {
  if (Test-Path $PidFile) {
    $pids = Get-Content $PidFile -ErrorAction SilentlyContinue | Where-Object { $_ -match '^\d+$' }
    foreach ($procId in $pids) {
      try { & taskkill.exe /PID $procId /T /F 2>$null | Out-Null } catch {}
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  }
  Stop-PortListeners -Ports @(8080, 8081)
}

function Start-TrackedProcess {
  param(
    [string]$Name,
    [string]$WorkingDirectory,
    [string]$FilePath,
    [string[]]$ArgumentList,
    [hashtable]$Environment = @{}
  )
  $envBlock = ''
  foreach ($key in $Environment.Keys) {
    $val = $Environment[$key] -replace "'", "''"
    $envBlock += "`$env:$key = '$val'; "
  }
  $argString = ($ArgumentList | ForEach-Object {
      if ($_ -match '\s') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
    }) -join ' '
  $command = @"
Set-Location '$WorkingDirectory'
$envBlock
Write-Host '[quack] starting $Name' -ForegroundColor DarkGray
& '$FilePath' $argString
"@
  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $command
  ) -PassThru -WindowStyle Minimized
  Add-Content -Path $PidFile -Value $p.Id
  Write-Host "Started $Name (pid $($p.Id))" -ForegroundColor Green
  return $p
}

Stop-Tracked
New-Item -Path $PidFile -ItemType File -Force | Out-Null
$null = Register-EngineEvent -SourceIdentifier PowerShell.Exiting -Action { } -ErrorAction SilentlyContinue
try {
  Write-Banner

  Write-Host 'Starting LocalDB…'
  & sqllocaldb start MSSQLLocalDB | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "sqllocaldb start MSSQLLocalDB failed ($LASTEXITCODE)" }
  & sqlcmd -S '(localdb)\MSSQLLocalDB' -E -Q "IF DB_ID(N'quack-db') IS NULL CREATE DATABASE [quack-db];" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "create quack-db failed ($LASTEXITCODE)" }
  Write-Host 'LocalDB ready.' -ForegroundColor Green

  Write-Host 'Applying migrations…'
  Push-Location $Server
  try {
    if (Test-Path .\.env) {
      Get-Content .\.env | ForEach-Object {
        if ($_ -match '^\s*#' -or $_ -notmatch '=') { return }
        $k, $v = $_.Split('=', 2)
        Set-Item -Path "Env:$($k.Trim())" -Value $v
      }
    }
    $env:APP_ENV = 'development'
    & go run ./cmd/migrate
    if ($LASTEXITCODE -ne 0) { throw "migrate failed ($LASTEXITCODE)" }
  } finally {
    Pop-Location
  }

  Start-TrackedProcess -Name 'API' -WorkingDirectory $Server -FilePath 'go' -ArgumentList @('run', './cmd/quack') -Environment @{
    APP_ENV = 'development'
    PORT    = '8080'
  }
  Start-TrackedProcess -Name 'Expo' -WorkingDirectory $Client -FilePath 'npx' -ArgumentList @('expo', 'start', '--port', '8081') -Environment @{
    EXPO_PUBLIC_API_URL = 'http://localhost:8080'
  }

  Write-Banner
  Write-Host 'Waiting… press Ctrl+C or close this window to stop.' -ForegroundColor Yellow

  while ($true) {
    Start-Sleep -Seconds 2
  }
}
finally {
  Write-Host ''
  Write-Host 'Stopping Quack processes…' -ForegroundColor Yellow
  Stop-Tracked
  Write-Host 'Stopped.' -ForegroundColor Green
}
