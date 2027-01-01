<#
.SYNOPSIS
  Windows System Tray controller for Uni VPN Auto.
  Starts the Node.js local helper if not already running, auto-restarts it if it exits,
  and displays live VPN status.
#>
[CmdletBinding()]
param()

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\UniVpnAutoTray', [ref]$createdNew)
if (-not $createdNew) {
  $mutex.Dispose()
  exit 0
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$helperEntry = Join-Path $repoRoot 'helper\src\server.js'
$setupScript = Join-Path $repoRoot 'scripts\setup-credentials.ps1'
$dataDir = Join-Path $env:LOCALAPPDATA 'uni-vpn-auto'
$logPath = Join-Path $dataDir 'helper.log'
$apiBase = 'http://127.0.0.1:47821'

$script:helperProc = $null
$script:offlineTicks = 0
$script:lastRestartAttempt = [DateTime]::MinValue
$script:shuttingDown = $false
$script:startedAt = Get-Date

function Write-TrayLog {
  param(
    [string]$Level,
    [string]$Message
  )
  try {
    if (-not (Test-Path $dataDir)) {
      New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
    }
    $ts = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    Add-Content -Path $logPath -Value "[$ts] [$Level] [tray] $Message" -Encoding UTF8
  } catch {
    # Ignore logging failures
  }
}

function Resolve-NodeExecutable {
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCmd -and (Test-Path $nodeCmd.Source)) {
    return $nodeCmd.Source
  }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe')
  )
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path $candidate)) {
      return $candidate
    }
  }
  return $null
}

function Test-HelperAlive {
  try {
    $res = Invoke-RestMethod -Uri "$apiBase/api/health" -Method Get -TimeoutSec 2
    return [bool]$res.ok
  } catch {
    return $false
  }
}

