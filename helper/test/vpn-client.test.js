import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildConnectStdin,
  detectAuthFailure,
  detectPrompt,
  parseVpnState,
  sanitizeOutput,
} from '../src/vpn-client.js';
import { isCampusWifi, parseCurrentSsid } from '../src/wifi.js';

test('parseVpnState handles German Cisco Secure Client output (takes last state)', () => {
  const sample = `
Cisco Secure Client (version 5.1.21.2728) release.
  >> state: Unbekannt
  >> state: Verbindung getrennt
  >> state: Verbindung getrennt
  >> notice: Bereit zur Verbindung.
`;
  assert.equal(parseVpnState(sample), 'disconnected');
  assert.equal(parseVpnState('  >> state: Verbunden\n'), 'connected');
  assert.equal(parseVpnState('  >> state: Verbinden...\n'), 'connecting');
  assert.equal(parseVpnState('  >> state: Verbindung wird getrennt\n'), 'disconnecting');
  assert.equal(parseVpnState('  >> state: Erneut verbinden\n'), 'reconnecting');
});

test('parseVpnState handles English Cisco Secure Client output', () => {
  assert.equal(parseVpnState('  >> state: Disconnected\n'), 'disconnected');
  assert.equal(parseVpnState('  >> state: Connected\n'), 'connected');
  assert.equal(parseVpnState('  >> state: Connecting\n'), 'connecting');
  assert.equal(parseVpnState('  >> state: Disconnecting\n'), 'disconnecting');
  assert.equal(parseVpnState('  >> state: Reconnecting\n'), 'reconnecting');
});

test('buildConnectStdin includes group only when provided', () => {
  const withoutGroup = buildConnectStdin({
    host: 'vpn.uni-halle.de',
    group: null,
    username: 'abcde',
    password: 'secret',
  });
  assert.equal(withoutGroup, 'connect vpn.uni-halle.de\r\nabcde\r\nsecret\r\ny\r\n');

  const withGroup = buildConnectStdin({
    host: 'vpn.uni-halle.de',
    group: 'MLU-Full',
    username: 'abcde',
    password: 'secret',
  });
  assert.equal(withGroup, 'connect vpn.uni-halle.de\r\nMLU-Full\r\nabcde\r\nsecret\r\ny\r\n');
});

test('sanitizeOutput redacts password and detectAuthFailure catches German/English errors', () => {
  assert.equal(sanitizeOutput('Password: mySecret123 failed', 'mySecret123'), 'Password: *** failed');
  assert.equal(detectAuthFailure('Login failed.'), true);
  assert.equal(detectAuthFailure('Anmeldung fehlgeschlagen'), true);
  assert.equal(detectAuthFailure('Connected successfully'), false);
});

test('detectPrompt recognizes German and English Cisco Secure Client prompts', () => {
  assert.equal(detectPrompt('    0) VPN\n    1) VPN-2FA\nGruppe: [VPN] '), 'group');
  assert.equal(detectPrompt('Group: [VPN] '), 'group');
  assert.equal(detectPrompt('Benutzername: '), 'username');
  assert.equal(detectPrompt('Username: [abcde] '), 'username');
  assert.equal(detectPrompt('Kennwort: '), 'password');
  assert.equal(detectPrompt('Password: '), 'password');
  assert.equal(detectPrompt('Passcode: '), 'password');
  assert.equal(detectPrompt('Akzeptieren? [y/n]: '), 'accept');
  assert.equal(detectPrompt('>> state: Getrennt\nVPN> '), null);
});

test('parseCurrentSsid and isCampusWifi work on Windows netsh output', () => {
  const netshOut = `
    Name                   : WLAN
    Beschreibung           : Intel(R) Wi-Fi 6E
    Status                 : Verbunden
    SSID                   : eduroam
    BSSID                  : aa:bb:cc:dd:ee:ff
`;
  const ssid = parseCurrentSsid(netshOut);
  assert.equal(ssid, 'eduroam');
  assert.equal(isCampusWifi(ssid, ['eduroam', 'uni-halle']), true);
  assert.equal(isCampusWifi('HomeWifi', ['eduroam', 'uni-halle']), false);
});
