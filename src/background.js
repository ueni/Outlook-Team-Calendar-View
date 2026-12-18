import { t, setLang } from './lib/i18n.js';
import { loadConfig } from './lib/config.js';
import { WHATS_NEW_KEY } from './lib/support.js';
import { demoAutoReplies, demoEntries } from './providers/demo.js';
import {
  MAILTIPS_BATCH, buildAvailabilityRequest, buildCalendarFoldersRequest, buildFindPeopleRequest, buildMailTipsRequest,
  dedupe, mergeCalendarGroups, parseAvailabilityResponse, parseCalendarFolders, parseMailTips, peopleFromFindPeople, pickPerson, planJobs,
} from './providers/owa.js';

const TEAMVIEW = 'src/teamview/teamview.html';
export const OUTLOOK_URLS = ['https://outlook.office.com/*', 'https://outlook.office365.com/*', 'https://outlook.cloud.microsoft/*'];

const OUTLOOK_HOST = /^https:\/\/(outlook\.office\.com|outlook\.office365\.com|outlook\.cloud\.microsoft)\//;

/** The Outlook tab the request came from (overlay iframe), else the best open Outlook tab. */
async function findOutlookTab(senderTab) {
  if (senderTab?.id && OUTLOOK_HOST.test(senderTab.url || '')) return senderTab.id;
  const tabs = await chrome.tabs.query({ url: OUTLOOK_URLS });
  if (!tabs.length) throw new Error(t('err.noTab'));
  tabs.sort((a, b) => (b.active - a.active) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return tabs[0].id;
}

async function bridge(tabId, op, args) {
  let res;
  try {
    res = await chrome.tabs.sendMessage(tabId, { type: 'owaBridge', op, args });
  } catch {
    throw new Error(t('err.notReady'));
  }
  if (!res?.ok) throw new Error(res?.error || t('err.bridge'));
  return res.result;
}

async function fetchOwa(persons, start, end, tabId, arPersons = []) {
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
  let autoReplies = [];
  try {
    if (arPersons.length) autoReplies = await fetchAutoReplies(tab, arPersons);
  } catch (e) {
    errors.push(t('err.autoReplies', { e: String(e.message || e) }));
  }
  return { entries: dedupe(entries), errors: [...new Set(errors)], autoReplies };
}

let ownAddress = null;
/** The automatic replies that are on right now (Outlook's MailTips, as when writing to someone). */
async function fetchAutoReplies(tab, persons) {
  if (!ownAddress) {
    const conf = await bridge(tab, 'owa', { action: 'GetOwaUserConfiguration', body: {} });
    ownAddress = conf?.SessionSettings?.UserEmailAddress || null;
    if (!ownAddress) throw new Error('own mailbox address unknown');
  }
  const out = [];
  for (let i = 0; i < persons.length; i += MAILTIPS_BATCH) {
    const batch = persons.slice(i, i + MAILTIPS_BATCH);
    const json = await bridge(tab, 'owa', { action: 'GetMailTips', body: buildMailTipsRequest(batch.map((p) => p.email), ownAddress) });
    out.push(...parseMailTips(json, batch));
  }
  return out;
}

async function calendarGroups(senderTab) {
  const tab = await findOutlookTab(senderTab);
  let dom = [];
  let domError = null;
  try {
    const r = await chrome.tabs.sendMessage(tab, { type: 'scrapeCalendarPane' });
    if (r?.ok) dom = r.result; else domError = r?.error;
  } catch (e) { domError = String(e.message || e); }
  const api = parseCalendarFolders(await bridge(tab, 'owa', { action: 'GetCalendarFolders', body: buildCalendarFoldersRequest() }));
  return {
    groups: mergeCalendarGroups(dom.filter((g) => !g.collapsed), api),
    collapsed: dom.filter((g) => g.collapsed).map((g) => g.name),
    onCalendarPage: dom.length > 0,
    domError,
  };
}

async function resolvePeople(names, senderTab) {
  const tab = await findOutlookTab(senderTab);
  const out = new Array(names.length);
  let next = 0;
  async function worker() {
    while (next < names.length) {
      const i = next++;
      try {
        const json = await bridge(tab, 'owa', { action: 'FindPeople', body: buildFindPeopleRequest(names[i]) });
        out[i] = { name: names[i], ...(pickPerson(json, names[i]) || { email: null }) };
      } catch (e) {
        out[i] = { name: names[i], email: null, error: String(e.message || e) };
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out;
}

/** Tab id of an open team view tab (not the Outlook overlay), or null. Needs no "tabs" permission. */
async function teamViewTabId(url) {
  if (chrome.runtime.getContexts) { // Chrome/Edge
    const ctx = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] }))
      .find((c) => c.documentUrl?.startsWith(url) && !c.documentUrl.includes('embedded=1') && c.tabId >= 0);
    return ctx ? ctx.tabId : null;
  }
  // Firefox: ask the open team view pages; a standalone one answers with its tab id.
  const r = await chrome.runtime.sendMessage({ type: 'teamViewTab' }).catch(() => null);
  return Number.isInteger(r?.tabId) ? r.tabId : null;
}

