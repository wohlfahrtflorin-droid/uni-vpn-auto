# Uni VPN Auto

Automatically connects and disconnects **Cisco Secure Client** (`vpn.uni-halle.de`) on Windows when university websites are open in your browser — and automatically reloads blocked university pages once the VPN tunnel is up.

## Features

- **Automatic VPN activation**: Detects open university tabs (`*.uni-halle.de` by default, customizable in the extension popup) and connects Cisco Secure Client via `vpncli.exe`.
- **Automatic VPN deactivation**: Starts a configurable grace countdown (default `60s`) once all university tabs are closed (or when the browser is closed), then disconnects cleanly.
- **Auto-reload on MLU block pages**: Detects the *"Dieser Dienst ist vorübergehend nur im Uni-Netz erreichbar"* / *"This service is temporarily available only via the university network"* page, shows a status toast, and reloads automatically as soon as the VPN connects.
- **Campus Wi-Fi aware**: Automatically skips VPN when connected to `eduroam` / `uni-halle` Wi-Fi.
- **Secure credential storage**: Stores your password encrypted with **Windows DPAPI** (`CurrentUser` scope) in `%LOCALAPPDATA%\uni-vpn-auto\credentials.json` — never in plaintext and never in the repo.
- **Account lockout protection**: Immediately pauses auto-retries if authentication fails.
- **Windows System Tray app**: Live color-coded status icon with quick Connect / Disconnect / Pause / Logs controls.

## Requirements

- Windows 10/11
- [Cisco Secure Client](https://www.itz.uni-halle.de/) (`vpncli.exe`)
- Node.js 20+
- Any Chromium-based browser (Opera, Chrome, Edge, Brave, Vivaldi)

## Quick Start

### 1. Save your VPN credentials securely (one-time)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup-credentials.ps1
```

Enter `vpn.uni-halle.de`, your university username, and password (and optional tunnel group if prompted by Cisco Secure Client). Credentials are encrypted via Windows DPAPI for your Windows user account only.

### 2. Start the Windows Tray Helper

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

To start automatically whenever you log in to Windows:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-autostart.ps1
```

(Remove from startup anytime with `.\scripts\install-autostart.ps1 -Uninstall`.)

### 3. Load the Browser Extension (Opera / Chrome / Edge)

1. Open your browser's Extensions page:
   - **Opera**: `opera://extensions`
   - **Chrome**: `chrome://extensions`
   - **Edge**: `edge://extensions`
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension` folder inside this repository.
4. Pin **Uni VPN Auto** to your toolbar to see live status (`ON`, `...`, `UNI`, etc.).

## Configuration

Settings are stored in `%LOCALAPPDATA%\uni-vpn-auto\config.json` and can be edited either directly or via the browser extension popup:

| Setting | Default | Description |
| --- | --- | --- |
| `vpnHost` | `vpn.uni-halle.de` | Cisco VPN server hostname |
| `disconnectDelaySeconds` | `60` | Grace period after last uni tab closes before disconnecting |
| `skipOnCampusWifi` | `true` | Skip auto-connect on campus Wi-Fi SSIDs |
| `campusWifiSsids` | `["eduroam", "uni-halle", "MLU"]` | Wi-Fi SSIDs treated as on-campus |
| `closeGuiBeforeConnect` | `true` | Closes `vpnui.exe` before `vpncli.exe` connects (Cisco blocks CLI while GUI is open) |
| `domains` | `uni-halle.de`, `studip.uni-halle.de`, ... | Domains that trigger automatic VPN |

## Development & Tests

```powershell
npm test
```
