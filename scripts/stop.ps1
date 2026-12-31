<#
.SYNOPSIS
  Stops the Uni VPN Auto helper daemon.
#>
try {
  Invoke-RestMethod -Uri 'http://127.0.0.1:47821/api/shutdown' -Method Post -TimeoutSec 3 | Out-Null
  Write-Host 'Uni VPN Auto helper stopped.' -ForegroundColor Yellow
} catch {
  Write-Host 'Uni VPN Auto helper was not running.' -ForegroundColor Gray
}
