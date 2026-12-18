import { loadConfig } from '../lib/config.js';
import { applyTheme } from '../lib/theme.js';
import { t, setLang, applyI18n } from '../lib/i18n.js';
import { SPONSOR_URL, REPO_URL } from '../lib/links.js';
import { WHATS_NEW_KEY } from '../lib/support.js';
import { hasOutlookAccess, requestOutlookAccess } from '../lib/access.js';

const cfg = await loadConfig();
applyTheme(cfg.ui.theme);
setLang(cfg.ui.lang);
applyI18n(document);
const prof = cfg.profiles.find((p) => p.id === cfg.activeProfileId);
document.getElementById('info').textContent =
  `${t('p.info', { p: cfg.persons.length, g: cfg.groups.length, src: t(cfg.source.type === 'owa' ? 'p.outlook' : 'p.demo') })}${prof ? ` · ${prof.name}` : ''}`;
// Never opens new tabs when avoidable: background shows the Outlook overlay or focuses the existing view.
const open = async (settings) => {
  await chrome.runtime.sendMessage({ type: 'openTeamView', settings });
  window.close();
};
document.getElementById('open').addEventListener('click', () => open(false));
document.getElementById('settings').addEventListener('click', () => open(true));
document.getElementById('sponsor').href = SPONSOR_URL;

if (!(await hasOutlookAccess())) {
  document.getElementById('access').hidden = false;
  document.getElementById('accessBtn').addEventListener('click', (e) => {
    e.preventDefault();
    // Firefox closes the popup while its permission prompt is open; the grant still applies.
    requestOutlookAccess().then((ok) => { if (ok) document.getElementById('access').hidden = true; });
  });
}

// After an update: one "what's new" note (shown once), then the toolbar badge goes away.
const news = (await chrome.storage.local.get(WHATS_NEW_KEY))[WHATS_NEW_KEY];
if (news?.version) {
  document.getElementById('newsTitle').textContent = t('news.title', { v: news.version });
  document.getElementById('newsLink').href = `${REPO_URL}/releases/tag/v${news.version}`;
  document.getElementById('newsSponsor').href = SPONSOR_URL;
  document.getElementById('news').hidden = false;
  await chrome.storage.local.remove(WHATS_NEW_KEY);
}
chrome.action.setBadgeText({ text: '' }).catch(() => {});