function Start-HelperProcess {
  param([switch]$ShowDialogOnMissingNode)

  if (Test-HelperAlive) { return $script:helperProc }

  $nodePath = Resolve-NodeExecutable
  if (-not $nodePath) {
    Write-TrayLog -Level 'ERROR' -Message 'Node.js (v20+) was not found in PATH or standard install directories.'
    if ($ShowDialogOnMissingNode) {
      [System.Windows.Forms.MessageBox]::Show(
        "Node.js (v20+) was not found in PATH.`n`nPlease install Node.js from https://nodejs.org/ and restart Uni VPN Auto.",
        'Uni VPN Auto - Node.js Required',
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
      ) | Out-Null
    }
    return $null
  }

  try {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $nodePath
    $psi.Arguments = "`"$helperEntry`""
    $psi.WorkingDirectory = $repoRoot
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    $proc = [System.Diagnostics.Process]::Start($psi)
    $script:lastRestartAttempt = Get-Date
    Write-TrayLog -Level 'INFO' -Message "Started helper process (PID $($proc.Id)) using $nodePath."
    return $proc
  } catch {
    Write-TrayLog -Level 'ERROR' -Message "Failed to start helper process: $($_.Exception.Message)"
    return $null
  }
}

function New-StatusIcon {
  param([System.Drawing.Color]$Color)
  $bmp = New-Object System.Drawing.Bitmap(16, 16)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(15, 23, 42))
  $dotBrush = New-Object System.Drawing.SolidBrush($Color)
  $g.FillEllipse($bgBrush, 1, 1, 14, 14)
  $g.FillEllipse($dotBrush, 4, 4, 8, 8)
  $g.Dispose()
  $bgBrush.Dispose()
  $dotBrush.Dispose()
  $hIcon = $bmp.GetHicon()
  $icon = [System.Drawing.Icon]::FromHandle($hIcon)
  return $icon
}

$icons = @{
  connected    = New-StatusIcon ([System.Drawing.Color]::FromArgb(34, 197, 94))
  connecting   = New-StatusIcon ([System.Drawing.Color]::FromArgb(245, 158, 11))
  campus       = New-StatusIcon ([System.Drawing.Color]::FromArgb(59, 130, 246))
  disconnected = New-StatusIcon ([System.Drawing.Color]::FromArgb(148, 163, 184))
  error        = New-StatusIcon ([System.Drawing.Color]::FromArgb(239, 68, 68))
}

$script:helperProc = Start-HelperProcess -ShowDialogOnMissingNode

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icons.disconnected
$notify.Text = 'Uni VPN Auto: Starting...'
$notify.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$itemStatus = $menu.Items.Add('Status: Starting...')
$itemStatus.Enabled = $false
$menu.Items.Add('-') | Out-Null

$itemAuto = $menu.Items.Add('Automatic mode')
$itemAuto.CheckOnClick = $true
$itemConnect = $menu.Items.Add('Connect now')
$itemDisconnect = $menu.Items.Add('Disconnect')
$menu.Items.Add('-') | Out-Null

$itemRestartHelper = $menu.Items.Add('Restart helper')
$itemCreds = $menu.Items.Add('Setup VPN credentials...')
$itemLogs = $menu.Items.Add('Open log file')
$menu.Items.Add('-') | Out-Null
$itemQuit = $menu.Items.Add('Quit Uni VPN Auto')

$notify.ContextMenuStrip = $menu

function Invoke-ApiPost {
  param([string]$Path, [hashtable]$Body = $null)
  try {
    if ($null -ne $Body) {
      $json = $Body | ConvertTo-Json
      return Invoke-RestMethod -Uri "$apiBase$Path" -Method Post -ContentType 'application/json' -Body $json -TimeoutSec 30
    }
    return Invoke-RestMethod -Uri "$apiBase$Path" -Method Post -TimeoutSec 30
  } catch {
    return $null
  }
}

function Update-TrayState {
  if ($script:shuttingDown) { return }

  try {
    $s = Invoke-RestMethod -Uri "$apiBase/api/status" -Method Get -TimeoutSec 2
    $script:offlineTicks = 0
    $itemAuto.Checked = [bool]$s.autoEnabled

    if ($s.onCampusWifi) {
      $notify.Icon = $icons.campus
      $label = "Campus Wi-Fi ($($s.wifiSsid))"
    } elseif ($s.vpnState -eq 'connected') {
      $notify.Icon = $icons.connected
      $label = "Connected ($($s.activeTabCount) uni tabs)"
      if ($null -ne $s.disconnectInSeconds) {
        $label = "Connected (disconnect in $($s.disconnectInSeconds)s)"
      }
    } elseif ($s.vpnState -eq 'connecting' -or $s.vpnState -eq 'reconnecting') {
      $notify.Icon = $icons.connecting
      $label = 'Connecting...'
    } elseif ($s.authBlocked -or (-not $s.hasCredentials)) {
      $notify.Icon = $icons.error
      $label = if (-not $s.hasCredentials) { 'Credentials not configured' } else { 'Auth error - check credentials' }
    } else {
      $notify.Icon = $icons.disconnected
      $label = "Disconnected ($($s.activeTabCount) uni tabs)"
    }

    $itemStatus.Text = "Status: $label"
    $tooltip = "Uni VPN Auto: $label"
    $notify.Text = $tooltip.Substring(0, [Math]::Min($tooltip.Length, 63))
  } catch {
    $script:offlineTicks++
    $sinceStartSec = ((Get-Date) - $script:startedAt).TotalSeconds

    if ($sinceStartSec -lt 5 -and $script:offlineTicks -le 1) {
      $notify.Icon = $icons.disconnected
      $itemStatus.Text = 'Status: Starting...'
      $notify.Text = 'Uni VPN Auto: Starting...'
      return
    }

    $notify.Icon = $icons.error
    $itemStatus.Text = 'Status: Helper offline'
    $notify.Text = 'Uni VPN Auto: Helper offline'

    # Auto-restart helper if it exited and cooldown has passed
    $helperExited = ($null -eq $script:helperProc) -or $script:helperProc.HasExited
    $sinceRestartSec = ((Get-Date) - $script:lastRestartAttempt).TotalSeconds
    if ($script:offlineTicks -ge 2 -and $helperExited -and $sinceRestartSec -ge 15) {
      Write-TrayLog -Level 'WARN' -Message 'Helper unreachable; attempting automatic restart.'
      $script:helperProc = Start-HelperProcess
    }
  }
}

$itemAuto.Add_Click({
  Invoke-ApiPost -Path '/api/auto' -Body @{ enabled = $itemAuto.Checked } | Out-Null
  Update-TrayState
})

$itemConnect.Add_Click({
  Invoke-ApiPost -Path '/api/connect' | Out-Null
  Update-TrayState
})

$itemDisconnect.Add_Click({
  Invoke-ApiPost -Path '/api/disconnect' | Out-Null
  Update-TrayState
})

$itemRestartHelper.Add_Click({
  Invoke-ApiPost -Path '/api/shutdown' | Out-Null
  Start-Sleep -Milliseconds 300
  $script:helperProc = Start-HelperProcess -ShowDialogOnMissingNode
  $script:offlineTicks = 0
  Update-TrayState
})

$itemCreds.Add_Click({
  Start-Process powershell.exe -ArgumentList "-NoExit -ExecutionPolicy Bypass -File `"$setupScript`""
})

$itemLogs.Add_Click({
  if (Test-Path $logPath) {
    Start-Process notepad.exe -ArgumentList "`"$logPath`""
  } else {
    if (Test-Path $dataDir) {
      Start-Process explorer.exe -ArgumentList "`"$dataDir`""
    }
  }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.Add_Tick({ Update-TrayState })
$timer.Start()

$itemQuit.Add_Click({
  $script:shuttingDown = $true
  $timer.Stop()
  Invoke-ApiPost -Path '/api/shutdown' | Out-Null
  $notify.Visible = $false
  $notify.Dispose()
  [System.Windows.Forms.Application]::Exit()
})

Update-TrayState
try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $script:shuttingDown = $true
  $timer.Stop()
  $timer.Dispose()
  $notify.Visible = $false
  $notify.Dispose()
  try { $mutex.ReleaseMutex() } catch {}
  $mutex.Dispose()
}
