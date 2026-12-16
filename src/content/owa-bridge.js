// Runs in the Outlook page's MAIN world (document_start).
// 1) Remembers the auth/session headers the Outlook web app itself sends to its
//    own service endpoint (service.svc), so we can make the same calls.
// 2) Executes calls on request of the extension's isolated content script.
// Headers are kept in this closure only - never stored or sent anywhere else.
(() => {
  if (window.__teamviewBridge) return;
  window.__teamviewBridge = true;

  const KEEP = /^(authorization|x-owa-canary|x-anchormailbox|x-owa-sessionid|x-owa-hosted-ux|x-req-source|x-routingparameter-sessionkey|prefer|ms-cv|x-owa-correlationid)$/i;
  let captured = {};
  let capturedAt = 0;

  function remember(url, headers) {
    try {
      const u = String(url);
      if (!/service\.svc|\/owa\//i.test(u)) return;
      const h = {};
      let hasAuth = false;
      for (const [k, v] of headers) {
        if (KEEP.test(k)) { h[k.toLowerCase()] = v; if (/authorization|x-owa-canary/i.test(k)) hasAuth = true; }
      }
      if (hasAuth) { captured = { ...captured, ...h }; capturedAt = Date.now(); }
    } catch { /* ignore */ }
  }

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input?.url;
      const hdrs = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      remember(url, hdrs.entries());
    } catch { /* ignore */ }
    return origFetch.apply(this, arguments);
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSet = XMLHttpRequest.prototype.setRequestHeader;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, url) { this.__tvUrl = url; this.__tvH = []; return origOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { this.__tvH?.push([k, v]); return origSet.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () { if (this.__tvH) remember(this.__tvUrl, this.__tvH); return origSend.apply(this, arguments); };

  function canaryFromCookie() {
    const m = document.cookie.match(/(?:^|;\s*)X-OWA-CANARY=([^;]+)/i);
    return m ? decodeURIComponent(m[1]) : null;
  }

  async function callOwa(action, body) {
    const headers = { ...captured };
    if (!headers['x-owa-canary']) { const c = canaryFromCookie(); if (c) headers['x-owa-canary'] = c; }
    headers.action = action;
    headers['content-type'] = 'application/json; charset=utf-8';
    const base = location.pathname.startsWith('/mail') || location.pathname.startsWith('/calendar') ? '' : '';
    const res = await origFetch(`${base}/owa/service.svc?action=${encodeURIComponent(action)}&app=Calendar`, {
      method: 'POST', credentials: 'include', headers, body: JSON.stringify(body),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (!res.ok) throw new Error(`Outlook ${action} failed: HTTP ${res.status} ${json?.Body?.MessageText || text.slice(0, 200)}`);
    return json;
  }

  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.data?.channel !== 'teamview-req') return;
    const { id, op, args } = ev.data;
    const reply = (payload) => window.postMessage({ channel: 'teamview-res', id, ...payload }, location.origin);
    try {
      if (op === 'status') {
        reply({ ok: true, result: { hasAuth: !!(captured.authorization || captured['x-owa-canary'] || canaryFromCookie()), capturedAt } });
      } else if (op === 'owa') {
        reply({ ok: true, result: await callOwa(args.action, args.body) });
      } else throw new Error(`unknown op ${op}`);
    } catch (e) {
      reply({ ok: false, error: String(e?.message || e) });
    }
  });
})();
