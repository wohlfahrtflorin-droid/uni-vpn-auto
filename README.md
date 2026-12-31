# Uni VPN Auto

Automatically connects and disconnects **Cisco Secure Client** (formerly AnyConnect) on Windows whenever university websites are open in your browser (**Chrome, Edge, Brave, Opera, Vivaldi, or Firefox**) — and automatically reloads blocked university pages once the VPN tunnel is up.

Pre-configured for **Martin Luther University Halle-Wittenberg (`vpn.uni-halle.de`)**, and easily configurable for **any university** that uses Cisco Secure Client.

## Features

- **Automatic VPN activation**: Detects open university tabs (`*.uni-halle.de` by default, customizable in the extension popup) and connects Cisco Secure Client via `vpncli.exe`.
- **Automatic VPN deactivation**: Starts a configurable grace countdown (default `60s`) once all university tabs are closed across all open browsers, then disconnects cleanly.
- **Multi-browser support**: Works with **Google Chrome, Microsoft Edge, Brave, Opera, Vivaldi, Arc** (Manifest V3) and **Firefox / LibreWolf / Waterfox / Zen** (Manifest V2) — even simultaneously.
- **Auto-reload on MLU block pages**: Detects the *"Dieser Dienst ist vorübergehend nur im Uni-Netz erreichbar"* / *"This service is temporarily available only via the university network"* page, shows a status toast, and reloads automatically as soon as the VPN connects.
- **Campus Wi-Fi aware**: Automatically skips VPN when connected to `eduroam` / `uni-halle` Wi-Fi.
- **Secure credential storage**: Stores your password encrypted with **Windows DPAPI** (`CurrentUser` scope) in `%LOCALAPPDATA%\uni-vpn-auto\credentials.json` — never in plaintext and never inside the repository.
- **Account lockout protection**: Immediately pauses auto-retries if authentication fails.
- **Windows System Tray app**: Live color-coded status icon with quick Connect / Disconnect / Pause / Credentials / Logs controls.
- **Zero npm dependencies**: Uses only Node.js built-in modules and Windows PowerShell.

## Requirements

