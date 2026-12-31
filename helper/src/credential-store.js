import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { getCredentialsPath } from './config.js';

const execFileAsync = promisify(execFile);

export function hasStoredCredentials() {
  return fs.existsSync(getCredentialsPath());
}

export async function decryptDpapiString(encryptedPassword) {
  const psScript = [
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    '$sec = ConvertTo-SecureString $env:UNI_VPN_ENC',
    '$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)',
    'try { [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }',
  ].join('; ');

  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      windowsHide: true,
      timeout: 15000,
      env: { ...process.env, UNI_VPN_ENC: encryptedPassword },
    }
  );

  return stdout;
}

export async function loadCredentials() {
  const credPath = getCredentialsPath();
  if (!fs.existsSync(credPath)) {
    throw new Error('No VPN credentials found. Run scripts/setup-credentials.ps1 first.');
  }

  const raw = fs.readFileSync(credPath, 'utf8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);

  if (!data.username || !data.encryptedPassword) {
    throw new Error('Stored credentials are incomplete. Re-run scripts/setup-credentials.ps1.');
  }

  const password = await decryptDpapiString(data.encryptedPassword);
  return {
    host: data.host || null,
    group: data.group || null,
    username: data.username,
    password,
  };
}
