<#
.SYNOPSIS
  Stores university VPN credentials securely using Windows DPAPI (CurrentUser scope).
  Credentials are saved to %LOCALAPPDATA%\uni-vpn-auto\credentials.json and never stored in plaintext.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$dataDir = Join-Path $env:LOCALAPPDATA 'uni-vpn-auto'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$credPath = Join-Path $dataDir 'credentials.json'

Write-Host ''
Write-Host '=== Uni VPN Auto - Credential Setup ===' -ForegroundColor Cyan
Write-Host 'Your password will be encrypted with Windows DPAPI (CurrentUser only).' -ForegroundColor Gray
Write-Host ''

$defaultHost = 'vpn.uni-halle.de'
$vpnHost = Read-Host "VPN Host [$defaultHost]"
if ([string]::IsNullOrWhiteSpace($vpnHost)) { $vpnHost = $defaultHost }

$group = Read-Host 'Tunnel Group (leave blank if vpn.uni-halle.de does not ask for one)'
$username = Read-Host 'University Username (e.g. abcde)'
if ([string]::IsNullOrWhiteSpace($username)) {
  Write-Error 'Username cannot be empty.'
  exit 1
}

$securePassword = Read-Host 'Password' -AsSecureString
$encryptedPassword = ConvertFrom-SecureString -SecureString $securePassword

$payload = [ordered]@{
  host              = $vpnHost.Trim()
  group             = if ([string]::IsNullOrWhiteSpace($group)) { $null } else { $group.Trim() }
  username          = $username.Trim()
  encryptedPassword = $encryptedPassword
  updatedAt         = (Get-Date).ToString('o')
}

$payload | ConvertTo-Json | Set-Content -Path $credPath -Encoding UTF8

Write-Host ''
Write-Host "Credentials saved securely to: $credPath" -ForegroundColor Green
Write-Host 'You can re-run this script anytime to update your password.' -ForegroundColor Gray
