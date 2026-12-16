import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchEntry, computeDayCells, buildColumns, columnCells, toRuns, buildRows, tableRows, toCsv,
} from '../../src/lib/engine.js';
import { defaultProfile, parsePersons, normalizeConfig } from '../../src/lib/config.js';
import { dayKey } from '../../src/lib/dates.js';

const T = (y, m, d, h = 0) => new Date(y, m - 1, d, h).getTime();
const prof = (o = {}) => defaultProfile({ minHours: 0, statuses: ['oof', 'busy', 'workingElsewhere', 'tentative'], ...o });

test('matchEntry: status, duration and keywords', () => {
  const e = { status: 'oof', start: T(2026, 1, 5, 0), end: T(2026, 1, 6, 0), subject: 'Urlaub Mallorca' };
  assert.ok(matchEntry(e, prof()));
  assert.ok(!matchEntry(e, prof({ statuses: ['busy'] })));
  assert.ok(!matchEntry(e, prof({ minHours: 25 })));
  assert.ok(matchEntry(e, prof({ includeKeywords: 'urlaub, vacation' })));
  assert.ok(!matchEntry(e, prof({ includeKeywords: 'vacation' })));
  assert.ok(!matchEntry(e, prof({ excludeKeywords: 'mallorca' })));
  const noSubj = { ...e, subject: null };
  assert.ok(matchEntry(noSubj, prof({ includeKeywords: 'vacation' })));
  assert.ok(!matchEntry(noSubj, prof({ includeKeywords: 'vacation', unknownSubject: 'drop' })));
});

test('computeDayCells: multi-day, half-day, priority', () => {
  const p = prof();
  const entries = [
    { personId: 'a', status: 'oof', start: T(2026, 1, 5), end: T(2026, 1, 8), subject: 'x' },          // Mon-Wed
    { personId: 'a', status: 'busy', start: T(2026, 1, 6, 9), end: T(2026, 1, 6, 10), subject: 'm' }, // inside oof
    { personId: 'b', status: 'oof', start: T(2026, 1, 5, 8), end: T(2026, 1, 5, 12), subject: 'half' },
  ];
  const cells = computeDayCells(entries, new Date(T(2026, 1, 5)), new Date(T(2026, 1, 12)), p);
  const a = cells.get('a');
  assert.equal(a.size, 3);
  assert.equal(a.get('2026-01-06').status, 'oof');
  assert.equal(a.get('2026-01-06').fraction, 1);
  const b = cells.get('b').get('2026-01-05');
  assert.ok(b.fraction > 0.4 && b.fraction < 0.5);
});

test('buildColumns: weekdays only, weeks', () => {
  const cols = buildColumns(new Date(T(2026, 1, 7)), 2, 'day', false);
  assert.equal(cols.length, 10);
  assert.equal(cols[0].key, '2026-01-05'); // Monday of that week
  assert.equal(buildColumns(new Date(T(2026, 1, 7)), 2, 'day', true).length, 14);
  const w = buildColumns(new Date(T(2026, 1, 7)), 3, 'week', false);
  assert.equal(w.length, 3);
  assert.equal(w[0].days.length, 5);
  assert.equal(w[0].label, 'W2');
});

test('toRuns merges consecutive full days of same status', () => {
  const full = (s) => ({ status: s, fraction: 1, entries: [] });
  const runs = toRuns([full('oof'), full('oof'), null, full('oof'), { status: 'oof', fraction: 0.4, entries: [] }, full('busy')]);
  assert.deepEqual(runs.map((r) => [r.status, r.start, r.end, r.full]), [
    ['oof', 0, 2, true], ['oof', 3, 4, true], ['oof', 4, 5, false], ['busy', 5, 6, true]]);
});

