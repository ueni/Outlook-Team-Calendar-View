// Configuration model + persistence (chrome.storage.local).
import { t, LANGS } from './i18n.js';
import { normalizeMilestones } from './milestones.js';

export const CONFIG_KEY = 'teamviewConfig';

/** A person's calendar is identified by the mailbox address (case-insensitive). */
export const calendarKey = (email) => String(email ?? '').trim().toLowerCase();

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_CALENDAR = {
  mode: 'outlook',              // outlook = take week settings from Outlook (when connected) | manual
  weekStartDay: 1,              // 0 = Sunday … 6 = Saturday
  firstWeekOfYear: 'firstDay',  // firstDay | firstFourDayWeek (ISO) | firstFullWeek
  workDays: 62,                 // bitmask, bit0 = Sunday (62 = Mon–Fri)
};

export function defaultProfile(overrides = {}) {
  return {
    id: uid('prof'),
    name: t('demo.holidays'),
    groupIds: [],              // empty = all groups
    statuses: ['oof', 'autoReply'], // holidays and automatic replies
    minHours: 10,              // whole days only: ignore short blocks (half days, appointments)
    includeKeywords: '',
    excludeKeywords: '',
    unknownSubject: 'keep',    // keep | drop entries without visible subject when include keywords are set
    workdayStart: 8,
    workdayEnd: 17,
    showWeekends: false,
    hideEmpty: false,
    granularity: 'day',        // day | week
    rangeWeeks: 12,
    startOffsetWeeks: 0,       // relative to current week
    ...overrides,
  };
}

/**
 * Empty start: no teams and people, the views back to the default holiday view.
 * Keeps the data source, calendar weeks and appearance (theme, language).
 */
export function clearedConfig(current) {
  const holidays = defaultProfile();
  return { ...current, persons: [], groups: [], profiles: [holidays], activeProfileId: holidays.id };
}

export function demoConfig() {
  const names = [
    ['Anna Becker', 'Dev'], ['Ben Schulz', 'Dev'], ['Clara Wagner', 'Dev'], ['David Hoffmann', 'Dev'],
    ['Eva Koch', 'Dev'], ['Felix Richter', 'QA'], ['Greta Klein', 'QA'], ['Hannes Wolf', 'QA'],
    ['Ida Neumann', 'PM'], ['Jonas Schwarz', 'PM'], ['Klara Zimmermann', 'PM'], ['Lukas Braun', 'Dev'],
  ];
  const persons = names.map(([name]) => ({
    id: uid('p'), name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
  }));
  const groupOf = (t) => persons.filter((_, i) => names[i][1] === t).map((p) => p.id);
  const groups = [
    { id: uid('g'), name: t('demo.dev'), memberIds: groupOf('Dev'), minAvailable: 3 },
    { id: uid('g'), name: t('demo.qa'), memberIds: groupOf('QA'), minAvailable: 2 },
    { id: uid('g'), name: t('demo.pm'), memberIds: groupOf('PM'), minAvailable: 1 },
  ];
  const holidays = defaultProfile();
  const all = defaultProfile({
    name: t('demo.all'),
    statuses: ['oof', 'busy', 'workingElsewhere', 'tentative', 'autoReply'],
    minHours: 0, rangeWeeks: 4,
  });
  const devWeeks = defaultProfile({
    name: t('demo.devWeeks'),
    groupIds: [groups[0].id], granularity: 'week', rangeWeeks: 26,
  });
  return {
    version: 1,
    source: { type: 'demo' },
    calendar: { ...DEFAULT_CALENDAR },
    ui: { theme: 'auto', lang: 'auto' },
    persons, groups, profiles: [holidays, all, devWeeks], activeProfileId: holidays.id,
  };
}

/**
 * One person per mailbox: people with the same email address (case-insensitive) are merged into the first one,
 * teams keep references (memberIds) only to existing people, each at most once.
 */
