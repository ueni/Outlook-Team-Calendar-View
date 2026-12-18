// Pure computation: filtering, per-day aggregation, columns, rows, runs.
// No DOM / chrome APIs here so it can be unit tested in Node.

import {
  DAY_MS, DEFAULT_CAL, addDays, dayKey, eachDay, isWorkDay, overlapMs, weekNumber, weekStart,
} from './dates.js';

export const STATUSES = ['oof', 'busy', 'workingElsewhere', 'tentative', 'autoReply'];

// When one day has several matching entries, the "strongest" status wins.
// A calendar entry beats an automatic reply on the same day; the reply shows where the calendar has nothing.
const PRIORITY = { oof: 4, busy: 3, workingElsewhere: 2, tentative: 1, autoReply: 0 };

export const STATUS_LABELS = {
  oof: 'Out of office',
  busy: 'Busy',
  workingElsewhere: 'Working elsewhere',
  tentative: 'Tentative',
  autoReply: 'Automatic reply',
};

/** Scheduled automatic replies as chart entries (status autoReply, the first line as subject). */
export function autoReplyEntries(replies) {
  return replies.filter((r) => r.start != null && r.end > r.start).map((r) => ({
    personId: r.personId, start: r.start, end: r.end, status: 'autoReply',
    subject: (r.message.split('\n').find(Boolean) || '').slice(0, 120) || null,
    location: null, isPrivate: false,
  }));
}

function splitKeywords(s) {
  return String(s || '')
    .split(/[,;\n]/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/** Does a single entry pass the profile filter? */
export function matchEntry(entry, profile) {
  if (!profile.statuses.includes(entry.status)) return false;
  const hours = (entry.end - entry.start) / 3600000;
  if (hours < (profile.minHours || 0)) return false;

  const subject = (entry.subject || '').toLowerCase();
  const include = splitKeywords(profile.includeKeywords);
  const exclude = splitKeywords(profile.excludeKeywords);
  if (!entry.subject) {
    // Subject unknown (no permission / private): keyword rules can't be checked.
    if (include.length && profile.unknownSubject === 'drop') return false;
    return true;
  }
  if (include.length && !include.some((k) => subject.includes(k))) return false;
  if (exclude.some((k) => subject.includes(k))) return false;
  return true;
}

/**
 * Aggregate entries into per-person, per-day cells.
 * fraction = share of the working window (workdayStart..workdayEnd) covered.
 * Returns Map<personId, Map<dayKey, {status, fraction, entries}>>
 */
export function computeDayCells(entries, rangeStart, rangeEnd, profile) {
  const ws = profile.workdayStart ?? 8;
  const we = profile.workdayEnd ?? 17;
  const out = new Map();
  for (const e of entries) {
    if (!matchEntry(e, profile)) continue;
    if (e.end <= +rangeStart || e.start >= +rangeEnd) continue;
    let per = out.get(e.personId);
    if (!per) out.set(e.personId, (per = new Map()));
    const from = new Date(Math.max(e.start, +rangeStart));
    const to = new Date(Math.min(e.end, +rangeEnd));
    for (const day of eachDay(from, to)) {
      const winStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), ws);
      const winEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), we);
      let cover = overlapMs(e.start, e.end, +winStart, +winEnd) / (winEnd - winStart);
      if (cover <= 0) {
        // Outside working hours: only count if it touches the day at all (e.g. weekend trips).
        const dayCover = overlapMs(e.start, e.end, +day, +addDays(day, 1));
        if (dayCover <= 0) continue;
        cover = dayCover / DAY_MS;
      }
      const key = dayKey(day);
      const cell = per.get(key);
      if (!cell) {
        per.set(key, { status: e.status, fraction: Math.min(1, cover), entries: [e] });
      } else {
        cell.entries.push(e);
        cell.fraction = Math.min(1, cell.fraction + cover);
        if (PRIORITY[e.status] > PRIORITY[cell.status]) cell.status = e.status;
      }
    }
  }
  return out;
}

/**
 * Build visible columns, aligned to the calendar's first day of week.
 * granularity 'day': one column per day (non-work days dropped unless showWeekends).
 * granularity 'week': one column per week.
 * Every column carries weekIndex (for alternating week shading) and monthStart (month boundary line).
 */
export function buildColumns(rangeStart, weeks, granularity, showWeekends, cal = DEFAULT_CAL) {
  const start = weekStart(rangeStart, cal.weekStartDay);
  const cols = [];
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(start, w * 7);
    const wn = weekNumber(ws, cal);
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i);
      if (!showWeekends && !isWorkDay(d, cal)) continue;
      days.push(d);
    }
    if (granularity === 'week') {
      // label month by the majority of the week's days
      const mid = addDays(ws, 3);
      cols.push({
        key: `W${dayKey(ws)}`, start: ws, end: addDays(ws, 7), days: days.map(dayKey),
        label: `W${wn}`, isWeekend: false, week: wn, weekIndex: w, month: mid.getMonth(), year: mid.getFullYear(),
      });
    } else {
      for (const d of days) {
        cols.push({
          key: dayKey(d), start: d, end: addDays(d, 1), days: [dayKey(d)],
          label: String(d.getDate()), isWeekend: !isWorkDay(d, cal), week: wn, weekIndex: w,
          month: d.getMonth(), year: d.getFullYear(), weekday: d.getDay(),
        });
      }
    }
  }
  cols.forEach((c, i) => {
    const prev = cols[i - 1];
    c.monthStart = !!prev && (prev.month !== c.month || prev.year !== c.year);
    c.weekStart = !!prev && prev.weekIndex !== c.weekIndex;
  });
  return cols;
}

