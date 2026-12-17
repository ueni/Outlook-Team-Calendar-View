import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarKey, normalizeConfig, normalizePeople } from '../../src/lib/config.js';

test('calendarKey ignores case and spaces', () => {
  assert.equal(calendarKey(' Anna@Example.COM '), 'anna@example.com');
});

test('people with the same mailbox are merged, team references are remapped and unique', () => {
  const { persons, groups } = normalizePeople(
    [{ id: 'p1', name: 'Anna', email: 'Anna@Example.com' }, { id: 'dup', name: 'anna@example.com', email: 'ANNA@example.com ' },
      { id: 'p2', name: 'Ben', email: 'ben@example.com' }, { id: 'bad' }],
    [{ id: 'g1', name: 'Dev', memberIds: ['p1', 'dup', 'p2', 'gone'] }, { id: 'g2', name: 'QA', memberIds: ['dup'] }],
  );
  assert.deepEqual(persons.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(groups[0].memberIds, ['p1', 'p2']);
  assert.deepEqual(groups[1].memberIds, ['p1']);
});

test('normalizeConfig keeps a person who is in several teams once', () => {
  const cfg = normalizeConfig({
    persons: [{ id: 'p1', name: 'Anna', email: 'anna@example.com' }],
    groups: [{ id: 'g1', name: 'Dev', memberIds: ['p1'] }, { id: 'g2', name: 'QA', memberIds: ['p1'] }],
  });
  assert.equal(cfg.persons.length, 1);
  assert.deepEqual(cfg.groups.map((g) => g.memberIds), [['p1'], ['p1']]);
});