- **Windows 10 / 11**
- **Cisco Secure Client** (or Cisco AnyConnect) with `vpncli.exe` — available from your university IT portal (for MLU: [ITZ Uni Halle](https://www.itz.uni-halle.de/))
- **Node.js 20+** — download from [nodejs.org](https://nodejs.org/)
- **Supported browser**:
  - **Chrome / Edge / Brave / Opera / Vivaldi / Arc** (Chromium 120+, Manifest V3)
  - **Firefox 109+** (and Gecko forks like LibreWolf, Waterfox, Zen)

## Quick Start

### 1. Download the project

Either clone with Git:

```powershell
git clone https://github.com/wohlfahrtflorin-droid/uni-vpn-auto.git
cd uni-vpn-auto
```

Or click **Code → Download ZIP** on GitHub and extract the folder anywhere permanent (for example `C:\Tools\uni-vpn-auto`).

> **Note:** Keep the extracted folder in place if you enable Windows Autostart, because the startup shortcut points to `tray\tray.ps1` inside this folder.

### 2. Run the guided setup

Double-click **`setup.bat`** in the project folder, or run:

```powershell
npm run setup
```

The setup script will:
1. Verify that **Node.js 20+** and **Cisco Secure Client** are installed.
2. Prompt for your VPN host (`vpn.uni-halle.de`), optional tunnel group, university username, and password (stored DPAPI-encrypted).
3. Ask if you want **Uni VPN Auto** to start automatically with Windows.
4. Build all browser extensions (`dist\chromium\`, `dist\uni-vpn-auto-chromium.zip`, `dist\firefox\`, `dist\uni-vpn-auto-firefox.xpi`) and start the Windows system tray app.

### 3. Load the Browser Extension

Run `npm run package:extensions` anytime to rebuild all browser packages into `dist\`.

#### Google Chrome, Microsoft Edge, Brave, Opera, Vivaldi (Manifest V3)

1. Open your browser's extensions page:
   - **Chrome**: `chrome://extensions`
   - **Microsoft Edge**: `edge://extensions`
   - **Brave**: `brave://extensions`
   - **Opera**: `opera://extensions`
   - **Vivaldi**: `vivaldi://extensions`
2. Enable **Developer mode** (top-right or left sidebar toggle).
3. Click **Load unpacked** and select the **`dist\chromium`** folder inside this repository.
4. Pin **Uni VPN Auto** to your toolbar to see live status (`ON`, `...`, `UNI`, etc.).

> For publishing to the Chrome Web Store, Microsoft Edge Add-ons, or Opera Add-ons, upload `dist\uni-vpn-auto-chromium.zip`.

#### Firefox (and LibreWolf / Waterfox / Zen)

##### Option A: Quick load (temporary, lasts until Firefox restarts)

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on...** and select `extension\manifest.json` (or `dist\firefox\manifest.json`).
3. Pin **Uni VPN Auto** to your toolbar (puzzle icon → gear → **Pin to Toolbar**) to see live status (`ON`, `...`, `UNI`, etc.).

##### Option B: Permanent install (`.xpi` package)

`setup.bat` automatically builds `dist\uni-vpn-auto-firefox.xpi` (and `dist\uni-vpn-auto.xpi`, or run `npm run package:firefox` manually):

- **Firefox Developer Edition / Nightly / ESR / LibreWolf / Waterfox**: Open `about:config`, set `xpinstall.signatures.required` to `false`, then open `about:addons` → gear icon → **Install Add-on From File...** and select `dist\uni-vpn-auto-firefox.xpi`.
- **Standard Firefox**: Sign `dist\uni-vpn-auto-firefox.xpi` as an unlisted (self-distributed) add-on via [Mozilla Add-ons Developer Hub](https://addons.mozilla.org/developers/) (or `web-ext sign`), then drag the signed `.xpi` into Firefox.

## Manual Setup / Individual Scripts

If you prefer running each step yourself:

```powershell
# 1. Save VPN credentials (one-time)
powershell -ExecutionPolicy Bypass -File .\scripts\setup-credentials.ps1

# 2. Start the tray app + local helper
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1

# 3. Optional: enable Windows Startup autostart
powershell -ExecutionPolicy Bypass -File .\scripts\install-autostart.ps1

# Stop helper & tray anytime
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

## Using with Other Universities

Although the defaults are tailored to MLU Halle-Wittenberg, Uni VPN Auto works with any university that uses **Cisco Secure Client / AnyConnect** with username + password login:

1. During setup (`setup.bat` or `scripts\setup-credentials.ps1`), enter your university's **VPN Host** (and **Tunnel Group**, if your Cisco client asks for one).
2. Open the Firefox extension popup and add/remove **Monitored domains** (e.g. `your-uni.edu`, `springer.com`).
3. Optionally edit `campusWifiSsids` in `%LOCALAPPDATA%\uni-vpn-auto\config.json` (by default `eduroam` is already included).

> **Note on 2FA / SAML**: Automated CLI login works with standard username/password (and optional tunnel group) profiles. Interactive browser SAML SSO or per-login TOTP prompts are not supported automatically.

## Configuration

Settings are stored in `%LOCALAPPDATA%\uni-vpn-auto\config.json` and can be edited either directly or via the browser extension popup:

| Setting | Default | Description |
| --- | --- | --- |
| `vpnHost` | `vpn.uni-halle.de` | Cisco VPN server hostname |
| `vpnCliPath` | `C:\Program Files (x86)\Cisco\Cisco Secure Client\vpncli.exe` | Path to `vpncli.exe` (also auto-detects AnyConnect paths) |
| `disconnectDelaySeconds` | `60` | Grace period after the last uni tab closes before disconnecting |
| `skipOnCampusWifi` | `true` | Skip auto-connect on campus Wi-Fi SSIDs |
| `campusWifiSsids` | `["eduroam", "uni-halle", "MLU"]` | Wi-Fi SSIDs treated as on-campus |
| `closeGuiBeforeConnect` | `true` | Closes `csc_ui.exe` / `vpnui.exe` before `vpncli.exe` connects (Cisco blocks CLI while GUI is open) |
| `domains` | `uni-halle.de`, `studip.uni-halle.de`, ... | Domains that trigger automatic VPN |

## Security & Privacy

- **Encrypted credentials**: Your password is encrypted with Windows DPAPI (`CurrentUser` scope) and stored only in `%LOCALAPPDATA%\uni-vpn-auto\credentials.json`. Only your Windows user account on your PC can decrypt it.
- **Local-only API**: The helper listens exclusively on `127.0.0.1:47821` and rejects browser requests from regular websites (only `moz-extension://` / `chrome-extension://` origins and local tray calls are permitted).
- **No telemetry**: No data ever leaves your computer except your normal Cisco VPN login to your university server.
- **Lockout protection**: If Cisco reports an authentication error, auto-retries stop immediately until you update your credentials or connect manually.

## Troubleshooting

- **Popup says "Helper offline"**: Start the tray app via `scripts\start.ps1` (or `npm run start:tray`) and make sure Node.js 20+ is installed.
- **VPN fails to connect while Cisco GUI is open**: Cisco Secure Client blocks `vpncli.exe` while its GUI is running. `closeGuiBeforeConnect` is enabled by default to handle this automatically.
- **Authentication paused / error badge (`!`)**: Right-click the tray icon → **Setup VPN credentials...** to re-enter your username, password, or tunnel group, then click **Connect**.
- **Check logs**: Right-click the tray icon → **Open log file** (or open `%LOCALAPPDATA%\uni-vpn-auto\helper.log`).
- **Custom Cisco install path**: Set `vpnCliPath` in `%LOCALAPPDATA%\uni-vpn-auto\config.json` to the full path of your `vpncli.exe`.

## Uninstall

Run the uninstall script to stop the background helper, remove Windows Startup autostart, and optionally delete saved credentials/config:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

Then remove the **Uni VPN Auto** add-on in your browser's extensions page and delete this folder.

## Development & Tests

```powershell
npm test
```

## License

MIT — see [LICENSE](LICENSE).
