// Isolated-world content script on Outlook web.
// - relays extension requests to the MAIN-world bridge (owa-bridge.js)
// - adds a "Team view" button that opens the team chart as an overlay
(() => {
  if (window.__teamviewContent) return;
  window.__teamviewContent = true;

  let seq = 0;
  const pending = new Map();
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || ev.data?.channel !== 'teamview-res') return;
    const p = pending.get(ev.data.id);
    if (!p) return;
    pending.delete(ev.data.id);
    ev.data.ok ? p.resolve(ev.data.result) : p.reject(new Error(ev.data.error));
  });
  function bridge(op, args, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const id = `tv${++seq}`;
      pending.set(id, { resolve, reject });
      window.postMessage({ channel: 'teamview-req', id, op, args }, location.origin);
      setTimeout(() => { if (pending.delete(id)) reject(new Error('Outlook page did not answer (reload the Outlook tab).')); }, timeoutMs);
    });
  }

  // Calendar list in Outlook's left pane: <li aria-label="Group name"> … [role=option] entries.
  function calendarName(opt) {
    const t = opt.getAttribute('title') || '';
    const m = t.match(/[„“"«‚'](.+?)[“”"»‘']/);
    if (m) return m[1].trim();
    const div = opt.querySelector('div');
    return (div || opt).textContent.trim();
  }
  async function scrapeCalendarPane() {
    // Expand the pane's "show all" link if present (only changes the list's display).
    const more = [...document.querySelectorAll('button, a, [role=button], [role=link]')]
      .find((x) => /^(Alle anzeigen|Show all|Alle Kalender anzeigen)$/i.test(x.textContent.trim()));
    if (more) { more.click(); await new Promise((r) => setTimeout(r, 1200)); }
    const groups = [];
    for (const li of document.querySelectorAll('li[aria-label]')) {
      const opts = li.querySelectorAll('[role=option]');
      if (!li.querySelector('[role=listbox]') && !opts.length) {
        groups.push({ name: li.getAttribute('aria-label'), entries: [], collapsed: true });
        continue;
      }
      const entries = [...opts].map((o) => ({ name: calendarName(o), email: null })).filter((e) => e.name);
      groups.push({ name: li.getAttribute('aria-label'), entries });
    }
    return groups;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'openOverlay') {
      openOverlay(!!msg.settings);
      sendResponse({ ok: true });
      return false;
    }
    if (msg?.type === 'scrapeCalendarPane') {
      scrapeCalendarPane().then(
        (result) => sendResponse({ ok: true, result }),
        (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
      );
      return true;
    }
    if (msg?.type !== 'owaBridge') return false;
    bridge(msg.op, msg.args).then(
      (result) => sendResponse({ ok: true, result }),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
    );
    return true;
  });

  // ---- UI: floating button + overlay -------------------------------------
  let overlay = null;
  function openOverlay(settings) {
    if (overlay) {
      if (settings) overlay.querySelector('iframe').contentWindow.postMessage({ channel: 'teamview-ui', op: 'showSettings' }, '*');
      return;
    }
    toggleOverlay(settings);
  }
  function toggleOverlay(settings) {
    if (overlay) { overlay.remove(); overlay = null; return; }
    overlay = document.createElement('div');
    overlay.className = 'tv-overlay';
    overlay.innerHTML = '<div class="tv-overlay-bar"><span>Team calendar</span><button type="button" aria-label="Close team view">✕</button></div>';
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL(`src/teamview/teamview.html?embedded=1${settings === true ? '&settings=1' : ''}`);
    frame.title = 'Team calendar';
    overlay.appendChild(frame);
    overlay.querySelector('button').addEventListener('click', () => toggleOverlay());
    document.body.appendChild(overlay);
  }
  function ensureButton() {
    if (!document.body || document.getElementById('tv-launch')) return;
    const b = document.createElement('button');
    b.id = 'tv-launch';
    b.type = 'button';
    b.textContent = 'Team view';
    b.title = 'Show compressed team calendar (absences)';
    b.addEventListener('click', () => toggleOverlay());
    document.body.appendChild(b);
  }
  function syncButton() {
    ensureButton();
    const b = document.getElementById('tv-launch');
    if (b) b.hidden = !/\/calendar/i.test(location.pathname);
  }
  setInterval(syncButton, 1000);
  syncButton();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay) toggleOverlay(); });
})();
