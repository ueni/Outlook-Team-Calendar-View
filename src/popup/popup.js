import { loadConfig } from '../lib/config.js';

const cfg = await loadConfig();
const prof = cfg.profiles.find((p) => p.id === cfg.activeProfileId);
document.getElementById('info').textContent =
  `${cfg.persons.length} people · ${cfg.groups.length} groups · ${cfg.source.type === 'owa' ? 'Outlook session' : 'demo data'}${prof ? ` · ${prof.name}` : ''}`;
document.getElementById('open').addEventListener('click', async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('src/teamview/teamview.html') });
  window.close();
});
document.getElementById('settings').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });
