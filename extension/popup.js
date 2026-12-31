const api = globalThis.browser ?? globalThis.chrome;

const statusDot = document.getElementById('statusDot');
const statusBadge = document.getElementById('statusBadge');
const alertBox = document.getElementById('alertBox');
const tabCount = document.getElementById('tabCount');
const wifiInfo = document.getElementById('wifiInfo');
const countdownRow = document.getElementById('countdownRow');
const countdownValue = document.getElementById('countdownValue');
const autoToggle = document.getElementById('autoToggle');
const connectBtn = document.getElementById('connectBtn');
const disconnectBtn = document.getElementById('disconnectBtn');
const domainList = document.getElementById('domainList');
const addDomainForm = document.getElementById('addDomainForm');
const domainInput = document.getElementById('domainInput');
const addCurrentBtn = document.getElementById('addCurrentBtn');
const delaySelect = document.getElementById('delaySelect');

let currentStatus = null;

async function sendMessage(msg) {
  try {
    return (await api.runtime.sendMessage(msg)) || { reachable: false };
  } catch {
    return { reachable: false };
  }
}

function showAlert(text) {
  if (!text) {
    alertBox.classList.add('hidden');
    alertBox.textContent = '';
    return;
  }
  alertBox.classList.remove('hidden');
  alertBox.textContent = text;
}

function render(response) {
  if (!response?.reachable || !response.status) {
    statusDot.className = 'logo-dot error';
    statusBadge.className = 'badge error';
    statusBadge.textContent = 'Helper offline';
    showAlert('Local Windows helper is not running. Start it with scripts/start.ps1 or the Uni VPN tray app.');
    connectBtn.disabled = true;
    disconnectBtn.disabled = true;
    autoToggle.disabled = true;
    return;
  }

  const s = response.status;
  currentStatus = s;

  // Status pill
  let stateClass = '';
  let stateLabel = s.vpnState || 'unknown';
  if (s.onCampusWifi) {
    stateClass = 'campus';
    stateLabel = 'Campus Wi-Fi';
  } else if (s.vpnState === 'connected') {
    stateClass = 'connected';
    stateLabel = 'Connected';
  } else if (s.vpnState === 'connecting' || s.vpnState === 'reconnecting') {
    stateClass = 'connecting';
    stateLabel = 'Connecting...';
  } else if (s.vpnState === 'disconnecting') {
    stateClass = 'connecting';
    stateLabel = 'Disconnecting...';
  } else if (s.vpnState === 'disconnected') {
    stateClass = '';
    stateLabel = 'Disconnected';
  }

  if (s.authBlocked) {
    stateClass = 'error';
  }

  statusDot.className = `logo-dot ${stateClass}`;
  statusBadge.className = `badge ${stateClass}`;
  statusBadge.textContent = stateLabel;

  // Alerts
  if (!s.hasCredentials) {
    showAlert('No VPN credentials saved yet. Run scripts/setup-credentials.ps1 first.');
  } else if (s.lastError) {
    showAlert(s.lastError);
  } else {
    showAlert('');
  }

  tabCount.textContent = String(s.activeTabCount ?? 0);
  wifiInfo.textContent = s.wifiSsid
    ? `${s.wifiSsid}${s.onCampusWifi ? ' (campus)' : ''}`
    : 'Ethernet / Unknown';

  if (typeof s.disconnectInSeconds === 'number') {
    countdownRow.classList.remove('hidden');
    countdownValue.textContent = `${s.disconnectInSeconds}s`;
  } else {
    countdownRow.classList.add('hidden');
  }

  autoToggle.disabled = false;
  autoToggle.checked = Boolean(s.autoEnabled);

  connectBtn.disabled = s.busy || s.vpnState === 'connected' || !s.hasCredentials;
  disconnectBtn.disabled = s.busy || s.vpnState === 'disconnected';

  if (s.config?.disconnectDelaySeconds != null) {
    const val = String(s.config.disconnectDelaySeconds);
    if ([...delaySelect.options].some((o) => o.value === val)) {
      delaySelect.value = val;
    }
  }

  renderDomains(s.config?.domains || []);
}

function renderDomains(domains) {
  domainList.replaceChildren();
  for (const domain of domains) {
    const chip = document.createElement('span');
    chip.className = 'domain-chip';
    chip.textContent = domain;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.title = `Remove ${domain}`;
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', async () => {
      const updated = domains.filter((d) => d !== domain);
      const res = await sendMessage({ type: 'UPDATE_CONFIG', config: { domains: updated } });
      render(res);
    });

    chip.appendChild(removeBtn);
    domainList.appendChild(chip);
  }
}

async function refresh() {
  const res = await sendMessage({ type: 'GET_STATUS' });
  render(res);
}

autoToggle.addEventListener('change', async () => {
  const res = await sendMessage({ type: 'SET_AUTO', enabled: autoToggle.checked });
  render(res);
});

connectBtn.addEventListener('click', async () => {
  connectBtn.disabled = true;
  statusBadge.textContent = 'Connecting...';
  const res = await sendMessage({ type: 'CONNECT' });
  render(res);
});

disconnectBtn.addEventListener('click', async () => {
  disconnectBtn.disabled = true;
  statusBadge.textContent = 'Disconnecting...';
  const res = await sendMessage({ type: 'DISCONNECT' });
  render(res);
});

addDomainForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = domainInput.value.trim().toLowerCase();
  if (!value || !currentStatus) return;
  const existing = currentStatus.config?.domains || [];
  const res = await sendMessage({
    type: 'UPDATE_CONFIG',
    config: { domains: [...existing, value] },
  });
  domainInput.value = '';
  render(res);
});

addCurrentBtn.addEventListener('click', async () => {
  if (!currentStatus) return;
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;
  try {
    const hostname = new URL(tab.url).hostname.toLowerCase();
    if (!hostname) return;
    const existing = currentStatus.config?.domains || [];
    const res = await sendMessage({
      type: 'UPDATE_CONFIG',
      config: { domains: [...existing, hostname] },
    });
    render(res);
  } catch {
    // Ignore non-http tabs (about:, moz-extension:, chrome-extension:, edge:)
  }
});

delaySelect.addEventListener('change', async () => {
  const seconds = Number(delaySelect.value);
  const res = await sendMessage({
    type: 'UPDATE_CONFIG',
    config: { disconnectDelaySeconds: seconds },
  });
  render(res);
});

refresh();
setInterval(refresh, 2500);