export function normalizePeople(rawPersons, rawGroups) {
  const persons = [];
  const byKey = new Map();  // calendarKey → person
  const idMap = new Map();  // any original id → canonical id
  for (const p of Array.isArray(rawPersons) ? rawPersons : []) {
    if (!p?.email) continue;
    const key = calendarKey(p.email);
    let person = byKey.get(key);
    if (!person) {
      person = { id: p.id || uid('p'), name: p.name || String(p.email).trim(), email: String(p.email).trim() };
      byKey.set(key, person);
      persons.push(person);
    } else if ((!person.name || person.name === person.email) && p.name) person.name = p.name;
    if (p.id) idMap.set(p.id, person.id);
  }
  const groups = (Array.isArray(rawGroups) ? rawGroups : []).filter(Boolean).map((g) => ({
    id: g.id || uid('g'),
    name: g.name || 'Group',
    memberIds: [...new Set((Array.isArray(g.memberIds) ? g.memberIds : []).map((id) => idMap.get(id)).filter(Boolean))],
    minAvailable: Number(g.minAvailable) || 0,
    milestones: normalizeMilestones(g.milestones, () => uid('m')),
  }));
  return { persons, groups };
}

/** Make sure a (possibly imported / older) config has all fields. */
export function normalizeConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return demoConfig();
  const out = {
    version: 1,
    source: { type: cfg.source?.type === 'owa' ? 'owa' : 'demo' },
    calendar: normalizeCalendar(cfg.calendar),
    ui: {
      theme: ['light', 'dark', 'auto'].includes(cfg.ui?.theme) ? cfg.ui.theme : 'auto',
      lang: ['auto', ...LANGS].includes(cfg.ui?.lang) ? cfg.ui.lang : 'auto',
    },
    ...normalizePeople(cfg.persons, cfg.groups),
    profiles: Array.isArray(cfg.profiles) && cfg.profiles.length
      ? cfg.profiles.map((p) => defaultProfile({ ...p, id: p.id || uid('prof') }))
      : [defaultProfile()],
    activeProfileId: cfg.activeProfileId,
  };
  if (!out.profiles.some((p) => p.id === out.activeProfileId)) out.activeProfileId = out.profiles[0].id;
  return out;
}

export function normalizeCalendar(c) {
  const out = { ...DEFAULT_CALENDAR, ...(c || {}) };
  out.mode = out.mode === 'manual' ? 'manual' : 'outlook';
  out.weekStartDay = Number.isInteger(+out.weekStartDay) && +out.weekStartDay >= 0 && +out.weekStartDay <= 6 ? +out.weekStartDay : 1;
  if (!['firstDay', 'firstFourDayWeek', 'firstFullWeek'].includes(out.firstWeekOfYear)) out.firstWeekOfYear = 'firstDay';
  out.workDays = Number(out.workDays) & 127 || 62;
  return out;
}

/**
 * Parse a pasted person list. Accepts lines like
 *   "Anna Becker <anna@x.com>", "anna@x.com", "Anna Becker; anna@x.com", "anna@x.com, Anna Becker"
 */
export function parsePersons(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/[^\s<>,;"]+@[^\s<>,;"]+/);
    if (!m) continue;
    const email = m[0];
    const name = line.replace(m[0], '').replace(/[<>;,"\t]/g, ' ').replace(/\s+/g, ' ').trim();
    out.push({ email, name: name || email.split('@')[0] });
  }
  return out;
}

export async function loadConfig() {
  const r = await chrome.storage.local.get(CONFIG_KEY);
  if (!r[CONFIG_KEY]) {
    const cfg = demoConfig();
    await saveConfig(cfg);
    return cfg;
  }
  return normalizeConfig(r[CONFIG_KEY]);
}

export async function saveConfig(cfg) {
  await chrome.storage.local.set({ [CONFIG_KEY]: normalizeConfig(cfg) });
}
