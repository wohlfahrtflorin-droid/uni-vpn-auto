<#
.SYNOPSIS
  Guided setup for Uni VPN Auto on Windows.
  Checks prerequisites, saves DPAPI-encrypted VPN credentials, optionally installs Windows autostart,
  packages the browser extensions (Firefox & Chromium), and starts the tray app.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$credPath = Join-Path (Join-Path $env:LOCALAPPDATA 'uni-vpn-auto') 'credentials.json'

Write-Host ''
Write-Host '==========================================' -ForegroundColor Cyan
Write-Host '        Uni VPN Auto - Guided Setup       ' -ForegroundColor Cyan
Write-Host '==========================================' -ForegroundColor Cyan
Write-Host ''

# 1. Check Node.js 20+
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host '[ERROR] Node.js was not found in PATH.' -ForegroundColor Red
  Write-Host 'Please install Node.js 20 LTS or newer from https://nodejs.org/ and re-run setup.' -ForegroundColor Yellow
  exit 1
}

$nodeVersionRaw = (& node -v).Trim()
$nodeMajor = 0
if ($nodeVersionRaw -match '^v(\d+)\.') {
  $nodeMajor = [int]$Matches[1]
}
if ($nodeMajor -lt 20) {
  Write-Host "[ERROR] Node.js $nodeVersionRaw found, but Node.js 20+ is required." -ForegroundColor Red
  Write-Host 'Please upgrade Node.js from https://nodejs.org/ and re-run setup.' -ForegroundColor Yellow
  exit 1
}
Write-Host "[OK] Node.js $nodeVersionRaw detected." -ForegroundColor Green

# 2. Check Cisco Secure Client (vpncli.exe)
$vpnCliCandidates = @(
  'C:\Program Files (x86)\Cisco\Cisco Secure Client\vpncli.exe',
  'C:\Program Files (x86)\Cisco\Cisco AnyConnect Secure Mobility Client\vpncli.exe',
  'C:\Program Files\Cisco\Cisco Secure Client\vpncli.exe'
)
$foundVpnCli = $vpnCliCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($foundVpnCli) {
  Write-Host "[OK] Cisco VPN CLI found: $foundVpnCli" -ForegroundColor Green
} else {
  Write-Host '[WARN] Cisco Secure Client (vpncli.exe) was not found in the default folders.' -ForegroundColor Yellow
  Write-Host '       Install Cisco Secure Client from your university IT portal, or set "vpnCliPath"' -ForegroundColor Yellow
  Write-Host '       in %LOCALAPPDATA%\uni-vpn-auto\config.json after setup.' -ForegroundColor Yellow
}

# 3. Credentials setup
$runCredSetup = $true
if (Test-Path $credPath) {
  Write-Host ''
  $answer = Read-Host 'Saved VPN credentials already exist. Update them now? [y/N]'
  if ($answer -notin @('y', 'Y', 'yes', 'Yes', 'j', 'J', 'ja', 'Ja')) {
    $runCredSetup = $false
    Write-Host 'Keeping existing credentials.' -ForegroundColor Gray
  }
}

if ($runCredSetup) {
  & (Join-Path $PSScriptRoot 'setup-credentials.ps1')
  if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
  }
}

# 4. Optional Windows autostart
Write-Host ''
$autostartAnswer = Read-Host 'Start Uni VPN Auto automatically when you sign in to Windows? [Y/n]'
if ([string]::IsNullOrWhiteSpace($autostartAnswer) -or $autostartAnswer -in @('y', 'Y', 'yes', 'Yes', 'j', 'J', 'ja', 'Ja')) {
  & (Join-Path $PSScriptRoot 'install-autostart.ps1')
} else {
  Write-Host 'Skipped autostart setup (you can enable it later with scripts\install-autostart.ps1).' -ForegroundColor Gray
}

# 5. Package browser extensions (Firefox + Chromium)
Write-Host ''
& (Join-Path $PSScriptRoot 'package-extensions.ps1')

# 6. Start (or restart) tray app + helper
Write-Host ''
& (Join-Path $PSScriptRoot 'stop.ps1') | Out-Null
& (Join-Path $PSScriptRoot 'start.ps1')

Write-Host ''
Write-Host '=== Next Step: Load the Browser Extension ===' -ForegroundColor Cyan
Write-Host 'Chrome / Edge / Brave / Opera / Vivaldi (Manifest V3):' -ForegroundColor White
Write-Host '  1. Open your browser extensions page:' -ForegroundColor Gray
Write-Host '     - Chrome : chrome://extensions' -ForegroundColor Gray
Write-Host '     - Edge   : edge://extensions' -ForegroundColor Gray
Write-Host '     - Brave  : brave://extensions' -ForegroundColor Gray
Write-Host '     - Opera  : opera://extensions' -ForegroundColor Gray
Write-Host '     - Vivaldi: vivaldi://extensions' -ForegroundColor Gray
Write-Host '  2. Enable "Developer mode"' -ForegroundColor Gray
Write-Host "  3. Click `"Load unpacked`" and select: $(Join-Path $repoRoot 'dist\chromium')" -ForegroundColor Gray
Write-Host ''
Write-Host 'Firefox (and LibreWolf / Waterfox / Zen):' -ForegroundColor White
Write-Host '  Quick load (temporary): about:debugging#/runtime/this-firefox -> "Load Temporary Add-on..."' -ForegroundColor Gray
Write-Host "    Select: $(Join-Path $repoRoot 'extension\manifest.json')" -ForegroundColor Gray
Write-Host '  Permanent install (.xpi built at dist\uni-vpn-auto-firefox.xpi):' -ForegroundColor Gray
Write-Host '    See README.md for Developer Edition/ESR or Mozilla Add-ons signing.' -ForegroundColor Gray
Write-Host ''
Write-Host 'Setup complete!' -ForegroundColor Green
