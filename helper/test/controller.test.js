import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CONFIG } from '../src/config.js';
import { VpnController } from '../src/controller.js';

function createHarness(overrides = {}) {
  let currentTime = 1_000_000;
  let state = 'disconnected';
  let connectCalls = 0;
  let disconnectCalls = 0;
  let wifiSsid = 'HomeWiFi';
  let connectError = null;
  let config = { ...DEFAULT_CONFIG, disconnectDelaySeconds: 30, heartbeatTimeoutSeconds: 45, ...overrides.config };

  const vpnClient = {
    async getState() {
      return { state, raw: state };
    },
    async connect() {
      connectCalls += 1;
      if (connectError) throw connectError;
      state = 'connected';
      return { ok: true, state };
    },
    async disconnect() {
      disconnectCalls += 1;
      state = 'disconnected';
      return { ok: true, state };
    },
  };

  const silentLogger = { info() {}, warn() {}, error() {} };

  const controller = new VpnController({
    config,
    saveConfig: (next) => {
      config = next;
      return config;
    },
    vpnClient,
    loadCredentials: async () => ({
      host: 'vpn.uni-halle.de',
      group: null,
      username: 'student',
      password: 'secret',
    }),
    hasStoredCredentials: () => true,
    getWifiSsid: async () => wifiSsid,
    logger: silentLogger,
    now: () => currentTime,
  });

  return {
    controller,
    advance: (ms) => { currentTime += ms; },
    setWifi: (ssid) => { wifiSsid = ssid; },
    setConnectError: (err) => { connectError = err; },
    counts: () => ({ connectCalls, disconnectCalls, state }),
  };
}

test('auto-connects when uni tab opens and auto-disconnects after grace delay when closed', async () => {
  const h = createHarness();
  await h.controller.tick();

  // Open a uni tab
  let status = await h.controller.reportTabs({
    activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }],
  });
  assert.equal(status.vpnState, 'connected');
  assert.equal(status.managedByAuto, true);
  assert.equal(h.counts().connectCalls, 1);

  // Close all uni tabs -> should schedule disconnect, not disconnect immediately
  status = await h.controller.reportTabs({ activeTabs: [] });
  assert.equal(status.vpnState, 'connected');
  assert.equal(status.disconnectInSeconds, 30);
  assert.equal(h.counts().disconnectCalls, 0);

  // Advance 15s -> still connected
  h.advance(15_000);
  status = await h.controller.tick();
  assert.equal(status.vpnState, 'connected');
  assert.equal(status.disconnectInSeconds, 15);

  // Advance another 16s -> disconnects
  h.advance(16_000);
  status = await h.controller.tick();
  assert.equal(status.vpnState, 'disconnected');
  assert.equal(h.counts().disconnectCalls, 1);
});

test('cancels pending disconnect if a uni tab is reopened before grace period ends', async () => {
  const h = createHarness();
  await h.controller.tick();

  await h.controller.reportTabs({ activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }] });
  await h.controller.reportTabs({ activeTabs: [] });
  h.advance(10_000);

  // Reopen uni tab
  const status = await h.controller.reportTabs({
    activeTabs: [{ id: 2, url: 'https://loewenportal.uni-halle.de/' }],
  });
  assert.equal(status.disconnectInSeconds, null);
  assert.equal(status.vpnState, 'connected');

  h.advance(60_000);
  await h.controller.reportTabs({
    activeTabs: [{ id: 2, url: 'https://loewenportal.uni-halle.de/' }],
  });
  assert.equal(h.counts().disconnectCalls, 0);
});

test('skips auto-connect when already on campus Wi-Fi (eduroam)', async () => {
  const h = createHarness();
  h.setWifi('eduroam');
  await h.controller.tick();

  const status = await h.controller.reportTabs({
    activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }],
  });
  assert.equal(status.onCampusWifi, true);
  assert.equal(status.vpnState, 'disconnected');
  assert.equal(h.counts().connectCalls, 0);
});

test('pauses auto-retries after AUTH_FAILED to prevent account lockout', async () => {
  const h = createHarness();
  const authErr = new Error('VPN authentication failed');
  authErr.code = 'AUTH_FAILED';
  h.setConnectError(authErr);

  await h.controller.tick();
  let status = await h.controller.reportTabs({
    activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }],
  });
  assert.equal(status.authBlocked, true);
  assert.equal(h.counts().connectCalls, 1);

  // Subsequent ticks must not retry automatically
  h.advance(120_000);
  status = await h.controller.tick();
  assert.equal(h.counts().connectCalls, 1);
});

test('disconnects after browser heartbeat timeout (browser closed)', async () => {
  const h = createHarness();
  await h.controller.tick();
  await h.controller.reportTabs({ activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }] });
  assert.equal(h.counts().state, 'connected');

  // Browser closes -> no heartbeats for 46s -> tabs cleared, disconnect scheduled (30s)
  h.advance(46_000);
  let status = await h.controller.tick();
  assert.equal(status.activeTabCount, 0);
  assert.equal(status.disconnectInSeconds, 30);

  // After 31s -> disconnected
  h.advance(31_000);
  status = await h.controller.tick();
  assert.equal(status.vpnState, 'disconnected');
});

test('tracks tabs independently across multiple browsers (e.g. Firefox + Chrome)', async () => {
  const h = createHarness();
  await h.controller.tick();

  // Firefox opens a uni tab
  await h.controller.reportTabs({
    clientId: 'firefox-1',
    activeTabs: [{ id: 1, url: 'https://studip.uni-halle.de/' }],
  });
  assert.equal(h.counts().state, 'connected');

  // Chrome is also open with 0 uni tabs -> must NOT trigger disconnect
  let status = await h.controller.reportTabs({
    clientId: 'chrome-1',
    activeTabs: [],
  });
  assert.equal(status.activeTabCount, 1);
  assert.equal(status.disconnectInSeconds, null);
  assert.equal(status.vpnState, 'connected');

  // Firefox closes its uni tab -> now 0 tabs across all browsers -> schedules disconnect
  status = await h.controller.reportTabs({
    clientId: 'firefox-1',
    activeTabs: [],
  });
  assert.equal(status.activeTabCount, 0);
  assert.equal(status.disconnectInSeconds, 30);
});
