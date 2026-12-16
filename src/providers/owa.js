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

export function buildAvailabilityRequest(emails, startMs, endMs) {
  return {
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
  };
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
