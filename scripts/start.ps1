<#
.SYNOPSIS
  Starts the Uni VPN Auto tray app (which also starts the background Node.js helper).
#>
$trayScript = Join-Path (Split-Path -Parent $PSScriptRoot) 'tray\tray.ps1'
Start-Process powershell.exe -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$trayScript`""
Write-Host 'Uni VPN Auto started in the Windows system tray.' -ForegroundColor Green
