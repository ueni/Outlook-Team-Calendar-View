import test from 'node:test';
import assert from 'node:assert/strict';
import { weekNumber, weekStart, calFromOutlook, isWorkDay, isoWeek, addDays } from '../../src/lib/dates.js';

const D = (y, m, d) => new Date(y, m - 1, d);

test('Outlook default (Mon, week containing Jan 1): Dec 28 2026 is week 1', () => {
  const cal = calFromOutlook({ WeekStartDay: 1, FirstWeekOfYear: 0, WorkingHours: { WorkDays: 62 } });
  assert.equal(cal.firstWeekOfYear, 'firstDay');
  assert.equal(weekNumber(D(2026, 12, 14), cal), 51);
  assert.equal(weekNumber(D(2026, 12, 21), cal), 52);
  assert.equal(weekNumber(D(2026, 12, 28), cal), 1);
  assert.equal(weekNumber(D(2027, 1, 4), cal), 2);
});

test('ISO rule matches isoWeek over several years', () => {
  const cal = { weekStartDay: 1, firstWeekOfYear: 'firstFourDayWeek', workDays: 62 };
  for (let d = D(2024, 12, 1); d < D(2028, 2, 1); d = addDays(d, 3)) assert.equal(weekNumber(d, cal), isoWeek(d), d.toDateString());
  assert.equal(weekNumber(D(2026, 12, 28), cal), 53);
});

test('Sunday start, US style', () => {
  const cal = { weekStartDay: 0, firstWeekOfYear: 'firstDay', workDays: 62 };
  assert.equal(weekStart(D(2026, 12, 16), 0).getDate(), 13);
  assert.equal(weekNumber(D(2026, 12, 27), cal), 1); // week Dec 27 – Jan 2 contains Jan 1
  assert.equal(weekNumber(D(2027, 1, 3), cal), 2);
});

test('first full week + work days', () => {
  const cal = { weekStartDay: 1, firstWeekOfYear: 'firstFullWeek', workDays: 62 };
  assert.equal(weekNumber(D(2027, 1, 4), cal), 1);
  assert.equal(weekNumber(D(2027, 1, 1), cal), 52);
  assert.ok(isWorkDay(D(2026, 12, 18), cal));
  assert.ok(!isWorkDay(D(2026, 12, 19), cal));
});
