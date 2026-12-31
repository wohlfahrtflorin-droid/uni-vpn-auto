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

export function detectPrompt(text) {
  if (!text) return null;
  if (/(?:^|[\r\n\s])(?:Gruppe|Group)\s*:/i.test(text)) return 'group';
  if (/(?:^|[\r\n\s])(?:Benutzername|Username)\s*:/i.test(text)) return 'username';
  if (/(?:^|[\r\n\s])(?:Kennwort|Passwort|Password|Passcode)\s*:/i.test(text)) return 'password';
  if (/(?:accept\?|akzeptieren\?|\[\s*[yj]\s*\/\s*n\s*\])/i.test(text)) return 'accept';
  return null;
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
    const guiExecutables = ['csc_ui.exe', 'vpnui.exe'];
    let closedAny = false;
    for (const exe of guiExecutables) {
      try {
        await execFileAsync(
          'taskkill',
          ['/IM', exe, '/F'],
          { windowsHide: true, timeout: 5000 }
        );
        this.logger.info(`Closed Cisco Secure Client GUI (${exe}) to allow CLI connect.`);
        closedAny = true;
      } catch {
        // process was not running; ignore
      }
    }
    if (closedAny) {
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  async connect({ host, group, username, password }) {
    const cli = resolveVpnCliPath(this.vpnCliPath);
    await this.closeGuiIfRunning();

    const output = await new Promise((resolve, reject) => {
      const child = spawn(cli, ['-s'], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let combined = '';
      let pending = '';
      let sentGroup = false;
      let sentUsername = false;
      let sentPassword = false;
      let sentAccept = false;
      let finishing = false;

      const finishSoon = () => {
        if (finishing) return;
        finishing = true;
        try {
          child.stdin.write('exit\r\n');
          child.stdin.end();
        } catch {
          // ignore
        }
        setTimeout(() => {
          if (!child.killed) {
            child.kill();
          }
        }, 1500);
      };

      const timer = setTimeout(() => {
        child.kill();
        const snippet = sanitizeOutput(combined, password).slice(-600);
        reject(new Error(`vpncli connect timed out after 45s. Output tail: ${snippet}`));
      }, 45000);

      const handleChunk = (chunk) => {
        const text = chunk.toString('utf8');
        combined += text;
        pending += text;

        if (finishing) return;

        // Fail fast on explicit Cisco CLI errors after connect starts
        if (/>>\s*error:/i.test(pending)) {
          pending = '';
          finishSoon();
          return;
        }

        // Complete immediately once connected
        if (/>>\s*state:\s*(?:Connected|Verbunden)\b/i.test(pending)) {
          pending = '';
          finishSoon();
          return;
        }

        const prompt = detectPrompt(pending);
        if (!prompt) return;

        if (prompt === 'group' && !sentGroup) {
          sentGroup = true;
          pending = '';
          child.stdin.write(`${group || ''}\r\n`);
        } else if (prompt === 'username') {
          if (sentUsername) {
            // Re-prompted for username => auth failed; abort to avoid account lockout
            pending = '';
            finishSoon();
            return;
          }
          sentUsername = true;
          pending = '';
          child.stdin.write(`${username}\r\n`);
        } else if (prompt === 'password') {
          if (sentPassword) {
            pending = '';
            finishSoon();
            return;
          }
          sentPassword = true;
          pending = '';
          child.stdin.write(`${password}\r\n`);
        } else if (prompt === 'accept' && !sentAccept) {
          sentAccept = true;
          pending = '';
          child.stdin.write('y\r\n');
        }
      };

      child.stdout.on('data', handleChunk);
      child.stderr.on('data', handleChunk);
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', () => {
        clearTimeout(timer);
        resolve(combined);
      });

      child.stdin.write(`connect ${host}\r\n`);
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
