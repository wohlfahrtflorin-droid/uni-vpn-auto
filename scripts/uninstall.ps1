<#
.SYNOPSIS
  Stops Uni VPN Auto, removes Windows Startup autostart, and optionally deletes local config & credentials.
#>
[CmdletBinding()]
param(
  [switch]$PurgeData
)

$ErrorActionPreference = 'Stop'

Write-Host ''
Write-Host '=== Uni VPN Auto - Uninstall ===' -ForegroundColor Cyan

& (Join-Path $PSScriptRoot 'stop.ps1')
& (Join-Path $PSScriptRoot 'install-autostart.ps1') -Uninstall

$dataDir = Join-Path $env:LOCALAPPDATA 'uni-vpn-auto'
if (Test-Path $dataDir) {
  $shouldDelete = $PurgeData.IsPresent
  if (-not $shouldDelete) {
    $answer = Read-Host "Delete saved credentials, config, and logs in $dataDir? [y/N]"
    $shouldDelete = $answer -in @('y', 'Y', 'yes', 'Yes', 'j', 'J', 'ja', 'Ja')
  }

  if ($shouldDelete) {
    Remove-Item -Path $dataDir -Recurse -Force
    Write-Host "Removed $dataDir." -ForegroundColor Yellow
  } else {
    Write-Host "Kept local data in $dataDir." -ForegroundColor Gray
  }
}

Write-Host ''
Write-Host 'Done. Remember to also remove the Uni VPN Auto extension in Firefox (about:addons).' -ForegroundColor Green
