import { demoEntries } from './providers/demo.js';
import { buildAvailabilityRequest, dedupe, parseAvailabilityResponse, planJobs } from './providers/owa.js';

const TEAMVIEW = 'src/teamview/teamview.html';
export const OUTLOOK_URLS = ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*'];

const OUTLOOK_HOST = /^https:\/\/(outlook\.office\.com|outlook\.office365\.com|outlook\.cloud\.microsoft)\//;

/** The Outlook tab the request came from (overlay iframe), else the best open Outlook tab. */
async function findOutlookTab(senderTab) {
  if (senderTab?.id && OUTLOOK_HOST.test(senderTab.url || '')) return senderTab.id;
  const tabs = await chrome.tabs.query({ url: OUTLOOK_URLS });
  if (!tabs.length) throw new Error('No Outlook tab open. Open Outlook on the web (outlook.office.com) in this browser and sign in.');
  tabs.sort((a, b) => (b.active - a.active) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return tabs[0].id;
}

async function bridge(tabId, op, args) {
  let res;
  try {
    res = await chrome.tabs.sendMessage(tabId, { type: 'owaBridge', op, args });
  } catch {
    throw new Error('The Outlook tab is not ready. Reload the Outlook tab once after installing the extension.');
  }
  if (!res?.ok) throw new Error(res?.error || 'Outlook bridge error');
  return res.result;
}

async function fetchOwa(persons, start, end, tabId) {
  const tab = await findOutlookTab(tabId);
  const entries = [];
  const errors = [];
  for (const job of planJobs(persons, start, end)) {
    const req = buildAvailabilityRequest(job.persons.map((p) => p.email), job.start, job.end);
    const json = await bridge(tab, 'owa', { action: 'GetUserAvailabilityInternal', body: req });
    const r = parseAvailabilityResponse(json, job.persons);
    entries.push(...r.entries);
    errors.push(...r.errors);
  }
  return { entries: dedupe(entries), errors: [...new Set(errors)] };
}

async function handle(msg, sender) {
  switch (msg.type) {
    case 'fetchSchedule': {
      const { source, persons, start, end } = msg;
      if (source.type === 'owa') return fetchOwa(persons, start, end, sender.tab);
      return { entries: demoEntries(persons, new Date(start), new Date(end)), errors: [] };
    }
    case 'owaStatus': {
      try {
        const tab = await findOutlookTab(sender.tab);
        return { tab: true, ...(await bridge(tab, 'status')) };
      } catch (e) {
        return { tab: false, error: String(e.message || e) };
      }
    }
    case 'openTeamView':
      await chrome.tabs.create({ url: chrome.runtime.getURL(TEAMVIEW) });
      return { ok: true };
    default:
      throw new Error(`Unknown message ${msg.type}`);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'owaBridge') return false; // meant for content scripts
  handle(msg, sender).then(
    (result) => sendResponse({ ok: true, result }),
    (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
  );
  return true;
});
