// Outlook-web-app provider: builds the same GetUserAvailability request the
// Outlook web scheduling assistant sends, and parses its response.
// The actual HTTP call is executed inside a logged-in Outlook tab (owa-bridge.js).

const pad = (n) => String(n).padStart(2, '0');
export function utcString(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
}

export const MAX_DAYS = 42;   // Exchange availability window limit
export const MAX_PEOPLE = 20; // keep requests small

// Verified against Outlook on the web (Dec 2026): the JSON request must be wrapped in { request: ... }.
export function buildAvailabilityRequest(emails, startMs, endMs) {
  return { request: {
    __type: 'GetUserAvailabilityInternalJsonRequest:#Exchange',
    Header: {
      __type: 'JsonRequestHeaders:#Exchange',
      RequestServerVersion: 'V2018_01_08',
      TimeZoneContext: {
        __type: 'TimeZoneContext:#Exchange',
        TimeZoneDefinition: { __type: 'TimeZoneDefinitionType:#Exchange', Id: 'UTC' },
      },
    },
    Body: {
      __type: 'GetUserAvailabilityRequest:#Exchange',
      MailboxDataArray: emails.map((Address) => ({
        __type: 'MailboxData:#Exchange',
        Email: { __type: 'EmailAddress:#Exchange', Address },
        AttendeeType: 'Required',
        ExcludeConflicts: false,
      })),
      FreeBusyViewOptions: {
        __type: 'FreeBusyViewOptions:#Exchange',
        TimeWindow: { __type: 'Duration:#Exchange', StartTime: utcString(startMs), EndTime: utcString(endMs) },
        MergedFreeBusyIntervalInMinutes: 30,
        RequestedView: 'Detailed',
      },
    },
  } };
}

const STATUS_MAP = {
  oof: 'oof', busy: 'busy', tentative: 'tentative', workingelsewhere: 'workingElsewhere',
};