test('buildRows: groups, aggregate, min staffing, hideEmpty, search', () => {
  const config = normalizeConfig({
    persons: [{ id: 'a', name: 'Anna', email: 'a@x' }, { id: 'b', name: 'Ben', email: 'b@x' }, { id: 'c', name: 'Cem', email: 'c@x' }],
    groups: [{ id: 'g1', name: 'Dev', memberIds: ['a', 'b', 'c'], minAvailable: 2 }],
    profiles: [prof()],
  });
  const p = config.profiles[0];
  const entries = [
    { personId: 'a', status: 'oof', start: T(2026, 1, 5), end: T(2026, 1, 7), subject: 'x' },
    { personId: 'b', status: 'oof', start: T(2026, 1, 6), end: T(2026, 1, 7), subject: 'x' },
  ];
  const start = new Date(T(2026, 1, 5));
  const cols = buildColumns(start, 1, 'day', false);
  const cells = computeDayCells(entries, start, new Date(T(2026, 1, 12)), p);
  const rows = buildRows(config, p, cells, cols);
  assert.equal(rows[0].type, 'group');
  assert.deepEqual(rows[0].agg.slice(0, 3).map((x) => [x.absent, x.below]), [[1, false], [2, true], [0, false]]);
  assert.equal(rows.length, 4);
  assert.equal(buildRows(config, { ...p, hideEmpty: true }, cells, cols).length, 3);
  assert.equal(buildRows(config, p, cells, cols, 'cem').length, 2);
  const wcols = buildColumns(start, 1, 'week', false);
  const wc = columnCells(cells.get('a'), wcols)[0];
  assert.equal(wc.days, 2);
  assert.ok(Math.abs(wc.fraction - 0.4) < 1e-9);
  const t = tableRows(config, p, entries, start, new Date(T(2026, 1, 12)));
  assert.equal(t.length, 2);
  assert.match(toCsv(t), /"Anna","a@x","Out of office"/);
});

test('parsePersons handles Outlook paste formats', () => {
  const r = parsePersons('Anna Becker <anna@x.de>; \nben@x.de\n"Schulz, Ben" <ben.s@x.de>\nnot an email');
  assert.deepEqual(r.map((x) => x.email), ['anna@x.de', 'ben@x.de', 'ben.s@x.de']);
  assert.equal(r[0].name, 'Anna Becker');
  assert.equal(r[1].name, 'ben');
});

test('dayKey is local', () => {
  assert.equal(dayKey(new Date(2026, 11, 31, 23, 30)), '2026-12-31');
});

import { quickFilter } from '../../src/lib/engine.js';

test('buildColumns aligns to Sunday start and marks month/week starts', () => {
  const cal = { weekStartDay: 0, firstWeekOfYear: 'firstDay', workDays: 62 };
  const cols = buildColumns(new Date(T(2026, 12, 16)), 3, 'day', true, cal);
  assert.equal(cols[0].key, '2026-12-13');
  assert.ok(cols.find((c) => c.key === '2027-01-01').monthStart);
  assert.ok(cols.find((c) => c.key === '2026-12-20').weekStart);
  assert.equal(cols.find((c) => c.key === '2026-12-27').week, 1);
  const w = buildColumns(new Date(T(2026, 12, 16)), 3, 'week', false, { weekStartDay: 1, firstWeekOfYear: 'firstDay', workDays: 62 });
  assert.deepEqual(w.map((c) => c.label), ['W51', 'W52', 'W1']);
});

test('quickFilter matches names, groups and subjects', () => {
  const config = normalizeConfig({
    persons: [{ id: 'a', name: 'Anna', email: 'a@x' }, { id: 'b', name: 'Ben', email: 'b@x' }],
    groups: [{ id: 'g', name: 'Dev', memberIds: ['a', 'b'] }], profiles: [prof()],
  });
  const entries = [
    { personId: 'a', subject: 'Urlaub' }, { personId: 'a', subject: 'Meeting' }, { personId: 'b', subject: 'Kur' },
  ];
  assert.equal(quickFilter(config, entries, '').personIds, null);
  let r = quickFilter(config, entries, 'anna');
  assert.deepEqual([...r.personIds], ['a']); assert.equal(r.entries.length, 2);
  r = quickFilter(config, entries, 'urlaub');
  assert.deepEqual([...r.personIds], ['a']); assert.equal(r.entries.length, 1);
  r = quickFilter(config, entries, 'dev');
  assert.equal(r.personIds.size, 2);
});
