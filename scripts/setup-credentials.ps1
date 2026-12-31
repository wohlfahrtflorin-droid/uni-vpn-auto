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

function Read-HostWithDefault {
  param(
    [Parameter(Mandatory)][string]$Prompt,
    [string]$Default = ''
  )

  if ([Console]::IsInputRedirected) {
    $label = if ($Default) { "$Prompt [$Default]" } else { $Prompt }
    $val = Read-Host $label
    if ([string]::IsNullOrEmpty($val)) { return $Default }
    return $val
  }

  Write-Host "${Prompt}: " -NoNewline
  $startLeft = [Console]::CursorLeft
  $startTop  = [Console]::CursorTop
  $bufWidth  = [Math]::Max(1, [Console]::BufferWidth)

  $buffer  = $Default
  $cursor  = $buffer.Length
  $prevLen = 0

  $setCursor = {
    param([int]$offset)
    $total = $startLeft + $offset
    $left  = $total % $bufWidth
    $top   = [Math]::Min([Console]::BufferHeight - 1, $startTop + [int][Math]::Floor($total / $bufWidth))
    [Console]::SetCursorPosition($left, $top)
  }

  $render = {
    . $setCursor 0
    [Console]::Write($buffer)
    if ($prevLen -gt $buffer.Length) {
      [Console]::Write(' ' * ($prevLen - $buffer.Length))
    }
    $prevLen = $buffer.Length
    . $setCursor $cursor
  }

  if ($buffer.Length -gt 0) {
    [Console]::Write($buffer)
    $prevLen = $buffer.Length
  }

  while ($true) {
    $key = [Console]::ReadKey($true)
    $isCtrl = ($key.Modifiers -band [ConsoleModifiers]::Control) -ne 0

    switch ($key.Key) {
      'Enter' {
        . $setCursor $buffer.Length
        [Console]::WriteLine()
        return $buffer
      }
      'Backspace' {
        if ($cursor -gt 0) {
          $buffer = $buffer.Remove($cursor - 1, 1)
          $cursor--
          . $render
        }
      }
      'Delete' {
        if ($cursor -lt $buffer.Length) {
          $buffer = $buffer.Remove($cursor, 1)
          . $render
        }
      }
      'LeftArrow' {
        if ($cursor -gt 0) {
          $cursor--
          . $setCursor $cursor
        }
      }
      'RightArrow' {
        if ($cursor -lt $buffer.Length) {
          $cursor++
          . $setCursor $cursor
        }
      }
      'Home' {
        $cursor = 0
        . $setCursor $cursor
      }
      'End' {
        $cursor = $buffer.Length
        . $setCursor $cursor
      }
      'Escape' {
        if ($buffer.Length -gt 0) {
          $buffer = ''
          $cursor = 0
          . $render
        }
      }
      default {
        if ($isCtrl -and $key.Key -eq 'U') {
          if ($buffer.Length -gt 0) {
            $buffer = ''
            $cursor = 0
            . $render
          }
        } elseif ($key.KeyChar -ne [char]0 -and -not [char]::IsControl($key.KeyChar)) {
          $buffer = $buffer.Insert($cursor, $key.KeyChar)
          $cursor++
          . $render
        }
      }
    }
  }
}

$existing = $null
if (Test-Path $credPath) {
  try { $existing = Get-Content -Path $credPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
}

$defaultHost = if ($existing -and -not [string]::IsNullOrWhiteSpace($existing.host)) { $existing.host } else { 'vpn.uni-halle.de' }
$vpnHost = Read-HostWithDefault -Prompt 'VPN Host' -Default $defaultHost
if ([string]::IsNullOrWhiteSpace($vpnHost)) { $vpnHost = $defaultHost }

$defaultGroup = if ($existing -and -not [string]::IsNullOrWhiteSpace($existing.group)) { $existing.group } else { '' }
$group = Read-HostWithDefault -Prompt "Tunnel Group (leave blank if $($vpnHost.Trim()) does not ask for one)" -Default $defaultGroup

$defaultUser = if ($existing -and -not [string]::IsNullOrWhiteSpace($existing.username)) { $existing.username } else { '' }
$username = Read-HostWithDefault -Prompt 'University Username (e.g. abcde)' -Default $defaultUser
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

$json = $payload | ConvertTo-Json
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($credPath, $json, $utf8NoBom)

Write-Host ''
Write-Host "Credentials saved securely to: $credPath" -ForegroundColor Green
Write-Host 'You can re-run this script anytime to update your password.' -ForegroundColor Gray