/**
 * Show the team view without opening new tabs when possible:
 * 1) Outlook tab open -> focus it and open the in-page overlay,
 * 2) a team view tab exists -> focus it,
 * 3) otherwise open one tab.
 */
async function openTeamView(settings) {
  const focus = async (tab) => {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  };
  const outlook = (await chrome.tabs.query({ url: OUTLOOK_URLS }))
    .sort((a, b) => (b.active - a.active) || (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
  if (outlook) {
    try {
      const r = await chrome.tabs.sendMessage(outlook.id, { type: 'openOverlay', settings });
      if (r?.ok) { await focus(outlook); return { where: 'outlook' }; }
    } catch { /* content script not ready (tab not reloaded) - fall through */ }
  }
  const url = chrome.runtime.getURL(TEAMVIEW);
  const tabId = await teamViewTabId(url);
  const existing = tabId != null && await chrome.tabs.get(tabId).catch(() => null);
  if (existing) {
    await focus(existing);
    if (settings) chrome.runtime.sendMessage({ type: 'showSettings' }).catch(() => {});
    return { where: 'tab' };
  }
  await chrome.tabs.create({ url: settings ? `${url}?settings=1` : url });
  return { where: 'new' };
}

async function handle(msg, sender) {
  setLang((await loadConfig().catch(() => null))?.ui?.lang); // error messages in the user's language
  switch (msg.type) {
    case 'fetchSchedule': {
      const { source, persons, start, end } = msg;
      // automatic replies do not depend on the range: the view asks for each mailbox once
      const ask = new Set(msg.autoReplyFor || []);
      const arPersons = persons.filter((p) => ask.has(String(p.email ?? '').trim().toLowerCase()));
      if (source.type === 'owa') return fetchOwa(persons, start, end, sender.tab, arPersons);
      return { entries: demoEntries(persons, new Date(start), new Date(end)), errors: [], autoReplies: demoAutoReplies(arPersons) };
    }
    case 'owaStatus': {
      try {
        const tab = await findOutlookTab(sender.tab);
        return { tab: true, ...(await bridge(tab, 'status')) };
      } catch (e) {
        return { tab: false, error: String(e.message || e) };
      }
    }
    case 'owaUserOptions': {
      const tab = await findOutlookTab(sender.tab);
      const json = await bridge(tab, 'owa', { action: 'GetOwaUserConfiguration', body: {} });
      const uo = json?.UserOptions || {};
      return {
        WeekStartDay: uo.WeekStartDay, FirstWeekOfYear: uo.FirstWeekOfYear, ShowWeekNumbers: uo.ShowWeekNumbers,
        WorkingHours: uo.WorkingHours, TimeZone: uo.TimeZone,
      };
    }
    case 'owaCalendarGroups':
      return calendarGroups(sender.tab);
    case 'owaResolvePeople':
      return resolvePeople(msg.names, sender.tab);
    case 'openTeamView':
      return openTeamView(!!msg.settings);
    case 'owaFindPeople': {
      const tab = await findOutlookTab(sender.tab);
      const json = await bridge(tab, 'owa', { action: 'FindPeople', body: buildFindPeopleRequest(msg.query, 8) });
      return peopleFromFindPeople(json);
    }
    default:
      throw new Error(`Unknown message ${msg.type}`);
  }
}

// After install/update, Outlook tabs that are already open still run the old content script,
// which has lost its connection to the extension. Attach the new one so no page reload is needed.
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  const version = chrome.runtime.getManifest().version;
  if (reason === 'update' && previousVersion && previousVersion !== version) {
    // "What's new" note in the toolbar popup, flagged with a small badge until the popup is opened.
    await chrome.storage.local.set({ [WHATS_NEW_KEY]: { version, from: previousVersion } });
    chrome.action.setBadgeBackgroundColor({ color: '#0f6cbd' }).catch(() => {});
    chrome.action.setBadgeText({ text: 'new' }).catch(() => {});
  }
  const tabs = await chrome.tabs.query({ url: OUTLOOK_URLS }).catch(() => []);
  for (const tab of tabs) {
    const target = { tabId: tab.id };
    try {
      // MAIN world survives extension reloads; the bridge's own guard skips a second copy.
      await chrome.scripting.executeScript({ target, files: ['src/content/owa-bridge.js'], world: 'MAIN' });
      await chrome.scripting.insertCSS({ target, files: ['src/content/outlook.css'] });
      await chrome.scripting.executeScript({ target, files: ['src/content/outlook.js'] });
    } catch { /* tab not ready / discarded: the manifest content scripts run on its next load */ }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (['owaBridge', 'showSettings', 'openOverlay', 'scrapeCalendarPane', 'teamViewTab'].includes(msg?.type)) return false; // meant for pages/content scripts
  handle(msg, sender).then(
    (result) => sendResponse({ ok: true, result }),
    (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
  );
  return true;
});