/**
 * Real-time quick filter. A person stays visible when the query matches their name, email
 * or one of their groups (then all entries are shown), or when it matches entry subjects
 * (then only those entries are shown).
 * Returns { entries, personIds } – personIds null = no filter.
 */
export function quickFilter(config, entries, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { entries, personIds: null };
  const groupsOf = new Map();
  for (const g of config.groups) for (const id of g.memberIds) groupsOf.set(id, `${groupsOf.get(id) || ''} ${g.name}`);
  const nameHit = new Set(config.persons
    .filter((p) => `${p.name} ${p.email} ${groupsOf.get(p.id) || ''}`.toLowerCase().includes(q)).map((p) => p.id));
  const kept = entries.filter((e) => nameHit.has(e.personId) || (e.subject || '').toLowerCase().includes(q));
  const personIds = new Set([...nameHit, ...kept.map((e) => e.personId)]);
  return { entries: kept, personIds };
}

/** Collapse a person's day cells into one value per column. */
export function columnCells(dayCells, columns) {
  return columns.map((col) => {
    let best = null;
    let frac = 0;
    let daysHit = 0;
    const entries = new Set();
    for (const k of col.days) {
      const c = dayCells?.get(k);
      if (!c) continue;
      daysHit++;
      frac += c.fraction;
      c.entries.forEach((e) => entries.add(e));
      if (!best || PRIORITY[c.status] > PRIORITY[best]) best = c.status;
    }
    if (!best) return null;
    return {
      status: best,
      fraction: col.days.length ? frac / col.days.length : 0,
      days: daysHit,
      entries: [...entries].sort((a, b) => a.start - b.start),
    };
  });
}

/** Merge consecutive columns with the same status (full coverage) into runs. */
export function toRuns(cells) {
  const runs = [];
  let cur = null;
  cells.forEach((c, i) => {
    const full = c && c.fraction >= 0.75;
    if (c && cur && cur.status === c.status && cur.full && full && cur.end === i) {
      cur.end = i + 1;
      return;
    }
    if (c) {
      cur = { status: c.status, start: i, end: i + 1, full, fraction: c.fraction };
      runs.push(cur);
    } else {
      cur = null;
    }
  });
  return runs;
}

/**
 * Build the row model shown in the chart.
 * Returns [{type:'group', group, members, agg:[{absent,total,below}]}, {type:'person', person, groupId, cells, runs}]
 */
export function buildRows(config, profile, cellsByPerson, columns, opts = {}) {
  if (typeof opts === 'string') opts = { search: opts };
  const { search = '', personIds = null, aggCells = cellsByPerson } = opts;
  const persons = new Map(config.persons.map((p) => [p.id, p]));
  const q = search.trim().toLowerCase();
  const groups = profile.groupIds?.length
    ? config.groups.filter((g) => profile.groupIds.includes(g.id))
    : config.groups;

  const rows = [];
  for (const g of groups) {
    const members = g.memberIds.map((id) => persons.get(id)).filter(Boolean);
    const personRows = [];
    for (const p of members) {
      const cells = columnCells(cellsByPerson.get(p.id), columns);
      const any = cells.some(Boolean);
      if (profile.hideEmpty && !any) continue;
      if (q && !`${p.name} ${p.email}`.toLowerCase().includes(q)) continue;
      if (personIds && !personIds.has(p.id)) continue;
      personRows.push({ type: 'person', person: p, groupId: g.id, cells, runs: toRuns(cells) });
    }
    if (!personRows.length && (q || personIds || profile.hideEmpty)) continue;

    // Aggregate over ALL members (not just visible ones) so coverage numbers stay honest.
    const allCells = members.map((p) => columnCells(aggCells.get(p.id), columns));
    const total = members.length;
    const agg = columns.map((col, i) => {
      // absent = members whose day is (nearly) fully covered; in week mode: average absent per day
      let absent = 0;
      for (const cells of allCells) {
        const c = cells[i];
        if (!c) continue;
        absent += col.days.length > 1 ? c.fraction : (c.fraction >= 0.5 ? 1 : 0);
      }
      absent = Math.round(absent * 10) / 10;
      const minAvail = Number(g.minAvailable) || 0;
      return { absent, total, below: minAvail > 0 && total - absent < minAvail };
    });
    rows.push({ type: 'group', group: g, members: total, agg });
    rows.push(...personRows);
  }
  return rows;
}

/** Flat list of matching entries for table view / CSV export. */
export function tableRows(config, profile, entries, rangeStart, rangeEnd) {
  const persons = new Map(config.persons.map((p) => [p.id, p]));
  const allowed = new Set(
    (profile.groupIds?.length ? config.groups.filter((g) => profile.groupIds.includes(g.id)) : config.groups)
      .flatMap((g) => g.memberIds),
  );
  return entries
    .filter((e) => allowed.has(e.personId) && matchEntry(e, profile) && e.end > +rangeStart && e.start < +rangeEnd)
    .map((e) => ({ ...e, person: persons.get(e.personId) }))
    .filter((r) => r.person)
    .sort((a, b) => a.start - b.start || a.person.name.localeCompare(b.person.name));
}

export function toCsv(rows, { header = ['Name', 'Email', 'Status', 'Start', 'End', 'Subject'], status = (s) => STATUS_LABELS[s] || s } = {}) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [header.map(esc).join(',')];
  for (const r of rows) {
    lines.push([
      r.person.name, r.person.email, status(r.status),
      new Date(r.start).toISOString(), new Date(r.end).toISOString(), r.subject || '',
    ].map(esc).join(','));
  }
  return lines.join('\r\n');
}
