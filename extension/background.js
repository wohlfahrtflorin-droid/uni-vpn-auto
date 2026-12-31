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
let lastVpnState = 'unknown';
let lastStatus = null;
let helperReachable = false;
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

async function loadDomainsFromStorage() {
  const result = await chrome.storage.local.get(['domains']);
  if (Array.isArray(result.domains) && result.domains.length > 0) {
    cachedDomains = result.domains;
  }
}

async function saveDomainsToStorage(domains) {
  if (Array.isArray(domains) && domains.length > 0) {
    cachedDomains = domains;
    await chrome.storage.local.set({ domains });
  }
}

function updateBadge(status, reachable) {
  if (!reachable) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    return;
  }
  if (!status) return;

  if (status.authBlocked || status.lastError) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    return;
  }
  if (status.onCampusWifi) {
    chrome.action.setBadgeText({ text: 'UNI' });
    chrome.action.setBadgeBackgroundColor({ color: '#3b82f6' });
    return;
  }
  if (status.vpnState === 'connected') {
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#16a34a' });
    return;
  }
  if (status.vpnState === 'connecting' || status.vpnState === 'reconnecting') {
    chrome.action.setBadgeText({ text: '...' });
    chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
    return;
  }
  if (!status.autoEnabled) {
    chrome.action.setBadgeText({ text: 'II' });
    chrome.action.setBadgeBackgroundColor({ color: '#64748b' });
    return;
  }
  chrome.action.setBadgeText({ text: '' });
}

async function reloadBlockedTabs() {
  const ids = [...blockedTabIds];
  blockedTabIds.clear();

  for (const tabId of ids) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab && tab.url) {
        // If Stud.IP bounced to /dispatch.php/logout on the block page, reload root
        if (tab.url.includes('studip.uni-halle.de/dispatch.php/logout')) {
          await chrome.tabs.update(tabId, { url: 'https://studip.uni-halle.de/' });
        } else {
          await chrome.tabs.reload(tabId);
        }
      }
    } catch {
      // Tab may have been closed
    }
  }
}

async function syncWithHelper() {
  await loadDomainsFromStorage();

  const allTabs = await chrome.tabs.query({});
  const activeTabs = [];
  const blockedTabs = [];

  for (const tab of allTabs) {
    const url = tab.url || tab.pendingUrl || '';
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
      body: JSON.stringify({ activeTabs, blockedTabs }),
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
chrome.tabs.onCreated.addListener(() => syncWithHelper());
chrome.tabs.onRemoved.addListener((tabId) => {
  blockedTabIds.delete(tabId);
  syncWithHelper();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    syncWithHelper();
  }
});

// Periodic heartbeat via Alarms API (MV3 safe)
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('uni-vpn-heartbeat', { periodInMinutes: 0.5 });
  syncWithHelper();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('uni-vpn-heartbeat', { periodInMinutes: 0.5 });
  syncWithHelper();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'uni-vpn-heartbeat') {
    syncWithHelper();
  }
});

// Faster in-memory tick while service worker is active (keeps countdowns snappy)
setInterval(() => {
  syncWithHelper();
}, 10000);

// Messages from content script and popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === 'UNI_BLOCK_PAGE_DETECTED' && sender.tab?.id) {
      blockedTabIds.add(sender.tab.id);
      const result = await syncWithHelper();
      sendResponse({ ok: true, ...result });
      return;
    }

    if (message.type === 'GET_STATUS') {
      const result = await syncWithHelper();
      sendResponse(result);
      return;
    }

    if (message.type === 'CONNECT') {
      const status = await callHelper('/api/connect', 'POST');
      sendResponse({ reachable: true, status });
      return;
    }

    if (message.type === 'DISCONNECT') {
      const status = await callHelper('/api/disconnect', 'POST');
      sendResponse({ reachable: true, status });
      return;
    }

    if (message.type === 'SET_AUTO') {
      const status = await callHelper('/api/auto', 'POST', { enabled: message.enabled });
      sendResponse({ reachable: true, status });
      return;
    }

    if (message.type === 'UPDATE_CONFIG') {
      const status = await callHelper('/api/config', 'PUT', message.config);
      await syncWithHelper();
      sendResponse({ reachable: true, status });
      return;
    }

    sendResponse({ error: 'Unknown message type' });
  })().catch((err) => {
    sendResponse({ reachable: helperReachable, error: err.message });
  });

  return true;
});
