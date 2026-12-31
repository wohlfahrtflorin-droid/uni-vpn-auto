import { isCampusWifi } from './wifi.js';

export class VpnController {
  constructor({
    config,
    saveConfig,
    vpnClient,
    loadCredentials,
    hasStoredCredentials,
    getWifiSsid,
    logger = console,
    now = () => Date.now(),
  }) {
    this.config = config;
    this.saveConfig = saveConfig;
    this.vpnClient = vpnClient;
    this.loadCredentials = loadCredentials;
    this.hasStoredCredentials = hasStoredCredentials;
    this.getWifiSsid = getWifiSsid;
    this.logger = logger;
    this.now = now;

    this.vpnState = 'unknown';
    this.wifiSsid = null;
    this.onCampusWifi = false;
    this.clients = new Map();
    this.activeTabs = [];
    this.blockedTabs = [];
    this.lastHeartbeatAt = null;
    this.disconnectScheduledAt = null;
    this.managedByAuto = false;
    this.busy = false;
    this.lastError = null;
    this.authBlocked = false;
    this.connectCooldownUntil = 0;
    this.lastStateChangeAt = this.now();
  }

  getStatus() {
    const now = this.now();
    const disconnectInSeconds = this.disconnectScheduledAt
      ? Math.max(0, Math.ceil((this.disconnectScheduledAt - now) / 1000))
      : null;

    return {
      vpnState: this.vpnState,
      autoEnabled: this.config.autoEnabled,
      busy: this.busy,
      managedByAuto: this.managedByAuto,
      activeTabCount: this.activeTabs.length,
      activeTabs: this.activeTabs,
      blockedTabs: this.blockedTabs,
      disconnectInSeconds,
      wifiSsid: this.wifiSsid,
      onCampusWifi: this.onCampusWifi,
      hasCredentials: this.hasStoredCredentials(),
      authBlocked: this.authBlocked,
      lastError: this.lastError,
      lastStateChangeAt: this.lastStateChangeAt,
      config: {
        vpnHost: this.config.vpnHost,
        disconnectDelaySeconds: this.config.disconnectDelaySeconds,
        skipOnCampusWifi: this.config.skipOnCampusWifi,
        campusWifiSsids: this.config.campusWifiSsids,
        domains: this.config.domains,
      },
    };
  }

  async refreshEnvironment() {
    try {
      const { state } = await this.vpnClient.getState();
      if (state !== this.vpnState) {
        this.vpnState = state;
        this.lastStateChangeAt = this.now();
      }
      if (state === 'disconnected') {
        this.managedByAuto = false;
        this.disconnectScheduledAt = null;
      }
    } catch (err) {
      this.lastError = `Failed to query VPN state: ${err.message}`;
    }

    try {
      this.wifiSsid = await this.getWifiSsid();
      this.onCampusWifi =
        this.config.skipOnCampusWifi &&
        isCampusWifi(this.wifiSsid, this.config.campusWifiSsids);
    } catch {
      this.wifiSsid = null;
      this.onCampusWifi = false;
    }
  }

  rebuildTabLists() {
    const activeTabs = [];
    const blockedTabs = [];
    for (const [clientId, state] of this.clients.entries()) {
      for (const tab of state.activeTabs) {
        activeTabs.push({ ...tab, clientId });
      }
      for (const tab of state.blockedTabs) {
        blockedTabs.push({ ...tab, clientId });
      }
    }
    this.activeTabs = activeTabs;
    this.blockedTabs = blockedTabs;
  }

  async reportTabs({ clientId = 'default', activeTabs = [], blockedTabs = [] } = {}) {
    const id = typeof clientId === 'string' && clientId.trim() ? clientId.trim() : 'default';
    const now = this.now();
    this.clients.set(id, {
      activeTabs: Array.isArray(activeTabs) ? activeTabs : [],
      blockedTabs: Array.isArray(blockedTabs) ? blockedTabs : [],
      lastHeartbeatAt: now,
    });
    this.lastHeartbeatAt = now;
    this.rebuildTabLists();
    await this.reconcile();
    return this.getStatus();
  }

  async tick() {
    await this.refreshEnvironment();

    // Remove stale browser clients whose heartbeats timed out (browser closed).
    const now = this.now();
    const timeoutMs = (this.config.heartbeatTimeoutSeconds ?? 90) * 1000;
    let removedAny = false;
    for (const [clientId, state] of this.clients.entries()) {
      if (now - state.lastHeartbeatAt > timeoutMs) {
        this.clients.delete(clientId);
        removedAny = true;
      }
    }
    if (removedAny) {
      this.logger.info('Browser heartbeat timed out; clearing tabs for disconnected browser.');
      this.rebuildTabLists();
    }

    await this.reconcile();
    return this.getStatus();
  }

