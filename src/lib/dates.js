// Date helpers. All "day keys" are local calendar days: 'YYYY-MM-DD'.

export const DAY_MS = 86400000;

export function pad(n) {
  return String(n).padStart(2, '0');
}

export function dayKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDayKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Monday of the week containing d (local). */
export function startOfWeek(d) {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7; // Mon=0 .. Sun=6
  return addDays(s, -dow);
}

export function isWeekend(d) {
  const g = d.getDay();
  return g === 0 || g === 6;
}

/** ISO-8601 week number. */
export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((t - firstThursday) / DAY_MS - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
}

/** List of local day starts in [start, end). */
export function eachDay(start, end) {
  const out = [];
  for (let d = startOfDay(start); d < end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function overlapMs(aStart, aEnd, bStart, bEnd) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

export function fmtTime(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtDate(d, locale) {
  return d.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

// ---- configurable calendar weeks (match Outlook's settings) -------------------
// cal = { weekStartDay: 0..6 (0=Sunday), firstWeekOfYear: 'firstDay'|'firstFourDayWeek'|'firstFullWeek', workDays: bitmask (bit0=Sunday) }
export const DEFAULT_CAL = { weekStartDay: 1, firstWeekOfYear: 'firstFourDayWeek', workDays: 62 };

export function weekStart(d, weekStartDay = 1) {
  const s = startOfDay(d);
  return addDays(s, -((s.getDay() - weekStartDay + 7) % 7));
}

function firstWeekStartOfYear(year, cal) {
  const jan1 = new Date(year, 0, 1);
  const ws = weekStart(jan1, cal.weekStartDay);
  const offset = (jan1.getDay() - cal.weekStartDay + 7) % 7; // days of the old year in that week
  if (cal.firstWeekOfYear === 'firstFullWeek') return offset === 0 ? ws : addDays(ws, 7);
  if (cal.firstWeekOfYear === 'firstFourDayWeek') return 7 - offset >= 4 ? ws : addDays(ws, 7);
  return ws; // firstDay: the week containing Jan 1 is week 1
}

/** Week number according to the calendar settings. */
export function weekNumber(d, cal = DEFAULT_CAL) {
  const w = weekStart(d, cal.weekStartDay);
  let year = addDays(w, 6).getFullYear();
  let first = firstWeekStartOfYear(year, cal);
  if (w < first) { year -= 1; first = firstWeekStartOfYear(year, cal); }
  return 1 + Math.round((w - first) / (7 * DAY_MS));
}

export function isWorkDay(d, cal = DEFAULT_CAL) {
  return !!(cal.workDays & (1 << d.getDay()));
}

/** Outlook UserOptions -> cal */
export function calFromOutlook(uo) {
  const rule = { 2: 'firstFourDayWeek', 3: 'firstFullWeek' }[uo?.FirstWeekOfYear] || 'firstDay';
  return {
    weekStartDay: Number.isInteger(uo?.WeekStartDay) ? uo.WeekStartDay : 1,
    firstWeekOfYear: rule,
    workDays: uo?.WorkingHours?.WorkDays ?? uo?.WorkDays ?? 62,
    workStartMin: uo?.WorkingHours?.WorkHoursStartTimeInMinutes,
    workEndMin: uo?.WorkingHours?.WorkHoursEndTimeInMinutes,
  };
}
