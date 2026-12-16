import { loadConfig } from '../lib/config.js';
import { applyTheme } from '../lib/theme.js';

const cfg = await loadConfig();
applyTheme(cfg.ui.theme);
const prof = cfg.profiles.find((p) => p.id === cfg.activeProfileId);
document.getElementById('info').textContent =
  `${cfg.persons.length} people · ${cfg.groups.length} groups · ${cfg.source.type === 'owa' ? 'Outlook session' : 'demo data'}${prof ? ` · ${prof.name}` : ''}`;
// Never opens new tabs when avoidable: background shows the Outlook overlay or focuses the existing view.
const open = async (settings) => {
  await chrome.runtime.sendMessage({ type: 'openTeamView', settings });
  window.close();
};
document.getElementById('open').addEventListener('click', () => open(false));
document.getElementById('settings').addEventListener('click', () => open(true));
