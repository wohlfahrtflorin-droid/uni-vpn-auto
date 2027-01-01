<#
.SYNOPSIS
  Starts the Uni VPN Auto tray app (which also starts the background Node.js helper)
  and verifies that the local helper API is reachable.
#>
[CmdletBinding()]
param()

$repoRoot = Split-Path -Parent $PSScriptRoot
$trayScript = Join-Path $repoRoot 'tray\tray.ps1'
$helperEntry = Join-Path $repoRoot 'helper\src\server.js'
$healthUrl = 'http://127.0.0.1:47821/api/health'

function Test-HelperReady {
  try {
    $res = Invoke-RestMethod -Uri $healthUrl -Method Get -TimeoutSec 2
    if ($res.ok) { return $res }
  } catch {
    # Not ready yet
  }
  return $null
}

Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$trayScript`""

$health = $null
for ($i = 0; $i -lt 12; $i++) {
  Start-Sleep -Milliseconds 500
  $health = Test-HelperReady
  if ($health) { break }
}

# Fallback: if an existing tray instance held the mutex while the helper was offline, start helper directly
if (-not $health) {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  $nodePath = if ($nodeCmd) { $nodeCmd.Source } else { Join-Path $env:ProgramFiles 'nodejs\node.exe' }
  if ($nodePath -and (Test-Path $nodePath)) {
    Start-Process $nodePath -WindowStyle Hidden -WorkingDirectory $repoRoot -ArgumentList "`"$helperEntry`""
    for ($i = 0; $i -lt 10; $i++) {
      Start-Sleep -Milliseconds 500
      $health = Test-HelperReady
      if ($health) { break }
    }
  }
}

if ($health) {
  Write-Host "Uni VPN Auto started (helper PID $($health.pid) listening on http://127.0.0.1:47821)." -ForegroundColor Green
} else {
  $logPath = Join-Path (Join-Path $env:LOCALAPPDATA 'uni-vpn-auto') 'helper.log'
  Write-Warning "Uni VPN Auto tray started, but helper did not respond on $healthUrl. Check $logPath for details."
  exit 1
}
