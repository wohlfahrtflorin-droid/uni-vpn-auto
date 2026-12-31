import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Parses `netsh wlan show interfaces` output (English and German Windows).
 */
export function parseCurrentSsid(output) {
  if (!output) return null;
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    // Matches "    SSID                   : eduroam" but not "BSSID"
    const match = line.match(/^\s*SSID\s*:\s*(.+?)\s*$/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  return null;
}

export async function getCurrentWifiSsid() {
  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      windowsHide: true,
      timeout: 5000,
    });
    return parseCurrentSsid(stdout);
  } catch {
    return null;
  }
}

export function isCampusWifi(ssid, campusSsids = []) {
  if (!ssid) return false;
  const lower = ssid.toLowerCase();
  return campusSsids.some((candidate) => candidate && lower === candidate.toLowerCase());
}