function parseTime(v) {
  if (!v) return NaN;
  const s = String(v);
  return Date.parse(/Z$|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
}

/** Pull the per-mailbox response list out of the various shapes OWA/EWS use. */
function responseList(json) {
  const b = json?.Body ?? json;
  return b?.Responses ?? b?.FreeBusyResponseArray ?? b?.ResponseMessages?.Items ?? [];
}

function eventsOf(resp) {
  const view = resp?.CalendarView ?? resp?.FreeBusyView ?? resp;
  return view?.Items ?? view?.CalendarEventArray ?? view?.CalendarEvents ?? [];
}

function errorOf(resp) {
  const r = resp?.ResponseMessage ?? resp;
  if (r?.ResponseClass && r.ResponseClass !== 'Success') return r.MessageText || r.ResponseCode || 'error';
  if (resp?.ResponseClass && resp.ResponseClass !== 'Success') return resp.MessageText || resp.ResponseCode;
  return null;
}

/** persons must be in the same order as the request's MailboxDataArray. */
export function parseAvailabilityResponse(json, persons) {
  const entries = [];
  const errors = [];
  responseList(json).forEach((resp, i) => {
    const p = persons[i];
    if (!p) return;
    const err = errorOf(resp);
    if (err) { errors.push(`${p.name}: ${err}`); return; }
    for (const ev of eventsOf(resp)) {
      const type = String(ev.FreeBusyType ?? ev.BusyType ?? ev.Status ?? '').toLowerCase();
      const status = STATUS_MAP[type];
      if (!status) continue;
      const details = ev.CalendarEventDetails ?? ev;
      const start = parseTime(ev.Start ?? ev.StartTime);
      const end = parseTime(ev.End ?? ev.EndTime);
      if (!(end > start)) continue;
      const isPrivate = !!(details.IsPrivate ?? ev.IsPrivate);
      entries.push({
        personId: p.id, start, end, status,
        subject: isPrivate ? null : (details.Subject || null),
        location: details.Location?.DisplayName ?? details.Location ?? null,
        isPrivate,
      });
    }
  });
  return { entries, errors };
}

/** Split range × persons into request jobs. */
export function planJobs(persons, startMs, endMs) {
  const jobs = [];
  for (let s = startMs; s < endMs; s += MAX_DAYS * 86400000) {
    const e = Math.min(endMs, s + MAX_DAYS * 86400000);
    for (let i = 0; i < persons.length; i += MAX_PEOPLE) jobs.push({ start: s, end: e, persons: persons.slice(i, i + MAX_PEOPLE) });
  }
  return jobs;
}

export function dedupe(entries) {
  const seen = new Set();
  return entries.filter((x) => {
    const k = `${x.personId}|${x.start}|${x.end}|${x.status}|${x.subject}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---- automatic replies (MailTips) ------------------------------------------------
// Outlook shows a colleague's automatic reply when you write to them; it reads it with GetMailTips.
// Verified against Outlook on the web (Dec 2026): the request is not wrapped, and every
// ResponseMessages item carries the EWS <m:MailTips> XML as MessageText. An active automatic reply
// has <t:OutOfOffice> with the reply as escaped HTML and, when scheduled, <t:Duration> in UTC.

export const MAILTIPS_BATCH = 20;

export function buildMailTipsRequest(emails, sendingAs) {
  const addr = (EmailAddress) => ({ __type: 'EmailAddress:#Exchange', EmailAddress, RoutingType: 'SMTP' });
  return {
    __type: 'GetMailTipsJsonRequest:#Exchange',
    Header: HDR_UTC,
    Body: {
      __type: 'GetMailTipsRequest:#Exchange',
      SendingAs: addr(sendingAs),
      Recipients: emails.map(addr),
      MailTipsRequested: 'OutOfOfficeMessage',
    },
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Plain text of an auto-reply HTML body (no DOM in the service worker). */
export function htmlToText(html) {
  return decodeEntities(String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h\d|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ''))
    .replace(/\u00a0/g, ' ')
    .split('\n').map((l) => l.replace(/[ \t\f\r]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const xmlTag = (xml, tag) => xml.match(new RegExp(`<t:${tag}\\b[^>]*>([\\s\\S]*?)</t:${tag}>`))?.[1];

/** One <m:MailTips> XML document → { email, message, start, end } or null when no automatic reply is on. */
export function parseMailTipXml(xml) {
  if (typeof xml !== 'string') return null;
  const email = decodeEntities(xmlTag(xml, 'EmailAddress') || '').trim().toLowerCase();
  const ooo = xmlTag(xml, 'OutOfOffice');
  if (!email || ooo == null) return null;
  const raw = xmlTag(ooo, 'Message');
  const message = raw ? htmlToText(decodeEntities(raw)) : '';
  const time = (tag) => { const v = xmlTag(ooo, tag); const ms = v ? Date.parse(v.trim()) : NaN; return Number.isFinite(ms) ? ms : null; };
  let start = time('StartTime');
  let end = time('EndTime');
  if (!(start != null && end > start)) { start = null; end = null; }
  if (!message && start == null) return null; // switched on without text or schedule: nothing to show
  return { email, message, start, end };
}

/** GetMailTips response → automatic replies of the requested people (by mailbox). */
export function parseMailTips(json, persons) {
  const byMail = new Map();
  for (const p of persons) {
    const k = String(p.email ?? '').trim().toLowerCase();
    if (!byMail.has(k)) byMail.set(k, []);
    byMail.get(k).push(p);
  }
  const msgs = json?.Body?.ResponseMessages ?? json?.ResponseMessages ?? [];
  const list = Array.isArray(msgs) ? msgs : (msgs.Items ?? []);
  const out = [];
  for (const m of list) {
    const tip = parseMailTipXml(m?.MessageText);
    if (!tip) continue;
    for (const p of byMail.get(tip.email) || []) out.push({ personId: p.id, ...tip });
  }
  return out;
}

// ---- calendar list import ------------------------------------------------------

const HDR_UTC = {
  __type: 'JsonRequestHeaders:#Exchange',
  RequestServerVersion: 'V2018_01_08',
  TimeZoneContext: { __type: 'TimeZoneContext:#Exchange', TimeZoneDefinition: { __type: 'TimeZoneDefinitionType:#Exchange', Id: 'UTC' } },
};

export function buildCalendarFoldersRequest() {
  return { __type: 'GetCalendarFoldersJsonRequest:#Exchange', Header: HDR_UTC, Body: { __type: 'GetCalendarFoldersRequest:#Exchange' } };
}

/** -> [{ name, entries: [{ name, email|null }] }] */
export function parseCalendarFolders(json) {
  return (json?.CalendarGroups || []).map((g) => ({
    name: g.GroupName || '',
    entries: (g.Calendars || []).map((c) => ({
      name: c.OwnerName || c.SharedOwnerName || c.CalendarName || '',
      calendarName: c.CalendarName || '',
      email: c.OwnerEmailAddress || c.SharedOwnerEmailAddress || null,
    })).filter((e) => e.name),
  }));
}

export function normName(s) {
  return String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Merge calendar groups seen in the Outlook page (DOM, names only, includes e.g. "Team: …" groups)
 * with those from GetCalendarFolders (with emails). Entries de-duplicated per group by name.
 */
export function mergeCalendarGroups(domGroups, apiGroups) {
  const emailByName = new Map();
  for (const g of apiGroups) for (const e of g.entries) if (e.email) {
    emailByName.set(normName(e.name), e.email);
    if (e.calendarName) emailByName.set(normName(e.calendarName), e.email);
  }
  const byName = new Map();
  const add = (g, source) => {
    const key = normName(g.name);
    let m = byName.get(key);
    if (!m) byName.set(key, (m = { name: g.name, sources: [], entries: [] }));
    if (!m.sources.includes(source)) m.sources.push(source);
    for (const e of g.entries) {
      const k = normName(e.name);
      const known = m.entries.find((x) => normName(x.name) === k);
      const email = e.email || emailByName.get(k) || null;
      if (known) { known.email = known.email || email; continue; }
      m.entries.push({ name: e.name, email });
    }
  };
  domGroups.forEach((g) => add(g, 'page'));
  apiGroups.forEach((g) => add(g, 'api'));
  return [...byName.values()].filter((g) => g.entries.length);
}

export function buildFindPeopleRequest(query, max = 5) {
  return {
    __type: 'FindPeopleJsonRequest:#Exchange',
    Header: HDR_UTC,
    Body: {
      __type: 'FindPeopleRequest:#Exchange',
      IndexedPageItemView: { __type: 'IndexedPageView:#Exchange', BasePoint: 'Beginning', Offset: 0, MaxEntriesReturned: max },
      QueryString: query,
      ParentFolderId: { __type: 'TargetFolderId:#Exchange', BaseFolderId: { __type: 'DistinguishedFolderId:#Exchange', Id: 'directory' } },
      PersonaShape: { __type: 'PersonaResponseShape:#Exchange', BaseShape: 'Default' },
      ShouldResolveOneOffEmailAddress: false,
    },
  };
}

/** Pick the directory entry for a calendar display name. -> { email, displayName, uncertain } | null */
export function pickPerson(json, name) {
  const list = (json?.Body?.ResultSet || []).filter((p) => p.EmailAddress?.EmailAddress);
  if (!list.length) return null;
  const n = normName(name);
  const exact = list.find((p) => [p.DisplayName, p.DisplayNameLastFirst, p.DisplayNameFirstLast, p.FileAs, p.EmailAddress?.Name]
    .some((x) => normName(x) === n));
  const hit = exact || list[0];
  return { email: hit.EmailAddress.EmailAddress, displayName: hit.DisplayName || name, uncertain: !exact && list.length > 1 };
}

/** FindPeople response -> [{ name, email }] */
export function peopleFromFindPeople(json) {
  const seen = new Set();
  return (json?.Body?.ResultSet || [])
    .filter((p) => p.EmailAddress?.EmailAddress)
    .map((p) => ({ name: p.DisplayName || p.EmailAddress.Name || p.EmailAddress.EmailAddress, email: p.EmailAddress.EmailAddress }))
    .filter((p) => { const k = p.email.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
