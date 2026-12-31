<#
.SYNOPSIS
  Builds and packages Uni VPN Auto browser extensions for:
    - Firefox (and Gecko forks like LibreWolf, Waterfox, Zen) -> dist\firefox\ + dist\uni-vpn-auto-firefox.xpi (+ dist\uni-vpn-auto.xpi)
    - Chromium browsers (Chrome, Edge, Brave, Opera, Vivaldi, Arc) -> dist\chromium\ + dist\uni-vpn-auto-chromium.zip
#>
[CmdletBinding()]
param(
  [ValidateSet('all', 'firefox', 'chromium')]
  [string]$Target = 'all'
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$extensionDir = Join-Path $repoRoot 'extension'
$distDir = Join-Path $repoRoot 'dist'

if (-not (Test-Path $distDir)) {
  New-Item -ItemType Directory -Path $distDir | Out-Null
}

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function New-ExtensionZip {
  param(
    [Parameter(Mandatory)][string]$SourceDir,
    [Parameter(Mandatory)][string]$ZipPath
  )

  if (Test-Path $ZipPath) {
    Remove-Item -Path $ZipPath -Force
  }

  $zip = [System.IO.Compression.ZipFile]::Open($ZipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $files = Get-ChildItem -Path $SourceDir -Recurse -File
    foreach ($file in $files) {
      $relativePath = $file.FullName.Substring($SourceDir.Length + 1).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $file.FullName,
        $relativePath,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  }
  finally {
    $zip.Dispose()
  }
}

function Copy-ExtensionBundle {
  param(
    [Parameter(Mandatory)][string]$ManifestSourcePath,
    [Parameter(Mandatory)][string]$OutDir
  )

  if (Test-Path $OutDir) {
    Remove-Item -Path $OutDir -Recurse -Force
  }
  New-Item -ItemType Directory -Path $OutDir | Out-Null

  $files = Get-ChildItem -Path $extensionDir -Recurse -File
  foreach ($file in $files) {
    $relativePath = $file.FullName.Substring($extensionDir.Length + 1)
    # Skip root manifest files; we copy the target-specific manifest below
    if ($relativePath -match '^manifest(\.[^\\]+)?\.json$') {
      continue
    }

    $destPath = Join-Path $OutDir $relativePath
    $destParent = Split-Path -Parent $destPath
    if (-not (Test-Path $destParent)) {
      New-Item -ItemType Directory -Path $destParent | Out-Null
    }
    Copy-Item -Path $file.FullName -Destination $destPath -Force
  }

  Copy-Item -Path $ManifestSourcePath -Destination (Join-Path $OutDir 'manifest.json') -Force
}

if ($Target -in @('all', 'firefox')) {
  $firefoxDir = Join-Path $distDir 'firefox'
  $firefoxManifest = Join-Path $extensionDir 'manifest.json'
  $firefoxXpi = Join-Path $distDir 'uni-vpn-auto-firefox.xpi'
  $legacyXpi = Join-Path $distDir 'uni-vpn-auto.xpi'

  Copy-ExtensionBundle -ManifestSourcePath $firefoxManifest -OutDir $firefoxDir
  New-ExtensionZip -SourceDir $firefoxDir -ZipPath $firefoxXpi
  Copy-Item -Path $firefoxXpi -Destination $legacyXpi -Force

  Write-Host "Packaged Firefox extension:" -ForegroundColor Green
  Write-Host "  Unpacked: $firefoxDir"
  Write-Host "  Package : $firefoxXpi (also copied to $legacyXpi)"
}

if ($Target -in @('all', 'chromium')) {
  $chromiumDir = Join-Path $distDir 'chromium'
  $chromiumManifest = Join-Path $extensionDir 'manifest.chromium.json'
  $chromiumZip = Join-Path $distDir 'uni-vpn-auto-chromium.zip'

  Copy-ExtensionBundle -ManifestSourcePath $chromiumManifest -OutDir $chromiumDir
  New-ExtensionZip -SourceDir $chromiumDir -ZipPath $chromiumZip

  Write-Host "Packaged Chromium extension (Chrome, Edge, Brave, Opera, Vivaldi):" -ForegroundColor Green
  Write-Host "  Unpacked: $chromiumDir"
  Write-Host "  Package : $chromiumZip"
}
