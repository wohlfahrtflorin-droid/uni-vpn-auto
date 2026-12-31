import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const FALLBACK_VPNCLI_PATHS = [
  'C:\\Program Files (x86)\\Cisco\\Cisco Secure Client\\vpncli.exe',
  'C:\\Program Files (x86)\\Cisco\\Cisco AnyConnect Secure Mobility Client\\vpncli.exe',
  'C:\\Program Files\\Cisco\\Cisco Secure Client\\vpncli.exe',
];

export function resolveVpnCliPath(configuredPath) {
  if (configuredPath && fs.existsSync(configuredPath)) {
    return configuredPath;
  }
  for (const candidate of FALLBACK_VPNCLI_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return configuredPath || FALLBACK_VPNCLI_PATHS[0];
}

/**
 * Parses Cisco Secure Client / AnyConnect `vpncli.exe state` output
 * in both English and German locales. Uses the last `>> state:` line.
 */
export function parseVpnState(output) {
  if (!output) return 'unknown';
  const matches = [...output.matchAll(/>>\s*state:\s*([^\r\n]+)/gi)];
  if (matches.length === 0) return 'unknown';

  const rawState = matches[matches.length - 1][1].trim().toLowerCase();

  // Order matters: check "disconnecting" / "getrennt" before "connected" / "verbunden"
  if (
    rawState.includes('disconnecting') ||
    rawState.includes('verbindung wird getrennt') ||
    rawState.includes('trennen')
  ) {
    return 'disconnecting';
  }
  if (
    rawState.includes('disconnected') ||
    rawState.includes('verbindung getrennt') ||
    rawState.includes('getrennt')
  ) {
    return 'disconnected';
  }
  if (
    rawState.includes('reconnecting') ||
    rawState.includes('erneut verbinden') ||
    rawState.includes('wiederverbinden')
  ) {
    return 'reconnecting';
  }
  if (
    rawState.includes('connecting') ||
    rawState.includes('verbinden') ||
    rawState.includes('verbindungsaufbau') ||
    rawState.includes('wird verbunden')
  ) {
    return 'connecting';
  }
  if (rawState.includes('connected') || rawState.includes('verbunden')) {
    return 'connected';
  }
  return 'unknown';
}

export function detectAuthFailure(output) {
  if (!output) return false;
  const lower = output.toLowerCase();
  return (
    lower.includes('login failed') ||
    lower.includes('authentication failed') ||
    lower.includes('anmeldung fehlgeschlagen') ||
    lower.includes('authentifizierung fehlgeschlagen') ||
    lower.includes('invalid username') ||
    lower.includes('ungültige') ||
    lower.includes('fehlgeschlagen')
  );
}

export function buildConnectStdin({ host, group, username, password }) {
  const lines = [`connect ${host}`];
  if (group) {
    lines.push(group);
  }
  lines.push(username);
  lines.push(password);
  lines.push('y');
  return `${lines.join('\r\n')}\r\n`;
}

export function sanitizeOutput(output, secret) {
  if (!output) return '';
  let clean = output.replace(/\r/g, '');
  if (secret) {
    clean = clean.split(secret).join('***');
  }
  return clean.trim();
}

export class CiscoVpnClient {
  constructor({ vpnCliPath, closeGuiBeforeConnect = true, logger = console } = {}) {
    this.vpnCliPath = resolveVpnCliPath(vpnCliPath);
    this.closeGuiBeforeConnect = closeGuiBeforeConnect;
    this.logger = logger;
  }

  async getState() {
    const cli = resolveVpnCliPath(this.vpnCliPath);
    const { stdout, stderr } = await execFileAsync(cli, ['state'], {
      windowsHide: true,
      timeout: 15000,
    });
    const combined = `${stdout || ''}\n${stderr || ''}`;
    return {
      state: parseVpnState(combined),
      raw: combined.trim(),
    };
  }

  async closeGuiIfRunning() {
    if (!this.closeGuiBeforeConnect) return;
    try {
      await execFileAsync(
        'taskkill',
        ['/IM', 'vpnui.exe', '/F'],
        { windowsHide: true, timeout: 5000 }
      );
      this.logger.info('Closed Cisco Secure Client GUI (vpnui.exe) to allow CLI connect.');
      await new Promise((r) => setTimeout(r, 400));
    } catch {
      // vpnui.exe was not running; ignore
    }
  }

  async connect({ host, group, username, password }) {
    const cli = resolveVpnCliPath(this.vpnCliPath);
    await this.closeGuiIfRunning();

    const stdinPayload = buildConnectStdin({ host, group, username, password });

    const output = await new Promise((resolve, reject) => {
      const child = spawn(cli, ['-s'], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let combined = '';
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('vpncli connect timed out after 45s'));
      }, 45000);

      child.stdout.on('data', (chunk) => {
        combined += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        combined += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', () => {
        clearTimeout(timer);
        resolve(combined);
      });

      child.stdin.write(stdinPayload);
      child.stdin.end();
    });

    const safeOut = sanitizeOutput(output, password);
    const after = await this.getState();

    if (after.state === 'connected') {
      return { ok: true, state: after.state, output: safeOut };
    }

    const authFailed = detectAuthFailure(safeOut);
    const err = new Error(
      authFailed
        ? 'VPN authentication failed. Check stored credentials with setup-credentials.ps1.'
        : `VPN did not reach connected state (current: ${after.state}).`
    );
    err.code = authFailed ? 'AUTH_FAILED' : 'CONNECT_FAILED';
    err.output = safeOut;
    throw err;
  }

  async disconnect() {
    const cli = resolveVpnCliPath(this.vpnCliPath);
    const { stdout, stderr } = await execFileAsync(cli, ['disconnect'], {
      windowsHide: true,
      timeout: 20000,
    });
    const after = await this.getState();
    return {
      ok: after.state === 'disconnected',
      state: after.state,
      output: `${stdout || ''}\n${stderr || ''}`.trim(),
    };
  }
}