  async reconcile() {
    if (this.busy) return;
    const now = this.now();
    const needsVpn = this.activeTabs.length > 0;

    if (!this.config.autoEnabled) {
      this.disconnectScheduledAt = null;
      return;
    }

    if (needsVpn) {
      this.disconnectScheduledAt = null;

      if (this.onCampusWifi) {
        return;
      }
      if (this.authBlocked) {
        return;
      }
      if (now < this.connectCooldownUntil) {
        return;
      }
      if (this.vpnState === 'connected' || this.vpnState === 'connecting' || this.vpnState === 'reconnecting') {
        return;
      }

      await this.connect({ manual: false });
      return;
    }

    // No uni tabs open
    if (this.vpnState === 'connected' && this.managedByAuto) {
      if (this.disconnectScheduledAt === null) {
        const delayMs = Math.max(0, (this.config.disconnectDelaySeconds ?? 60) * 1000);
        this.disconnectScheduledAt = now + delayMs;
        this.logger.info(
          `No university tabs open. Scheduling VPN disconnect in ${this.config.disconnectDelaySeconds}s.`
        );
      }

      if (now >= this.disconnectScheduledAt) {
        this.disconnectScheduledAt = null;
        await this.disconnect();
      }
    } else {
      this.disconnectScheduledAt = null;
    }
  }

  async connect({ manual = true } = {}) {
    if (this.busy) return this.getStatus();
    this.busy = true;
    this.lastError = null;
    this.disconnectScheduledAt = null;
    if (manual) {
      this.authBlocked = false;
      this.connectCooldownUntil = 0;
    }

    try {
      const creds = await this.loadCredentials();
      const host = creds.host || this.config.vpnHost;
      this.vpnState = 'connecting';
      this.lastStateChangeAt = this.now();
      this.logger.info(`Connecting to ${host} (${manual ? 'manual' : 'auto'})...`);

      await this.vpnClient.connect({
        host,
        group: creds.group,
        username: creds.username,
        password: creds.password,
      });

      this.vpnState = 'connected';
      this.managedByAuto = !manual;
      this.lastStateChangeAt = this.now();
      this.logger.info(`Connected to ${host}.`);
    } catch (err) {
      this.lastError = err.message;
      this.logger.error(`VPN connect failed: ${err.message}`);
      if (err.code === 'AUTH_FAILED') {
        // Prevent account lockout by pausing auto-retries until user fixes credentials or connects manually
        this.authBlocked = true;
      } else {
        this.connectCooldownUntil = this.now() + 30_000;
      }
      await this.refreshEnvironment();
    } finally {
      this.busy = false;
    }

    return this.getStatus();
  }

  async disconnect() {
    if (this.busy) return this.getStatus();
    this.busy = true;
    this.lastError = null;
    this.disconnectScheduledAt = null;

    try {
      this.vpnState = 'disconnecting';
      this.lastStateChangeAt = this.now();
      this.logger.info('Disconnecting VPN...');
      await this.vpnClient.disconnect();
      this.vpnState = 'disconnected';
      this.managedByAuto = false;
      this.lastStateChangeAt = this.now();
      this.logger.info('VPN disconnected.');
    } catch (err) {
      this.lastError = err.message;
      this.logger.error(`VPN disconnect failed: ${err.message}`);
      await this.refreshEnvironment();
    } finally {
      this.busy = false;
    }

    return this.getStatus();
  }

  setAutoEnabled(enabled) {
    this.config = this.saveConfig({ ...this.config, autoEnabled: Boolean(enabled) });
    if (!this.config.autoEnabled) {
      this.disconnectScheduledAt = null;
    } else {
      this.authBlocked = false;
      this.connectCooldownUntil = 0;
    }
    return this.getStatus();
  }

  updateConfig(partial) {
    const allowed = {};
    if (typeof partial.autoEnabled === 'boolean') allowed.autoEnabled = partial.autoEnabled;
    if (typeof partial.disconnectDelaySeconds === 'number' && partial.disconnectDelaySeconds >= 0) {
      allowed.disconnectDelaySeconds = Math.round(partial.disconnectDelaySeconds);
    }
    if (typeof partial.skipOnCampusWifi === 'boolean') {
      allowed.skipOnCampusWifi = partial.skipOnCampusWifi;
    }
    if (Array.isArray(partial.domains)) {
      allowed.domains = [...new Set(
        partial.domains
          .map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
          .filter(Boolean)
      )];
    }
    if (Array.isArray(partial.campusWifiSsids)) {
      allowed.campusWifiSsids = [...new Set(
        partial.campusWifiSsids.map((s) => String(s).trim()).filter(Boolean)
      )];
    }
    if (typeof partial.vpnHost === 'string' && partial.vpnHost.trim()) {
      allowed.vpnHost = partial.vpnHost.trim();
    }

    this.config = this.saveConfig({ ...this.config, ...allowed });
    return this.getStatus();
  }
}
