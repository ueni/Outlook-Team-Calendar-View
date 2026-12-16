import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAvailabilityRequest, parseAvailabilityResponse, planJobs, dedupe } from '../../src/providers/owa.js';

const persons = [{ id: 'a', name: 'Anna', email: 'a@x' }, { id: 'b', name: 'Ben', email: 'b@x' }];

test('request shape', () => {
  const r = buildAvailabilityRequest(['a@x'], Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 6));
  assert.equal(r.request.Body.MailboxDataArray[0].Email.Address, 'a@x');
  assert.equal(r.request.Body.FreeBusyViewOptions.TimeWindow.StartTime, '2026-01-05T00:00:00');
});

test('parses OWA JSON style (Responses/CalendarView/Items)', () => {
  const json = { Body: { Responses: [
    { ResponseClass: 'Success', CalendarView: { Items: [
      { Start: '2026-01-05T00:00:00', End: '2026-01-07T00:00:00', FreeBusyType: 'OOF', Subject: 'Urlaub' },
      { Start: '2026-01-08T09:00:00', End: '2026-01-08T10:00:00', FreeBusyType: 'Free' },
    ] } },
    { ResponseClass: 'Error', MessageText: 'No access' },
  ] } };
  const r = parseAvailabilityResponse(json, persons);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].status, 'oof');
  assert.equal(r.entries[0].start, Date.UTC(2026, 0, 5));
  assert.deepEqual(r.errors, ['Ben: No access']);
});

test('parses EWS style (FreeBusyResponseArray/CalendarEventArray)', () => {
  const json = { Body: { FreeBusyResponseArray: [
    { ResponseMessage: { ResponseClass: 'Success' }, FreeBusyView: { CalendarEventArray: [
      { StartTime: '2026-01-05T08:00:00Z', EndTime: '2026-01-05T12:00:00Z', BusyType: 'WorkingElsewhere', CalendarEventDetails: { Subject: 'Kunde', IsPrivate: false } },
      { StartTime: '2026-01-06T08:00:00Z', EndTime: '2026-01-06T12:00:00Z', BusyType: 'Busy', CalendarEventDetails: { Subject: 'Secret', IsPrivate: true } },
    ] } },
  ] } };
  const r = parseAvailabilityResponse(json, persons);
  assert.deepEqual(r.entries.map((e) => [e.status, e.subject]), [['workingElsewhere', 'Kunde'], ['busy', null]]);
});

test('planJobs chunks by time and people', () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ id: String(i), email: `${i}@x` }));
  const jobs = planJobs(many, 0, 100 * 86400000);
  assert.equal(jobs.length, 3 * 3);
  assert.equal(dedupe([{ personId: 1, start: 1, end: 2, status: 'oof' }, { personId: 1, start: 1, end: 2, status: 'oof' }]).length, 1);
});

import { parseCalendarFolders, mergeCalendarGroups, pickPerson, buildFindPeopleRequest } from '../../src/providers/owa.js';

test('parseCalendarFolders reads owner emails from local and linked entries', () => {
  const g = parseCalendarFolders({ CalendarGroups: [{ GroupName: 'Kalender von Personen', Calendars: [
    { __type: 'LinkedCalendarEntry:#Exchange', OwnerName: 'WEBER Johann', OwnerEmailAddress: 'j.weber@x', CalendarName: 'WEBER Johann' },
    { __type: 'LocalCacheForRemoteCalendarEntry:#Exchange', SharedOwnerName: 'LANG Matthias', SharedOwnerEmailAddress: 'm.lang@x', CalendarName: 'LANG Matthias' },
    { __type: 'LocalCalendarEntry:#Exchange', CalendarName: 'Germany holidays' },
  ] }] });
  assert.deepEqual(g[0].entries.map((e) => e.email), ['j.weber@x', 'm.lang@x', null]);
});

test('mergeCalendarGroups: DOM team group gets emails from API, dedupes', () => {
  const dom = [
    { name: 'Team: WEBER Johann', entries: [{ name: 'WEBER Johann' }, { name: 'BRANDT Tobias' }, { name: 'BRANDT Tobias' }] },
    { name: 'Kalender von Personen', entries: [{ name: 'WEBER Johann' }] },
  ];
  const api = [{ name: 'Kalender von Personen', entries: [{ name: 'WEBER Johann', email: 'j.weber@x' }, { name: 'LANG M', email: 'l@x' }] }];
  const m = mergeCalendarGroups(dom, api);
  assert.equal(m.length, 2);
  const team = m.find((g) => g.name.startsWith('Team'));
  assert.deepEqual(team.entries, [{ name: 'WEBER Johann', email: 'j.weber@x' }, { name: 'BRANDT Tobias', email: null }]);
  const kvp = m.find((g) => g.name === 'Kalender von Personen');
  assert.equal(kvp.entries.length, 2);
  assert.deepEqual(kvp.sources, ['page', 'api']);
});

test('pickPerson prefers exact name match, flags ambiguous', () => {
  const rs = (arr) => ({ Body: { ResultSet: arr } });
  const p = (dn, email, extra = {}) => ({ DisplayName: dn, EmailAddress: { EmailAddress: email, Name: dn }, ...extra });
  assert.deepEqual(pickPerson(rs([p('WEBER Johanna', 'a@x'), p('WEBER Johann', 'b@x')]), 'WEBER Johann'), { email: 'b@x', displayName: 'WEBER Johann', uncertain: false });
  assert.equal(pickPerson(rs([p('X', 'a@x'), p('Y', 'b@x')]), 'Z').uncertain, true);
  assert.equal(pickPerson(rs([p('Only', 'o@x')]), 'Z').uncertain, false);
  assert.equal(pickPerson(rs([]), 'Z'), null);
  assert.equal(buildFindPeopleRequest('A B').Body.QueryString, 'A B');
});
