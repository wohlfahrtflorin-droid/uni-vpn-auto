const api = globalThis.browser ?? globalThis.chrome;
const actionApi = api.action ?? api.browserAction;
const sessionStorageApi = api.storage?.session ?? null;

const HELPER_URL = 'http://127.0.0.1:47821';
const DEFAULT_DOMAINS = [
  'uni-halle.de',
  'studip.uni-halle.de',
  'loewenportal.uni-halle.de',
  'bibliothek.uni-halle.de',
  'ilias.uni-halle.de',
  'urz.uni-halle.de',
];

let cachedDomains = [...DEFAULT_DOMAINS];
let cachedClientId = null;
let lastVpnState = 'unknown';
let lastStatus = null;
let helperReachable = false;
let runtimeStateLoaded = false;
const blockedTabIds = new Set();

function matchesDomain(urlString, domains) {
  if (!urlString) return false;
  try {
    const { hostname, protocol } = new URL(urlString);
    if (protocol !== 'http:' && protocol !== 'https:') return false;
    const host = hostname.toLowerCase();
    return domains.some((domain) => {
      const d = domain.toLowerCase().trim();
      if (!d) return false;
      return host === d || host.endsWith(`.${d}`);
    });
  } catch {
    return false;
  }
}

async function getClientId() {
  if (cachedClientId) return cachedClientId;
  const result = await api.storage.local.get(['clientId']);
  if (typeof result.clientId === 'string' && result.clientId.trim()) {
    cachedClientId = result.clientId;
    return cachedClientId;
  }
  const generated =
    typeof crypto?.randomUUID === 'function'
      ? crypto.randomUUID()
      : `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  cachedClientId = generated;
  await api.storage.local.set({ clientId: generated });
  return cachedClientId;
}

async function loadRuntimeState() {
  if (runtimeStateLoaded || !sessionStorageApi) {
    runtimeStateLoaded = true;
    return;
  }
  try {
    const data = await sessionStorageApi.get(['lastVpnState', 'blockedTabIds']);
    if (typeof data.lastVpnState === 'string') {
      lastVpnState = data.lastVpnState;
    }
    if (Array.isArray(data.blockedTabIds)) {
      for (const id of data.blockedTabIds) {
        if (typeof id === 'number') blockedTabIds.add(id);
      }
    }
  } catch {
    // Ignore storage.session errors if unavailable
  }
  runtimeStateLoaded = true;
}

async function saveRuntimeState() {
  if (!sessionStorageApi) return;
  try {
    await sessionStorageApi.set({
      lastVpnState,
      blockedTabIds: [...blockedTabIds],
    });
  } catch {
    // Ignore storage.session errors
  }
}

async function loadDomainsFromStorage() {
  const result = await api.storage.local.get(['domains']);
  if (Array.isArray(result.domains) && result.domains.length > 0) {
    cachedDomains = result.domains;
  }
}

async function saveDomainsToStorage(domains) {
  if (Array.isArray(domains) && domains.length > 0) {
    cachedDomains = domains;
    await api.storage.local.set({ domains });
  }
}

function setBadge(text, color) {
  if (!actionApi) return;
  actionApi.setBadgeText({ text });
  if (color) {
    actionApi.setBadgeBackgroundColor({ color });
  }
  if (actionApi.setBadgeTextColor) {
    actionApi.setBadgeTextColor({ color: '#ffffff' });
  }
}

function updateBadge(status, reachable) {
  if (!reachable) {
    setBadge('!', '#ef4444');
    return;
  }
  if (!status) return;

  if (status.authBlocked || status.lastError) {
    setBadge('!', '#ef4444');
    return;
  }
  if (status.onCampusWifi) {
    setBadge('UNI', '#3b82f6');
    return;
  }
  if (status.vpnState === 'connected') {
    setBadge('ON', '#16a34a');
    return;
  }
  if (status.vpnState === 'connecting' || status.vpnState === 'reconnecting') {
    setBadge('...', '#f59e0b');
    return;
  }
  if (!status.autoEnabled) {
    setBadge('II', '#64748b');
    return;
  }
  setBadge('');
}

async function reloadBlockedTabs() {
  await loadRuntimeState();
  const ids = [...blockedTabIds];
  blockedTabIds.clear();
  await saveRuntimeState();

  for (const tabId of ids) {
    try {
      const tab = await api.tabs.get(tabId);
      if (tab && tab.url) {
        // If Stud.IP bounced to /dispatch.php/logout on the block page, reload root
        if (tab.url.includes('studip.uni-halle.de/dispatch.php/logout')) {
          await api.tabs.update(tabId, { url: 'https://studip.uni-halle.de/' });
        } else {
          await api.tabs.reload(tabId);
        }
      }
    } catch {
      // Tab may have been closed
    }
  }
}

async function syncWithHelper() {
  await loadRuntimeState();
  await loadDomainsFromStorage();
  const clientId = await getClientId();

  const allTabs = await api.tabs.query({});
  const activeTabs = [];
  const blockedTabs = [];

  for (const tab of allTabs) {
    const url = tab.url || '';
    if (matchesDomain(url, cachedDomains)) {
      activeTabs.push({ id: tab.id, url, title: tab.title || '' });
    }
    if (blockedTabIds.has(tab.id)) {
      blockedTabs.push({ id: tab.id, url });
    }
  }

  try {
    const response = await fetch(`${HELPER_URL}/api/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, activeTabs, blockedTabs }),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const status = await response.json();
    helperReachable = true;
    lastStatus = status;

    if (status.config && Array.isArray(status.config.domains)) {
      await saveDomainsToStorage(status.config.domains);
    }

    const justConnected = lastVpnState !== 'connected' && status.vpnState === 'connected';
    lastVpnState = status.vpnState;
    await saveRuntimeState();
    updateBadge(status, true);

    if (justConnected && blockedTabIds.size > 0) {
      // Give routing table a brief moment to settle after VPN connects
      setTimeout(() => {
        reloadBlockedTabs();
      }, 1500);
    }

    return { reachable: true, status };
  } catch {
    helperReachable = false;
    updateBadge(null, false);
    return { reachable: false, status: lastStatus };
  }
}

