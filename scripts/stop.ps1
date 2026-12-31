<#
.SYNOPSIS
  Stops the Uni VPN Auto helper daemon and tray app.
#>
$stoppedAny = $false

try {
  Invoke-RestMethod -Uri 'http://127.0.0.1:47821/api/shutdown' -Method Post -TimeoutSec 3 | Out-Null
  Write-Host 'Uni VPN Auto helper stopped.' -ForegroundColor Yellow
  $stoppedAny = $true
} catch {
  Write-Host 'Uni VPN Auto helper was not running.' -ForegroundColor Gray
}

try {
  $trayProcs = Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'pwsh.exe'" -ErrorAction Stop |
    Where-Object { $_.CommandLine -match 'uni-vpn-auto[\\/]+tray[\\/]+tray\.ps1' }
  foreach ($proc in $trayProcs) {
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Uni VPN Auto tray stopped (PID $($proc.ProcessId))." -ForegroundColor Yellow
    $stoppedAny = $true
  }
} catch {
  Write-Warning "Could not enumerate tray processes: $($_.Exception.Message)"
}

if (-not $stoppedAny) {
  Write-Host 'Uni VPN Auto was not running.' -ForegroundColor Gray
}
