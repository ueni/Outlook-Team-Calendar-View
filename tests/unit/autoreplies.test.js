import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMailTipsRequest, htmlToText, parseMailTipXml, parseMailTips,
} from '../../src/providers/owa.js';
import { autoReplyEntries, computeDayCells } from '../../src/lib/engine.js';
import { defaultProfile, demoConfig } from '../../src/lib/config.js';
import { demoAutoReplies, demoEntries } from '../../src/providers/demo.js';

// Shape as Outlook on the web returns it (Dec 2026), with fictional content.
const NS = 'xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"';
const tipXml = (email, ooo = '') => `<m:MailTips xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><t:RecipientAddress ${NS}><t:Name /><t:EmailAddress>${email}</t:EmailAddress><t:RoutingType>SMTP</t:RoutingType></t:RecipientAddress><t:PendingMailTips ${NS} />${ooo}</m:MailTips>`;
const ooo = (html, start, end) => `<t:OutOfOffice ${NS}><t:ReplyBody xml:lang="de"><t:Message>${html}</t:Message></t:ReplyBody>${start ? `<t:Duration><t:StartTime>${start}</t:StartTime><t:EndTime>${end}</t:EndTime></t:Duration>` : ''}</t:OutOfOffice>`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const HTML = '<html><head><style>p{margin:0}</style></head><body><div>Ich bin bis 9. Januar im Urlaub.<br></div><div>&nbsp;</div><div>Vertretung: Team&nbsp;Alpha &amp; Co.</div></body></html>';

test('buildMailTipsRequest asks for the out-of-office message of every recipient', () => {
  const r = buildMailTipsRequest(['a@x', 'b@x'], 'me@x');
  assert.equal(r.__type, 'GetMailTipsJsonRequest:#Exchange');
  assert.equal(r.Body.MailTipsRequested, 'OutOfOfficeMessage');
  assert.equal(r.Body.SendingAs.EmailAddress, 'me@x');
  assert.deepEqual(r.Body.Recipients.map((x) => x.EmailAddress), ['a@x', 'b@x']);
});

test('htmlToText keeps lines, drops styles and decodes entities', () => {
  assert.equal(htmlToText(HTML), 'Ich bin bis 9. Januar im Urlaub.\n\nVertretung: Team Alpha & Co.');
});

test('parseMailTipXml: scheduled reply, reply without dates, no reply', () => {
  const a = parseMailTipXml(tipXml('Anna@X', ooo(esc(HTML), '2026-12-21T08:00:00Z', '2027-01-09T23:00:00Z')));
  assert.equal(a.email, 'anna@x');
  assert.equal(a.start, Date.parse('2026-12-21T08:00:00Z'));
  assert.equal(a.end, Date.parse('2027-01-09T23:00:00Z'));
  assert.match(a.message, /^Ich bin bis 9\. Januar im Urlaub\./);
  const b = parseMailTipXml(tipXml('b@x', ooo(esc('<p>Out of office</p>'))));
  assert.deepEqual([b.start, b.end, b.message], [null, null, 'Out of office']);
  assert.equal(parseMailTipXml(tipXml('c@x')), null, 'no OutOfOffice element');
  assert.equal(parseMailTipXml(tipXml('d@x', ooo(''))), null, 'switched on without text or dates');
  assert.equal(parseMailTipXml(undefined), null);
});

test('parseMailTips maps replies to every person with that mailbox', () => {
  const json = { Body: { ResponseMessages: [
    { MessageText: tipXml('a@x', ooo(esc('Away'), '2026-12-21T00:00:00Z', '2026-12-24T00:00:00Z')), ResponseClass: 'Success' },
    { MessageText: tipXml('b@x'), ResponseClass: 'Success' },
    { ResponseClass: 'Error', MessageText: 'no access' },
  ] } };
  const persons = [{ id: '1', email: 'A@x ' }, { id: '2', email: 'b@x' }, { id: '3', email: 'a@x' }];
  const r = parseMailTips(json, persons);
  assert.deepEqual(r.map((x) => x.personId), ['1', '3']);
  assert.equal(r[0].message, 'Away');
});

test('autoReplyEntries: only dated replies, first line as subject', () => {
  const e = autoReplyEntries([
    { personId: '1', start: 10, end: 20, message: '\nOn holiday\nsecond line' },
    { personId: '2', start: null, end: null, message: 'manual' },
  ]);
  assert.equal(e.length, 1);
  assert.deepEqual([e[0].status, e[0].subject, e[0].start, e[0].end], ['autoReply', 'On holiday', 10, 20]);
});

test('a calendar holiday wins over the automatic reply on the same day; the reply fills days without entries', () => {
  const day = (d, h = 0) => new Date(2027, 0, d, h).getTime();
  const entries = [
    { personId: 'p', start: day(4), end: day(6), status: 'oof', subject: 'Urlaub' },
    { personId: 'p', start: day(4), end: day(8), status: 'autoReply', subject: 'Away' },
  ];
  const cells = computeDayCells(entries, new Date(2027, 0, 1), new Date(2027, 0, 31), defaultProfile()).get('p');
  assert.equal(cells.get('2027-01-04').status, 'oof');
  assert.equal(cells.get('2027-01-05').status, 'oof');
  assert.equal(cells.get('2027-01-06').status, 'autoReply');
  assert.equal(cells.get('2027-01-07').status, 'autoReply');
});

test('demo automatic replies: holidays of today, one without dates, one without calendar entry', () => {
  const persons = demoConfig().persons;
  const now = new Date(2026, 11, 17, 12).getTime();
  const r = demoAutoReplies(persons, now);
  assert.ok(r.some((x) => x.start == null), 'one reply without dates');
  assert.ok(r.filter((x) => x.start != null).every((x) => x.start <= now && x.end > now), 'only replies that are on now');
  const day = 86400000;
  const cal = demoEntries(persons, new Date(now - 30 * day), new Date(now + 30 * day));
  assert.ok(r.some((x) => x.start != null && !cal.some((e) => e.personId === x.personId && e.status === 'oof' && e.start <= now && e.end > now)),
    'a dated reply without a calendar entry');
  assert.deepEqual(demoAutoReplies(persons, now), r, 'deterministic');
  const one = demoAutoReplies([persons[3], persons[7]], now);
  assert.deepEqual(one, r.filter((x) => x.personId === persons[3].id || x.personId === persons[7].id), 'per person, whoever is loaded with them');
});