async function callHelper(path, method = 'POST', body = undefined) {
  const response = await fetch(`${HELPER_URL}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  if (data.config && Array.isArray(data.config.domains)) {
    await saveDomainsToStorage(data.config.domains);
  }
  lastStatus = data;
  helperReachable = true;
  updateBadge(data, true);
  return data;
}

// Tab lifecycle listeners
api.tabs.onCreated.addListener(() => {
  syncWithHelper();
});

api.tabs.onRemoved.addListener(async (tabId) => {
  await loadRuntimeState();
  if (blockedTabIds.delete(tabId)) {
    await saveRuntimeState();
  }
  syncWithHelper();
});

api.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    syncWithHelper();
  }
});

// Periodic heartbeat via Alarms API (+ active interval in MV2 background pages)
function ensureHeartbeatAlarm() {
  api.alarms.create('uni-vpn-heartbeat', { periodInMinutes: 0.5 });
}

api.runtime.onInstalled.addListener(() => {
  ensureHeartbeatAlarm();
  syncWithHelper();
});

api.runtime.onStartup.addListener(() => {
  ensureHeartbeatAlarm();
  syncWithHelper();
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'uni-vpn-heartbeat') {
    syncWithHelper();
  }
});

ensureHeartbeatAlarm();
syncWithHelper();

if (typeof window !== 'undefined') {
  setInterval(() => {
    syncWithHelper();
  }, 10000);
}

async function handleMessage(message, sender) {
  if (message.type === 'UNI_BLOCK_PAGE_DETECTED' && sender.tab?.id != null) {
    await loadRuntimeState();
    blockedTabIds.add(sender.tab.id);
    await saveRuntimeState();
    const result = await syncWithHelper();
    return { ok: true, ...result };
  }

  if (message.type === 'GET_STATUS') {
    return await syncWithHelper();
  }

  if (message.type === 'CONNECT') {
    const status = await callHelper('/api/connect', 'POST');
    return { reachable: true, status };
  }

  if (message.type === 'DISCONNECT') {
    const status = await callHelper('/api/disconnect', 'POST');
    return { reachable: true, status };
  }

  if (message.type === 'SET_AUTO') {
    const status = await callHelper('/api/auto', 'POST', { enabled: message.enabled });
    return { reachable: true, status };
  }

  if (message.type === 'UPDATE_CONFIG') {
    const status = await callHelper('/api/config', 'PUT', message.config);
    await syncWithHelper();
    return { reachable: true, status };
  }

  return { error: 'Unknown message type' };
}

// Messages from content script and popup (sendResponse + return true works in both Firefox and Chromium)
api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then(sendResponse)
    .catch((err) => {
      sendResponse({
        reachable: helperReachable,
        error: err?.message || 'Unexpected extension error',
      });
    });
  return true;
});
