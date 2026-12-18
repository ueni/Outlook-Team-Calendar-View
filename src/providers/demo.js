// Deterministic fake calendar data so the extension can be tried without an account.
import { addDays, startOfWeek } from '../lib/dates.js';
import { locale, t } from '../lib/i18n.js';

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let s = seed || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
}
function at(d, h, m = 0) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime(); }
function workdaysFrom(d, n) {
  let cur = d; let left = n;
  while (left > 0) { cur = addDays(cur, 1); if (cur.getDay() % 6 !== 0) left--; }
  return cur;
}

export function demoEntries(persons, start, end) {
  const out = [];
  for (const p of persons) {
    // Seed per person+week so ranges that overlap give identical data.
    // start two weeks early: a holiday (up to 10 workdays) that began before the range still shows
    for (let w = addDays(startOfWeek(new Date(start)), -14); w < end; w = addDays(w, 7)) {
      const r = rng(hash(`${p.email}|${w.toISOString().slice(0, 10)}`));
      const push = (s, e, status, subject) => out.push({ personId: p.id, start: s, end: e, status, subject, isPrivate: false });
      const roll = r();
      const dayIdx = Math.floor(r() * 5);
      const day = addDays(w, dayIdx);
      if (roll < 0.09) {
        const len = 3 + Math.floor(r() * 8); // 3..10 workdays vacation
        push(at(day, 0), at(workdaysFrom(day, len - 1), 0) + 86400000, 'oof', 'Urlaub / Vacation');
      } else if (roll < 0.14) {
        push(at(day, 0), at(day, 0) + 86400000 * (1 + Math.floor(r() * 2)), 'oof', 'Sick leave');
      } else if (roll < 0.20) {
        push(at(day, 8), at(day, 12, 30), 'oof', 'Half day off');
      } else if (roll < 0.27) {
        push(at(day, 0), at(addDays(day, 1 + Math.floor(r() * 2)), 0), 'workingElsewhere', 'Customer visit');
      } else if (roll < 0.31) {
        push(at(day, 9), at(day, 17), 'busy', 'Training');
      }
      // A few meetings each week
      for (let i = 0; i < 3; i++) {
        const d = addDays(w, Math.floor(r() * 5));
        const h = 9 + Math.floor(r() * 7);
        push(at(d, h), at(d, h + 1), r() < 0.8 ? 'busy' : 'tentative', r() < 0.5 ? 'Team sync' : 'Project review');
      }
    }
  }
  return out.filter((e) => e.end > +start && e.start < +end);
}

/**
 * Fictional automatic replies, like Exchange reports them: only replies that are on right now.
 * Decided per person (the same answer whichever teams are loaded together):
 * - on holiday today: a reply with the holiday's dates (every third one a day longer than the calendar entry),
 * - otherwise a few people have a reply switched on by hand (no dates) or are away without a calendar entry.
 */
export function demoAutoReplies(persons, now = Date.now()) {
  const day = 86400000;
  const fmt = (ms) => new Date(ms - 1).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const d = new Date(now);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const out = [];
  for (const p of persons) {
    const cal = demoEntries([p], new Date(now - 30 * day), new Date(now + 30 * day)).filter((e) => e.status === 'oof' && e.end - e.start >= day);
    const hol = cal.find((e) => e.start <= now && e.end > now);
    const kind = hash(`${p.email}|${AR_SALT}`) % 6;
    if (hol) {
      const end = hash(p.email) % 3 === 0 ? +workdaysFrom(new Date(hol.end), 1) : hol.end;
      out.push({ personId: p.id, email: p.email, start: hol.start, end, message: t('demo.ar.holiday', { date: fmt(end) }) });
    } else if (kind === 0) {
      out.push({ personId: p.id, email: p.email, start: null, end: null, message: t('demo.ar.manual') });
    } else if (kind === 1 && !cal.some((e) => e.start < today + 7 * day && e.end > today)) {
      const end = +workdaysFrom(new Date(today), 3) + day;
      out.push({ personId: p.id, email: p.email, start: today, end, message: t('demo.ar.trip', { date: fmt(end) }) });
    }
  }
  return out;
}
const AR_SALT = 'ar';
