import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMilestones, dayToX, xToDay, stepDay, milestonesIn } from '../../src/lib/milestones.js';
import { buildColumns } from '../../src/lib/engine.js';
import { normalizeConfig } from '../../src/lib/config.js';

const start = new Date(2027, 0, 4); // Monday
const days = buildColumns(start, 2, 'day', false);   // 10 work days, 20 px each
const weeks = buildColumns(start, 4, 'week', true);  // 4 weeks à 7 days, 70 px each

test('normalizeMilestones keeps valid ones, sorted, with ids and trimmed titles', () => {
  let n = 0;
  const out = normalizeMilestones([
    { date: '2027-01-20', title: '  Release 2  ' }, { id: 'a', date: '2027-01-05', title: 'Beta' },
    { date: 'tomorrow' }, null, { date: '2027-02-01', title: 'x'.repeat(200) },
  ], () => `m${++n}`);
  assert.deepEqual(out.map((m) => [m.id, m.date, m.title.length]), [['a', '2027-01-05', 4], ['m1', '2027-01-20', 9], ['m2', '2027-02-01', 80]]);
  assert.deepEqual(normalizeMilestones('nope', () => 'x'), []);
  assert.deepEqual(out.map((m) => m.color), ['berry', 'berry', 'berry'], 'default colour');
  assert.deepEqual(normalizeMilestones([{ date: '2027-01-01', color: 'teal' }, { date: '2027-01-02', color: 'pink' }], () => 'x').map((m) => m.color), ['teal', 'berry']);
});

test('config keeps milestones per team', () => {
  const cfg = normalizeConfig({ persons: [], groups: [{ id: 'g', name: 'Dev', memberIds: [], milestones: [{ id: 'm', date: '2027-01-08', title: 'Delivery' }, { date: 'bad' }] }] });
  assert.deepEqual(cfg.groups[0].milestones, [{ id: 'm', date: '2027-01-08', title: 'Delivery', color: 'berry' }]);
});

test('day columns: day ↔ x', () => {
  assert.equal(dayToX(days, 20, '2027-01-04'), 10);
  assert.equal(dayToX(days, 20, '2027-01-11'), 110);            // 6th work day
  assert.equal(dayToX(days, 20, '2027-01-09'), 100, 'hidden Saturday → start of Monday');
  assert.equal(dayToX(days, 20, '2027-01-03'), null);
  assert.equal(dayToX(days, 20, '2027-01-16'), null);
  assert.equal(xToDay(days, 20, 105), '2027-01-11');
  assert.equal(xToDay(days, 20, -50), '2027-01-04', 'clamped');
  assert.equal(xToDay(days, 20, 9999), '2027-01-15', 'clamped');
});

test('week columns: the position inside the week picks the day', () => {
  assert.equal(xToDay(weeks, 70, 0), '2027-01-04');
  assert.equal(xToDay(weeks, 70, 45), '2027-01-08');   // Friday of week 1
  assert.equal(xToDay(weeks, 70, 70 + 69), '2027-01-17');
  assert.equal(dayToX(weeks, 70, '2027-01-08'), 45);
  assert.equal(xToDay(weeks, 70, dayToX(weeks, 70, '2027-01-21')), '2027-01-21', 'round trip');
});

test('stepDay moves over shown days and stays in range', () => {
  assert.equal(stepDay(days, '2027-01-08', 1), '2027-01-11', 'Friday → Monday when weekends are hidden');
  assert.equal(stepDay(days, '2027-01-11', -1), '2027-01-08');
  assert.equal(stepDay(days, '2027-01-15', 5), '2027-01-15');
  assert.equal(stepDay(weeks, '2027-01-08', 7), '2027-01-15');
});

test('milestonesIn finds the milestones of a column', () => {
  const g = { milestones: [{ date: '2027-01-08' }, { date: '2027-01-12' }] };
  assert.equal(milestonesIn(g, weeks[0]).length, 1);
  assert.equal(milestonesIn(g, weeks[1]).length, 1);
  assert.equal(milestonesIn({}, weeks[0]).length, 0);
});
