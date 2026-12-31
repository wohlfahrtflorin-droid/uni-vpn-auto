<#
.SYNOPSIS
  Adds (or removes with -Uninstall) a Windows Startup shortcut for Uni VPN Auto.
#>
[CmdletBinding()]
param(
  [switch]$Uninstall
)

$startupDir = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startupDir 'Uni VPN Auto.lnk'

if ($Uninstall) {
  if (Test-Path $shortcutPath) {
    Remove-Item $shortcutPath -Force
    Write-Host 'Removed Uni VPN Auto from Windows Startup.' -ForegroundColor Yellow
  } else {
    Write-Host 'No startup shortcut found.' -ForegroundColor Gray
  }
  exit 0
}

$trayScript = Join-Path (Split-Path -Parent $PSScriptRoot) 'tray\tray.ps1'
$wsh = New-Object -ComObject WScript.Shell
$shortcut = $wsh.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'powershell.exe'
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$trayScript`""
$shortcut.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$shortcut.WindowStyle = 7
$shortcut.Description = 'Uni VPN Auto - Automatic university VPN controller'
$shortcut.Save()

Write-Host "Added startup shortcut: $shortcutPath" -ForegroundColor Green
