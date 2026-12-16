// End-to-end test: loads the unpacked extension into the installed Chromium,
// checks the team view (demo data), the settings page, and the Outlook-session
// path against a mocked outlook.office.com (request interception).
import puppeteer from 'puppeteer-core';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const OUT = path.join(ROOT, 'test-output');
const PROFILE = path.join(ROOT, '.test-profile');
const CHROME = process.env.CHROME_PATH || '/snap/bin/chromium';
const HEADLESS = process.env.HEADFUL ? false : true;
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: HEADLESS,
  userDataDir: PROFILE,
  pipe: true,
  enableExtensions: [ROOT],
  args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US', '--window-size=1500,900'],
  defaultViewport: { width: 1500, height: 900 },
});

const errors = [];
const idle = (p) => p.waitForFunction(() => !document.body.dataset.busy, { timeout: 15000 });
async function act(p, fn) { await idle(p); await fn(); await idle(p); }
let failed = 0;
async function step(name, fn) {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed++; console.error(`✗ ${name}\n  ${e.stack || e}`); }
}
function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}: ${m.text()}`); });
}

try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'), { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  const base = `chrome-extension://${extId}`;
  console.log(`extension id ${extId}`);

  const page = await browser.newPage();
  watch(page, 'teamview');

  await step('team view renders demo chart (days)', async () => {
    await page.goto(`${base}/src/teamview/teamview.html`);
    await page.waitForSelector('.tv-bar', { timeout: 10000 });
    const n = await page.$$eval('.tv-row.person', (r) => r.length);
    const g = await page.$$eval('.tv-row.group', (r) => r.length);
    assert.equal(g, 3); assert.equal(n, 12);
    await page.screenshot({ path: `${OUT}/teamview-days.png` });
  });

  await step('tooltip on hover', async () => {
    const box = await page.$eval('.tv-bar', (b) => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(box.x, box.y);
    await page.waitForSelector('#tooltip:not([hidden])');
    const t = await page.$eval('#tooltip', (x) => x.textContent);
    assert.match(t, /Out of office/);
    await page.screenshot({ path: `${OUT}/teamview-tooltip.png` });
    await page.mouse.move(5, 5);
  });

  await step('status filter + week granularity + collapse', async () => {
    await act(page, () => page.click('[data-status="workingElsewhere"]'));
    await page.waitForFunction(() => document.querySelector('.tv-bar.workingElsewhere'));
    await act(page, () => page.click('[data-gran="week"]'));
    await act(page, () => page.select('#range', '26'));
    await page.waitForFunction(() => document.querySelectorAll('.tv-head .tv-day').length === 26);
    await act(page, () => page.click('.tv-row.group .tv-name'));
    await page.waitForSelector('.tv-row.group.collapsed');
    await page.screenshot({ path: `${OUT}/teamview-weeks.png` });
    await act(page, () => page.click('.tv-row.group .tv-name'));
    await act(page, () => page.click('[data-gran="day"]'));
    await act(page, () => page.click('[data-density="s"]'));
    await page.screenshot({ path: `${OUT}/teamview-days-compact-26w.png` });
  });

  await step('profile switch + search + table view', async () => {
    const profiles = await page.$$eval('#profile option', (o) => o.map((x) => x.value));
    await act(page, () => page.select('#profile', profiles[2])); // dev team by week
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group').length === 1);
    await act(page, () => page.type('#search', 'anna'));
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.person').length === 1);
    await page.click('[data-view="table"]');
    await page.waitForSelector('.tv-table, .tv-table-wrap .tv-empty');
    await page.screenshot({ path: `${OUT}/teamview-table.png` });
    await page.click('[data-view="chart"]');
  });

  await step('settings page: add people, group, profile', async () => {
    const opt = await browser.newPage();
    watch(opt, 'options');
    await opt.goto(`${base}/src/options/options.html#people`);
    await opt.waitForSelector('#peopleTable tbody tr');
    await opt.type('#bulk', 'Zoe Test <zoe.test@example.com>\nYann Test <yann@example.com>');
    await opt.select('#bulkGroup', await opt.$eval('#bulkGroup option:nth-child(2)', (o) => o.value));
    await opt.click('#bulkAdd');
    await opt.waitForFunction(() => document.querySelector('#bulkMsg').textContent.startsWith('2 added'));
    await opt.screenshot({ path: `${OUT}/settings-people.png`, fullPage: true });
    await opt.click('[data-tab="groups"]');
    await opt.screenshot({ path: `${OUT}/settings-groups.png` });
    await opt.click('[data-tab="profiles"]');
    await opt.screenshot({ path: `${OUT}/settings-profiles.png` });
    await new Promise((r) => setTimeout(r, 500));
    const cfg = await opt.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    assert.equal(cfg.persons.length, 14);
    assert.equal(cfg.groups[0].memberIds.length, 8);
    await opt.close();
  });

  await step('Outlook session path (mocked outlook.office.com)', async () => {
    const owa = await browser.newPage();
    watch(owa, 'outlook-mock');
    await owa.setRequestInterception(true);
    let availabilityCalls = 0;
    let sawAuth = false;
    owa.on('request', (req) => {
      const u = req.url();
      if (u.includes('/owa/service.svc')) {
        const h = req.headers();
        if (h.action === 'GetUserAvailabilityInternal') {
          availabilityCalls++;
          sawAuth = h.authorization === 'Bearer MOCKTOKEN';
          const body = JSON.parse(req.postData());
          const now = new Date();
          const mk = (dayOffset, len) => {
            const s = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset));
            return { Start: s.toISOString().slice(0, 19), End: new Date(+s + len * 86400000).toISOString().slice(0, 19), FreeBusyType: 'OOF', Subject: 'Urlaub' };
          };
          const Responses = body.request.Body.MailboxDataArray.map((m, i) => ({ ResponseClass: 'Success', CalendarView: { Items: [mk(i % 5, 1 + (i % 4))] } }));
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ Body: { Responses } }) });
        }
        if (h.action === 'GetCalendarFolders') {
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ CalendarGroups: [
            { GroupName: 'Kalender von Personen', Calendars: [
              { OwnerName: 'WEBER Johann', OwnerEmailAddress: 'johann.weber@example.com', CalendarName: 'WEBER Johann' },
              { OwnerName: 'KRAUSE Finn', OwnerEmailAddress: 'finn.krause@example.com', CalendarName: 'KRAUSE Finn' }] }] }) });
        }
        if (h.action === 'FindPeople') {
          const q = JSON.parse(req.postData()).Body.QueryString;
          const ResultSet = /holidays/i.test(q) ? [] : [{ DisplayName: q, EmailAddress: { EmailAddress: `${q.toLowerCase().replace(/\s+/g, '.')}@example.com`, Name: q } }];
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ Body: { ResultSet } }) });
        }
        return req.respond({ status: 200, contentType: 'application/json', body: '{}' });
      }
      if (u.startsWith('https://outlook.office.com/')) {
        const opt = (n) => `<div role="option" title="Kalender „${n}“ auswählen"><span><i></i><div>${n}</div></span></div>`;
        const grp = (name, names) => `<li aria-label="${name}"><button>${name}</button><div role="listbox">${names.map(opt).join('')}</div></li>`;
        return req.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><h1>Mock Outlook calendar</h1>
          <ul>${grp('Meine Kalender', ['Kalender', 'Germany holidays'])}${grp('Team: WEBER Johann', ['WEBER Johann', 'OZTURK Selin', 'BRANDT Tobias', 'STRAUß Lena'])}${grp('Kalender von Personen', ['WEBER Johann', 'KRAUSE Finn'])}</ul>
          <script>fetch('/owa/service.svc?action=GetFolder', { method: 'POST', headers: { authorization: 'Bearer MOCKTOKEN', action: 'GetFolder' } });</script></body></html>` });
      }
      return req.continue();
    });
    await owa.goto('https://outlook.office.com/calendar/view/month');
    await owa.waitForSelector('#tv-launch', { timeout: 10000 });

    // Switch config to Outlook source.
    await page.evaluate(async () => {
      const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
      c.source = { type: 'owa' };
      c.activeProfileId = c.profiles[0].id;
      await chrome.storage.local.set({ teamviewConfig: c });
    });
    // Status check from settings
    const st = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'owaStatus' }));
    assert.equal(st.result.tab, true); assert.equal(st.result.hasAuth, true);

    // Overlay inside Outlook (iframe) loads the view and fetches via the page session.
    await owa.click('#tv-launch');
    const frameHandle = await owa.waitForSelector('.tv-overlay iframe');
    const frame = await frameHandle.contentFrame();
    await frame.waitForSelector('#search');
    await frame.evaluate(() => { document.querySelector('#search').value = ''; document.querySelector('#search').dispatchEvent(new Event('input')); });
    await frame.waitForSelector('.tv-bar.oof', { timeout: 15000 });
    assert.ok(availabilityCalls > 0, 'availability endpoint called');
    assert.ok(sawAuth, 'captured Outlook auth header was reused');
    await owa.screenshot({ path: `${OUT}/outlook-overlay.png` });

    // Import from Outlook calendar groups (settings page, Outlook tab still open)
    const opt = await browser.newPage();
    watch(opt, 'options-import');
    await opt.goto(`${base}/src/options/options.html#import`);
    await opt.click('#impLoad');
    await opt.waitForSelector('#impGroups input[data-g]');
    await opt.click('#impGroups input[data-g="Team: WEBER Johann"]');
    await opt.click('#impGroups input[data-g="Kalender von Personen"]');
    await opt.waitForFunction(() => document.querySelectorAll('#impList tbody input[data-k]').length === 5); // 4 + KRAUSE, WEBER deduped
    await opt.click('#impList input[data-k="ozturk selin"]'); // deselect one
    await opt.evaluate(() => { document.querySelector('#impNewName').value = 'Team Weber'; });
    await opt.screenshot({ path: `${OUT}/settings-import.png`, fullPage: true });
    await opt.click('#impGo');
    await opt.waitForFunction(() => /assigned/.test(document.querySelector('#impResult').textContent), { timeout: 15000 });
    const resultText = await opt.$eval('#impResult', (x) => x.textContent);
    assert.match(resultText, /4 assigned to "Team Weber"/);
    await new Promise((r) => setTimeout(r, 500));
    const cfg2 = await opt.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    const team = cfg2.groups.find((g) => g.name === 'Team Weber');
    const members = team.memberIds.map((id) => cfg2.persons.find((p) => p.id === id));
    assert.deepEqual(members.map((m) => m.email).sort(), ['brandt.tobias@example.com', 'finn.krause@example.com', 'johann.weber@example.com', 'strauß.lena@example.com']);
    await opt.screenshot({ path: `${OUT}/settings-import-done.png`, fullPage: true });
    await opt.close();
    await owa.close();
  });

  const relevant = errors.filter((e) => !/favicon|net::ERR_FAILED/.test(e));
  await step('no console/page errors', async () => assert.deepEqual(relevant, []));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} step(s) failed` : '\nall e2e steps passed');
process.exit(failed ? 1 : 0);
