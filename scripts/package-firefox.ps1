$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'package-extensions.ps1') -Target firefox
