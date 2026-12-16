import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAvailabilityRequest, parseAvailabilityResponse, planJobs, dedupe } from '../../src/providers/owa.js';

const persons = [{ id: 'a', name: 'Anna', email: 'a@x' }, { id: 'b', name: 'Ben', email: 'b@x' }];

test('request shape', () => {
  const r = buildAvailabilityRequest(['a@x'], Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 6));
  assert.equal(r.Body.MailboxDataArray[0].Email.Address, 'a@x');
  assert.equal(r.Body.FreeBusyViewOptions.TimeWindow.StartTime, '2026-01-05T00:00:00');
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
