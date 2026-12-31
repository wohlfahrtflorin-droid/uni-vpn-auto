(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const BLOCK_PHRASES = [
    'dieser dienst ist vorübergehend nur im uni-netz erreichbar',
    'this service is temporarily available only via the university network',
    'nur über das uni-netz der mlu oder eine vpn-verbindung erreichbar',
  ];

  function isUniBlockPage() {
    const text = (document.body?.innerText || '').toLowerCase();
    return BLOCK_PHRASES.some((phrase) => text.includes(phrase));
  }

  function showToast(text, accent = '#2563eb') {
    let el = document.getElementById('uni-vpn-auto-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'uni-vpn-auto-toast';
      Object.assign(el.style, {
        position: 'fixed',
        top: '16px',
        right: '16px',
        zIndex: '2147483647',
        background: '#0f172a',
        color: '#f8fafc',
        border: `1px solid ${accent}`,
        borderLeft: `4px solid ${accent}`,
        borderRadius: '10px',
        padding: '12px 16px',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '13px',
        lineHeight: '1.4',
        boxShadow: '0 10px 25px rgba(0, 0, 0, 0.35)',
        maxWidth: '320px',
      });
      document.body.appendChild(el);
    }
    el.textContent = text;
  }

  if (!isUniBlockPage()) return;

  api.runtime
    .sendMessage({ type: 'UNI_BLOCK_PAGE_DETECTED' })
    .then((response) => {
      if (!response?.reachable) {
        showToast('Uni VPN Auto: Local helper is not running. Start the Uni VPN tray app.', '#ef4444');
        return;
      }
      const status = response.status;
      if (status?.vpnState === 'connected') {
        showToast('Uni VPN connected — reloading page...', '#16a34a');
        setTimeout(() => window.location.reload(), 800);
      } else if (status?.autoEnabled) {
        const host = status?.config?.vpnHost || 'university VPN';
        showToast(`Uni VPN Auto: Connecting to ${host}… Page will reload automatically.`, '#f59e0b');
      } else {
        showToast('Uni VPN Auto is paused. Open the extension popup to connect.', '#64748b');
      }
    })
    .catch(() => {
      // Ignore messaging errors if extension is reloading
    });
})();
