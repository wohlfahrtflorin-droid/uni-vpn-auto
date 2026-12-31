import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  host: '127.0.0.1',
  port: 47821,
  vpnHost: 'vpn.uni-halle.de',
  vpnCliPath: 'C:\\Program Files (x86)\\Cisco\\Cisco Secure Client\\vpncli.exe',
  closeGuiBeforeConnect: true,
  autoEnabled: true,
  disconnectDelaySeconds: 60,
  heartbeatTimeoutSeconds: 45,
  pollIntervalSeconds: 5,
  skipOnCampusWifi: true,
  campusWifiSsids: ['eduroam', 'uni-halle', 'MLU'],
  domains: [
    'uni-halle.de',
    'studip.uni-halle.de',
    'loewenportal.uni-halle.de',
    'bibliothek.uni-halle.de',
    'ilias.uni-halle.de',
    'urz.uni-halle.de',
  ],
};

export function getDataDir() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(localAppData, 'uni-vpn-auto');
}

export function getConfigPath() {
  return path.join(getDataDir(), 'config.json');
}

export function getCredentialsPath() {
  return path.join(getDataDir(), 'credentials.json');
}

export function getLogPath() {
  return path.join(getDataDir(), 'helper.log');
}

export function ensureDataDir() {
  const dir = getDataDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadConfig() {
  ensureDataDir();
  const configPath = getConfigPath();
  if (!fs.existsSync(configPath)) {
    saveConfig(DEFAULT_CONFIG);
    return { ...DEFAULT_CONFIG };
  }
  try {
    const raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      domains: Array.isArray(parsed.domains) ? parsed.domains : [...DEFAULT_CONFIG.domains],
      campusWifiSsids: Array.isArray(parsed.campusWifiSsids)
        ? parsed.campusWifiSsids
        : [...DEFAULT_CONFIG.campusWifiSsids],
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config) {
  ensureDataDir();
  const configPath = getConfigPath();
  const merged = { ...DEFAULT_CONFIG, ...config };
  fs.writeFileSync(configPath, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}
