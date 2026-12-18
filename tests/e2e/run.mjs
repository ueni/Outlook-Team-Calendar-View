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

  await step('automatic replies: icon with text, hatched period, chip', async () => {
    await page.waitForSelector('.tv-ar');
    assert.ok(await page.$('.tv-bar.autoReply'), 'a dated reply without calendar entry is drawn hatched');
    assert.match(await page.$eval('.chip[data-status="autoReply"]', (c) => `${c.textContent}|${c.getAttribute('aria-pressed')}`), /Automatic reply\s*\d+\|true/);
    // hover each icon: one reply has no dates, the others show a period
    const subs = [];
    for (const el of await page.$$('.tv-ar')) {
      await el.hover();
      await page.waitForSelector('#tooltip:not([hidden]) .tip-ar-text');
      subs.push(await page.$eval('#tooltip .sub', (x) => x.textContent));
    }
    assert.ok(subs.every((x) => /Automatic reply on/.test(x)));
    assert.ok(subs.some((x) => /no end date/.test(x)) && subs.some((x) => /–/.test(x)), subs.join(' / '));
    await page.screenshot({ path: `${OUT}/teamview-autoreply.png` });
    await page.mouse.move(5, 5);
    // hidden when the view does not include automatic replies: bars go, the icons stay (they are not entries)
    await page.click('.chip[data-status="autoReply"]');
    await page.waitForFunction(() => !document.querySelector('.tv-bar.autoReply'));
    assert.ok(await page.$('.tv-ar'));
    await page.click('.chip[data-status="autoReply"]');
    await page.waitForSelector('.tv-bar.autoReply');
  });

  await step('milestones: double-click adds, edit, drag to other day and team, keyboard, Esc, delete', async () => {
    const cfg = () => page.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    const msOf = async () => (await cfg()).groups.map((g) => g.milestones.map((m) => `${m.date}|${m.title}`));
    const geo = () => page.evaluate(() => {
      const tracks = [...document.querySelectorAll('.tv-row.group .tv-track')].map((t) => { const r = t.getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2 }; });
      return { tracks, colW: document.querySelector('.h-day').getBoundingClientRect().width };
    });
    const msLeft = () => page.$eval('.tv-ms', (b) => parseFloat(b.style.left));
    await idle(page);
    let g = await geo();
    // double-click in the first team's row, 6th column
    await page.mouse.click(g.tracks[0].x + g.colW * 5.5, g.tracks[0].y, { count: 2 });
    await page.waitForSelector('.tv-ms-editor:not([hidden]) #msTitle');
    assert.equal(Math.round(await msLeft()), Math.round(g.colW * 5.5));
    await page.keyboard.type('Release 1');
    // colour picker: 6 swatches, click previews at once, arrow key moves the choice, Enter saves
    assert.equal(await page.$$eval('.tv-ms-editor .sw', (s) => s.length), 6);
    await page.click('.tv-ms-editor .sw[data-c="green"]');
    assert.equal(await page.$eval('.tv-ms', (b) => b.dataset.c), 'green', 'live preview');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.$eval('.tv-ms-editor .sw[aria-checked="true"]', (b) => b.dataset.c), 'teal');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.tv-ms .l')?.textContent === 'Release 1');
    const [first] = (await msOf())[0];
    assert.match(first, /\|Release 1$/);
    assert.equal((await cfg()).groups[0].milestones[0].color, 'teal');
    assert.equal(await page.$eval('.tv-ms .l', (l) => getComputedStyle(l).backgroundColor), 'rgb(0, 114, 122)', 'label chip in the chosen colour');
    assert.equal(await page.$$eval('.tv-ms-line', (l) => l.length) > 0, true, 'line through the team rows');

    // drag 3 columns to the right and down onto the second team
    g = await geo();
    let b = await page.$eval('.tv-ms .d', (d) => { const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(b.x, b.y);
    await page.mouse.down();
    await page.mouse.move(b.x + g.colW, b.y, { steps: 3 });
    await page.mouse.move(b.x + g.colW * 3, g.tracks[1].y, { steps: 6 });
    await page.waitForSelector('.tv-ms.ghost');
    await page.screenshot({ path: `${OUT}/milestone-drag.png` });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group')[1].querySelector('.tv-ms'));
    let ms = await msOf();
    assert.equal(ms[0].length, 0); assert.equal(ms[1].length, 1);
    assert.equal(Math.round(await msLeft()), Math.round(g.colW * 8.5));
    assert.equal(await page.$('.tv-ms-editor:not([hidden])'), null, 'a drag does not open the editor');

    // Esc cancels a drag
    b = await page.$eval('.tv-ms .d', (d) => { const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(b.x, b.y); await page.mouse.down();
    await page.mouse.move(b.x + g.colW * 4, b.y, { steps: 5 });
    await page.keyboard.press('Escape');
    assert.equal(await page.$('.tv-ms.ghost'), null, 'ghost removed on Esc');
    await page.mouse.up();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(await msOf(), ms);
    assert.equal(await page.$('.tv-ms-editor:not([hidden])'), null, 'releasing a cancelled drag does not open the editor');

    // keyboard: → moves one day, Delete removes
    await page.focus('.tv-ms');
    const leftBefore = await msLeft();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction((x) => parseFloat(document.querySelector('.tv-ms').style.left) > x, {}, leftBefore);
    assert.notDeepEqual(await msOf(), ms);
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('tv-ms')), true, 'focus stays on the milestone');

    // click opens the editor; change the date there
    await page.click('.tv-ms .l');
    await page.waitForSelector('.tv-ms-editor:not([hidden]) #msDate');
    const date = (await msOf())[1][0].split('|')[0];
    const [y, mo, d] = date.split('-').map(Number);
    const later = new Date(y, mo - 1, d + 2);
    const laterKey = `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, '0')}-${String(later.getDate()).padStart(2, '0')}`;
    await page.$eval('#msDate', (i, v) => { i.value = v; }, laterKey);
    await page.click('#msOk');
    await page.waitForFunction(() => document.querySelector('.tv-ms-editor').hidden);
    assert.equal((await msOf())[1][0].split('|')[0], laterKey);
    await page.screenshot({ path: `${OUT}/milestone.png` });

    await page.focus('.tv-ms');
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => !document.querySelector('.tv-ms'));
    assert.deepEqual((await msOf()).flat(), []);
  });

  await step('readability: month lines, week bands, zebra rows, week numbers', async () => {
    const r = await page.evaluate(() => ({
      months: document.querySelectorAll('.g-month').length,
      bands: document.querySelectorAll('.g-band').length,
      zebra: document.querySelectorAll('.tv-row.person.alt').length,
      weekLabels: [...document.querySelectorAll('.h-week')].map((x) => x.title),
      firstDay: document.querySelector('.h-day small')?.textContent,
      theme: document.documentElement.dataset.theme,
    }));
    assert.ok(r.months >= 2, 'month lines'); assert.ok(r.bands >= 5, 'week bands'); assert.ok(r.zebra >= 5, 'zebra rows');
    assert.equal(r.weekLabels.length, 12);
    assert.equal(r.firstDay, 'M'); // default Monday start
    assert.equal(r.theme, 'light');
  });

  await step('real-time quick filter (names, subjects) + highlight', async () => {
    await page.click('#q');
    await page.keyboard.type('anna');
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.person').length === 1);
    assert.equal(await page.$eval('.tv-row.person mark', (m) => m.textContent.toLowerCase()), 'anna');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type('sick');
    await page.waitForFunction(() => { const n = document.querySelectorAll('.tv-row.person').length; return n > 0 && n < 12; });
    await page.screenshot({ path: `${OUT}/teamview-quickfilter.png` });
    await page.click('#clear');
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.person').length === 12);
  });

  await step('team bar: toggle, only-this, show all; hidden teams are not loaded', async () => {
    const groupRows = () => page.$$eval('.tv-row.group', (x) => x.length);
    assert.equal(await page.$$eval('#teams .team-chip[aria-pressed="true"]', (x) => x.length), 3);
    await act(page, () => page.click('#teams .team-chip:nth-child(2)'));          // hide QA
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group').length === 2);
    await page.screenshot({ path: `${OUT}/teamview-teams.png` });
    await act(page, () => page.click('#teams .team-chip:nth-child(3)', { count: 2 })); // only PM
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group').length === 1);
    assert.match(await page.$eval('.tv-row.group', (x) => x.textContent), /Project Management/);
    // clicking the last shown team does not empty the chart
    await act(page, () => page.click('#teams .team-chip:nth-child(3)'));
    assert.equal(await groupRows(), 1);
    // reload only fetches the visible team
    await act(page, () => page.click('#refresh'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('.tv-row.person').length), 3);
    await act(page, () => page.click('#teamsAll'));
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group').length === 3);
    assert.equal(await page.$eval('#teamsAll', (x) => x.hidden), true);
  });

  await step('status chips + week granularity + range + collapse', async () => {
    await act(page, () => page.click('.chip[data-status="workingElsewhere"]'));
    await page.waitForFunction(() => document.querySelector('.tv-bar.workingElsewhere'));
    await act(page, () => page.click('[data-gran="week"]'));
    await act(page, async () => {
      await page.click('#range');
      await page.waitForSelector('#range fluent-option[value="26"]', { visible: true });
      await page.click('#range fluent-option[value="26"]');
    });
    await page.waitForFunction(() => document.querySelectorAll('.h-week').length === 26);
    await act(page, () => page.click('.tv-row.group .tv-name'));
    await page.waitForSelector('.tv-row.group.collapsed');
    await page.screenshot({ path: `${OUT}/teamview-weeks.png` });
    await act(page, () => page.click('.tv-row.group .tv-name'));
    await act(page, () => page.click('[data-gran="day"]'));
    await act(page, () => page.click('[data-density="s"]'));
    await page.screenshot({ path: `${OUT}/teamview-days-compact-26w.png` });
    await act(page, () => page.click('[data-density="m"]'));
  });

  await step('theme toggle: dark', async () => {
    await act(page, () => page.click('#theme')); // auto -> light
    await act(page, () => page.click('#theme')); // light -> dark
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.screenshot({ path: `${OUT}/teamview-dark.png` });
    await act(page, () => page.click('#theme')); // -> auto
  });

  await step('calendar weeks: Sunday start, US numbering', async () => {
    await page.evaluate(async () => {
      const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
      c.calendar = { mode: 'manual', weekStartDay: 0, firstWeekOfYear: 'firstDay', workDays: 62 };
      await chrome.storage.local.set({ teamviewConfig: c });
    });
    await act(page, () => page.click('#today'));
    await act(page, () => page.click('#weekends'));
    await page.waitForFunction(() => document.querySelector('.h-day small')?.textContent === 'S' && document.querySelectorAll('.g-nonwork').length > 0);
    await page.screenshot({ path: `${OUT}/teamview-sunday.png` });
    await act(page, () => page.click('#weekends'));
    await page.evaluate(async () => {
      const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
      c.calendar = { mode: 'outlook', weekStartDay: 1, firstWeekOfYear: 'firstDay', workDays: 62 };
      await chrome.storage.local.set({ teamviewConfig: c });
    });
    await page.waitForFunction(() => document.querySelector('.h-day small')?.textContent === 'M');
  });

  await step('profile switch + table view', async () => {
    await act(page, async () => {
      await page.click('#profile');
      await page.waitForSelector('#profile fluent-option', { visible: true });
      const opts = await page.$$('#profile fluent-option');
      await opts[2].click(); // dev team by week
    });
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.group').length === 1);
    await act(page, () => page.click('[data-view="table"]'));
    await page.waitForSelector('.tv-table, .tv-table-wrap .tv-empty');
    await page.screenshot({ path: `${OUT}/teamview-table.png` });
    await act(page, () => page.click('[data-view="chart"]'));
    await act(page, async () => {
      await page.click('#profile');
      await page.waitForSelector('#profile fluent-option', { visible: true });
      const opts = await page.$$('#profile fluent-option');
      await opts[0].click();
    });
  });

  await step('settings drawer: teams (paste, add, remove, new team)', async () => {
    await page.click('#settings');
    await page.waitForSelector('#settingsDrawer.open');
    await page.waitForSelector('.s-item[data-team]');
    await page.screenshot({ path: `${OUT}/settings-teams.png` });
    // paste a list into the first team
    await page.click('#tPasteToggle');
    await page.type('#tPaste', 'Zoe Test <zoe.test@example.com>\nYann Test <yann@example.com>');
    await page.click('#tPasteAdd');
    await page.waitForFunction(() => /2 added/.test(document.querySelector('#tPasteMsg').textContent));
    // add one by typing an address + Enter (demo source: no directory)
    await page.type('#tSearch', 'Xavier Test <xavier@example.com>');
    await page.waitForSelector('#tSuggest .s-suggest-item');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.s-member-mail')].some((x) => x.textContent === 'xavier@example.com'));
    // remove one
    const before = await page.$$eval('#tMembers .s-member', (x) => x.length);
    await page.click('#tMembers [data-remove]');
    await page.waitForFunction((n) => document.querySelectorAll('#tMembers .s-member').length === n - 1, {}, before);
    // new team + rename
    await page.click('#tNew');
    await page.waitForSelector('#tName');
    await page.evaluate(() => { const i = document.querySelector('#tName'); i.value = 'Ops'; i.dispatchEvent(new Event('input')); });
    await page.waitForFunction(() => [...document.querySelectorAll('.s-item-name')].some((x) => x.textContent === 'Ops'));
    await new Promise((r) => setTimeout(r, 600));
    const cfg = await page.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    assert.equal(cfg.groups.length, 4);
    assert.equal(cfg.groups[0].memberIds.length, 8); // 6 + 3 - 1
    assert.equal(cfg.persons.length, 14);            // removed person (only in that team) dropped
    // main view updated live (Ops is empty -> not shown, 4 group rows not required)
    await page.waitForFunction(() => document.querySelectorAll('.tv-row.person').length >= 14);
  });

  await step('settings drawer: views + general', async () => {
    await page.click('.s-nav [data-section="views"]');
    await page.waitForSelector('#vName');
    await page.click('[data-vstatus="busy"]');
    await page.click('.s-seg[data-seg="granularity"] [data-val="week"]');
    await page.screenshot({ path: `${OUT}/settings-views.png` });
    await page.waitForFunction(() => document.querySelectorAll('.h-week').length > 0 && !document.querySelector('.h-day'));
    await page.click('.s-seg[data-seg="granularity"] [data-val="day"]');
    await page.click('[data-vstatus="busy"]');
    await page.click('.s-nav [data-section="general"]');
    await page.waitForSelector('#gTheme');
    assert.equal(await page.$eval('#gSponsor', (a) => a.href), 'https://github.com/sponsors/ueni');
    await page.click('#gTheme [data-val="dark"]');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.screenshot({ path: `${OUT}/settings-general-dark.png` });
    await page.click('#gTheme [data-val="auto"]');
    await page.click('.s-nav [data-section="backup"]');
    await page.screenshot({ path: `${OUT}/settings-backup.png` });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
  });

  await step('support: no prompt at first, asked once after weeks of use, "No thanks" ends it; popup news', async () => {
    assert.equal(await page.$eval('#ask', (e) => e.hidden), true, 'no prompt on a fresh install');
    await page.evaluate(() => chrome.storage.local.set({ teamviewSupport: { firstUse: Date.now() - 40 * 86400000, useDays: 12, lastDay: '', asked: 0, askedDay: '', done: '' } }));
    await page.reload();
    await page.waitForSelector('#ask:not([hidden])');
    assert.equal(await page.$eval('#askSponsor', (a) => a.href), 'https://github.com/sponsors/ueni');
    await page.screenshot({ path: `${OUT}/support-prompt.png` });
    await page.click('#askNo');
    assert.equal(await page.$eval('#ask', (e) => e.hidden), true);
    const st = await page.evaluate(async () => (await chrome.storage.local.get('teamviewSupport')).teamviewSupport);
    assert.equal(st.done, 'no');
    await page.reload();
    await page.waitForSelector('.tv-row');
    assert.equal(await page.$eval('#ask', (e) => e.hidden), true, 'never again after an answer');

    await page.evaluate(() => chrome.storage.local.set({ teamviewWhatsNew: { version: '9.9.9', from: '0.3.0' } }));
    await page.goto(`${base}/src/popup/popup.html`);
    await page.waitForSelector('#news:not([hidden])');
    assert.match(await page.$eval('#newsLink', (a) => a.href), /\/releases\/tag\/v9\.9\.9$/);
    await page.screenshot({ path: `${OUT}/popup-news.png` });
    assert.equal(await page.evaluate(async () => (await chrome.storage.local.get('teamviewWhatsNew')).teamviewWhatsNew), undefined, 'shown once');
    await page.goto(`${base}/src/teamview/teamview.html`);
    await page.waitForSelector('.tv-row');
  });

  await step('settings: clear teams (empty start, holiday view), then reset to demo', async () => {
    const cfg = () => page.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    const before = await cfg();
    await page.click('#settings');
    await page.waitForSelector('#settingsDrawer.open');
    await page.click('.s-nav [data-section="backup"]');
    await page.waitForSelector('#bClear');
    let msg = '';
    page.once('dialog', (d) => { msg = d.message(); d.accept(); });
    await page.click('#bClear');
    await page.waitForFunction(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig.groups.length === 0);
    assert.match(msg, /Remove all \d+ teams and \d+ people/);
    const c = await cfg();
    assert.deepEqual([c.persons.length, c.groups.length, c.profiles.length], [0, 0, 1]);
    assert.equal(c.profiles[0].minHours, 10);
    assert.deepEqual(c.profiles[0].statuses, ['oof', 'autoReply']);
    assert.deepEqual(c.calendar, before.calendar, 'calendar weeks kept');
    assert.deepEqual(c.ui, before.ui, 'appearance kept');
    await page.screenshot({ path: `${OUT}/settings-backup-cleared.png` });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
    await page.waitForSelector('#chart .tv-empty #goSettings');
    // back to the demo for the following steps
    await page.click('#settings');
    await page.waitForSelector('#settingsDrawer.open');
    await page.click('.s-nav [data-section="backup"]');
    page.once('dialog', (d) => d.accept());
    await page.click('#bReset');
    await page.waitForFunction(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig.groups.length === 3);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
    await page.waitForSelector('.tv-bar');
    await page.waitForSelector('.tv-ar'); // automatic replies again for the new demo people (same mailboxes)
  });

  await step('language: switch to Deutsch and back', async () => {
    await page.click('#settings');
    await page.waitForSelector('#settingsDrawer.open');
    await page.click('.s-nav [data-section="general"]');
    await page.waitForSelector('#gLang');
    await page.click('#gLang [data-val="de"]');
    await page.waitForFunction(() => document.querySelector('#today').textContent.trim() === 'Heute');
    await page.waitForFunction(() => document.querySelector('.s-nav [data-section="general"]').textContent.includes('Allgemein'));
    await page.waitForFunction(() => /Abwesend/.test(document.querySelector('#chips').textContent));
    await idle(page);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'de-DE');
    assert.match(await page.$eval('#chips', (x) => x.textContent), /Abwesend/);
    assert.match(await page.$eval('.tv-head', (x) => x.textContent), /KW \d+/);
    assert.match(await page.$eval('.tv-head .tv-name', (x) => x.textContent), /Personen/);
    assert.match(await page.$eval('#gTheme', (x) => x.textContent), /Hell/);
    await page.screenshot({ path: `${OUT}/language-de.png` });
    await page.keyboard.press('Escape');
    await page.screenshot({ path: `${OUT}/teamview-de.png` });
    await page.click('#settings');
    await page.waitForSelector('#gLang');
    await page.click('#gLang [data-val="en"]');
    await page.waitForFunction(() => document.querySelector('#today').textContent.trim() === 'Today');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
    await idle(page);
  });

  await step('markup in names, team names and milestone titles is shown as text, never run', async () => {
    const evil = '<img src=x onerror="window.__xss=1"><b>Bold</b>';
    const saved = await page.evaluate(async (evil) => {
      const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
      const copy = structuredClone(c);
      c.groups[0].name = `Team ${evil}`;
      c.groups[0].milestones = [{ id: 'mx', date: new Date().toISOString().slice(0, 10), title: `MS ${evil}` }];
      const p = c.persons.find((x) => x.id === c.groups[0].memberIds[0]);
      p.name = `Ann ${evil}`;
      await chrome.storage.local.set({ teamviewConfig: c });
      return copy;
    }, evil);
    await page.reload();
    await page.waitForSelector('.tv-bar');
    await idle(page);
    const where = ['#chart', '#teams', '#legend', '#status'];
    const check = () => page.evaluate((where) => ({
      xss: window.__xss, imgs: where.map((s) => document.querySelector(s).querySelectorAll('img, b:not(#tooltip b)').length),
      group: document.querySelector('.tv-row.group .n').textContent, chip: document.querySelector('.team-chip').textContent,
      person: [...document.querySelectorAll('.tv-row.person .n')].map((n) => n.textContent).find((x) => x.startsWith('Ann')),
      ms: document.querySelector('.tv-ms')?.getAttribute('aria-label'),
    }), where);
    let r = await check();
    assert.equal(r.xss, undefined);
    assert.deepEqual(r.imgs, [0, 0, 0, 0]);
    assert.equal(r.group, `Team ${evil}`);
    assert.match(r.chip, /Team <img src=x/);
    assert.equal(r.person, `Ann ${evil}`);
    assert.match(r.ms, /MS <img src=x/);
    // tooltips (team row, milestone) and the quick-filter highlight
    const msBox = await page.$eval('.tv-ms', (b) => { const q = b.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
    await page.mouse.move(msBox.x, msBox.y);
    await page.waitForSelector('#tooltip:not([hidden])');
    assert.deepEqual(await page.$eval('#tooltip', (t) => [t.querySelectorAll('img').length, t.querySelector('h4').textContent.trim()]), [0, `MS ${evil}`]);
    await page.mouse.move(5, 5);
    await page.type('#q', 'Ann <img');
    await page.waitForFunction(() => document.querySelector('.tv-row.person mark'));
    assert.equal(await page.$eval('.tv-row.person mark', (m) => m.textContent), 'Ann <img');
    // table view and the settings drawer
    await page.click('#clear');
    await page.click('[data-view="table"]');
    await page.waitForSelector('.tv-table');
    assert.equal(await page.$$eval('.tv-table img', (x) => x.length), 0);
    assert.ok(await page.$$eval('.tv-table td', (tds, name) => tds.some((td) => td.textContent === name), `Ann ${evil}`));
    await page.click('[data-view="chart"]');
    await page.click('#settings');
    await page.waitForSelector('.s-member');
    const s = await page.evaluate(() => ({
      imgs: document.querySelector('.s-body').querySelectorAll('img').length,
      item: document.querySelector('.s-item .s-item-name').textContent, title: document.querySelector('#tName').value,
      names: [...document.querySelectorAll('.s-member-name')].map((n) => n.textContent),
    }));
    assert.equal(s.imgs, 0);
    assert.equal(s.item, `Team ${evil}`);
    assert.equal(s.title, `Team ${evil}`);
    assert.ok(s.names.includes(`Ann ${evil}`));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
    r = await check();
    assert.equal(r.xss, undefined);
    await page.evaluate((c) => chrome.storage.local.set({ teamviewConfig: c }), saved);
    await page.reload();
    await page.waitForSelector('.tv-bar');
  });

  await step('options page forwards to the settings drawer', async () => {
    const opt = await browser.newPage();
    await opt.goto(`${base}/src/options/options.html`);
    await opt.waitForSelector('#settingsDrawer.open', { timeout: 10000 });
    assert.match(opt.url(), /teamview\.html\?settings=1/);
    await opt.close();
  });

  await step('Outlook session path (mocked outlook.office.com)', async () => {
    const owa = await browser.newPage();
    watch(owa, 'outlook-mock');
    await owa.setRequestInterception(true);
    let availabilityCalls = 0;
    const requestedMailboxes = [];
    let sawAuth = false;
    let sendingAs = null;
    const mailTipRecipients = [];
    owa.on('request', (req) => {
      const u = req.url();
      if (u.includes('/owa/service.svc')) {
        const h = req.headers();
        if (h.action === 'GetUserAvailabilityInternal') {
          availabilityCalls++;
          sawAuth = h.authorization === 'Bearer MOCKTOKEN';
          const body = JSON.parse(req.postData());
          const win = body.request.Body.FreeBusyViewOptions.TimeWindow;
          requestedMailboxes.push(...body.request.Body.MailboxDataArray.map((m) => `${m.Email.Address.toLowerCase()}|${win.StartTime}|${win.EndTime}`));
          const now = new Date();
          const mk = (dayOffset, len) => {
            const s = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset));
            return { Start: s.toISOString().slice(0, 19), End: new Date(+s + len * 86400000).toISOString().slice(0, 19), FreeBusyType: 'OOF', Subject: 'Urlaub' };
          };
          const Responses = body.request.Body.MailboxDataArray.map((m, i) => ({ ResponseClass: 'Success', CalendarView: { Items: [mk(i % 5, 1 + (i % 4))] } }));
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ Body: { Responses } }) });
        }
        if (h.action === 'GetOwaUserConfiguration') {
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ SessionSettings: { UserEmailAddress: 'me@example.com' }, UserOptions: { WeekStartDay: 0, FirstWeekOfYear: 0, WorkingHours: { WorkDays: 62 } } }) });
        }
        if (h.action === 'GetMailTips') {
          // EWS MailTips XML in MessageText, as Outlook on the web answers; the first recipient has an automatic reply
          const body = JSON.parse(req.postData()).Body;
          sendingAs = body.SendingAs.EmailAddress;
          mailTipRecipients.push(...body.Recipients.map((r) => r.EmailAddress.trim().toLowerCase()));
          const t = 'xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types"';
          const d = new Date(); const day = (n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n)).toISOString().slice(0, 19) + 'Z';
          const ResponseMessages = body.Recipients.map((r, i) => ({ ResponseCode: 'NoError', ResponseClass: 'Success',
            MessageText: `<m:MailTips xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages"><t:RecipientAddress ${t}><t:EmailAddress>${r.EmailAddress}</t:EmailAddress></t:RecipientAddress>${
              i === 0 && !mailTipRecipients.slice(0, -body.Recipients.length).length
                ? `<t:OutOfOffice ${t}><t:ReplyBody><t:Message>&lt;p&gt;Auf Dienstreise bis Freitag.&lt;/p&gt;</t:Message></t:ReplyBody><t:Duration><t:StartTime>${day(-1)}</t:StartTime><t:EndTime>${day(6)}</t:EndTime></t:Duration></t:OutOfOffice>` : ''}</m:MailTips>` }));
          return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ Body: { ResponseMessages } }) });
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

    // The extension tab would load its own copy as a second view; keep it on a page without data for this step.
    await page.goto(`${base}/src/popup/popup.html`);
    await page.waitForFunction(() => document.querySelector('#sponsor')?.href === 'https://github.com/sponsors/ueni');
    // Switch config to Outlook source.
    await page.evaluate(async () => {
      const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
      c.source = { type: 'owa' };
      c.activeProfileId = c.profiles[0].id;
      c.profiles[0].groupIds = [];
      // the same person in two teams, once more as a second entry with the same mailbox
      const first = c.persons.find((p) => p.id === c.groups[0].memberIds[0]);
      c.groups[1].memberIds.push(first.id);
      c.persons.push({ id: 'dup-person', name: first.name, email: ` ${first.email.toUpperCase()}` });
      c.groups[2].memberIds.push('dup-person');
      await chrome.storage.local.set({ teamviewConfig: c });
    });
    // Status check from settings
    const st = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'owaStatus' }));
    assert.equal(st.result.tab, true); assert.equal(st.result.hasAuth, true);

    // Overlay inside Outlook (iframe) loads the view and fetches via the page session.
    await owa.click('#tv-launch');
    const frameHandle = await owa.waitForSelector('.tv-overlay iframe');
    const frame = await frameHandle.contentFrame();
    await frame.waitForSelector('#q');
    await frame.waitForSelector('.tv-bar.oof', { timeout: 15000 });
    assert.ok(availabilityCalls > 0, 'availability endpoint called');
    assert.ok(sawAuth, 'captured Outlook auth header was reused');
    // every calendar is requested once, although one person is in three teams (once as a duplicate entry)
    const cfgNow = await frame.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    assert.equal(new Set(requestedMailboxes).size, requestedMailboxes.length, `a calendar was requested twice for the same time window`);
    const mailboxes = new Set(requestedMailboxes.map((k) => k.split('|')[0]));
    assert.equal(mailboxes.size, new Set(cfgNow.persons.map((p) => p.email.trim().toLowerCase())).size);
    // automatic replies: asked once per mailbox, as the signed-in user, and shown
    assert.equal(sendingAs, 'me@example.com');
    assert.deepEqual([...mailTipRecipients].sort(), [...mailboxes].sort(), 'each mailbox asked once for its automatic reply');
    await frame.waitForSelector('.tv-ar');
    // one person has a reply (shown in each of the teams they are in)
    const arNames = await frame.$$eval('.tv-ar', (x) => x.map((el) => el.closest('.tv-name').querySelector('.n').textContent));
    assert.equal(new Set(arNames).size, 1, arNames.join(', '));
    // table view: no entry twice
    await frame.click('[data-view="table"]');
    await frame.waitForSelector('table tbody tr');
    const trs = await frame.$$eval('table tbody tr', (rows) => rows.map((r) => r.textContent));
    assert.equal(new Set(trs).size, trs.length, 'table rows are unique');
    await frame.click('[data-view="chart"]');
    // week settings taken from Outlook (mock answers: Sunday start)
    await frame.waitForFunction(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig.calendar.weekStartDay === 0, { timeout: 10000 });
    await owa.screenshot({ path: `${OUT}/outlook-overlay.png` });

    // Import from Outlook calendar groups inside the overlay's settings drawer
    await frame.click('#settings');
    await frame.waitForSelector('#settingsDrawer.open');
    await frame.click('#tImport');
    await frame.waitForSelector('.s-chip[data-g="Team: WEBER Johann"]', { timeout: 15000 });
    await frame.click('.s-chip[data-g="Team: WEBER Johann"]');
    await frame.waitForSelector('.s-chip[data-g="Kalender von Personen"]');
    await frame.click('.s-chip[data-g="Kalender von Personen"]');
    await frame.waitForFunction(() => document.querySelectorAll('input[data-k]').length === 5); // WEBER deduped
    await frame.click('input[data-k="ozturk selin"]');
    await frame.evaluate(() => { const i = document.querySelector('#iNewName'); i.value = 'Team Weber'; i.dispatchEvent(new Event('input')); });
    await owa.screenshot({ path: `${OUT}/settings-import.png` });
    await frame.click('#iGo');
    await frame.waitForSelector('.s-banner', { timeout: 15000 });
    assert.match(await frame.$eval('.s-banner', (x) => x.textContent), /4 added to “Team Weber”/);
    // directory search (FindPeople) adds a person by name
    await frame.type('#tSearch', 'Krause Finn');
    await frame.waitForSelector('#tSuggest .s-suggest-item:not([disabled])', { timeout: 10000 });
    await frame.click('#tSuggest .s-suggest-item:not([disabled])');
    await frame.waitForFunction(() => document.querySelectorAll('#tMembers .s-member').length === 5);
    await owa.screenshot({ path: `${OUT}/settings-import-done.png` });
    await new Promise((r) => setTimeout(r, 600));
    const cfg2 = await frame.evaluate(async () => (await chrome.storage.local.get('teamviewConfig')).teamviewConfig);
    const team = cfg2.groups.find((g) => g.name === 'Team Weber');
    const members = team.memberIds.map((id) => cfg2.persons.find((p) => p.id === id));
    assert.deepEqual(members.map((m) => m.email).sort(), ['brandt.tobias@example.com', 'finn.krause@example.com', 'johann.weber@example.com', 'krause.finn@example.com', 'strauß.lena@example.com']);
    await frame.click('#sClose');

    // "Open team view" from the toolbar popup must not open a new tab when Outlook is open
    await owa.click('.tv-overlay-bar button'); // close overlay first
    await owa.waitForFunction(() => !document.querySelector('.tv-overlay'));
    const tabsBefore = (await browser.pages()).length;
    const res = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'openTeamView' }));
    assert.equal(res.result.where, 'outlook');
    await owa.waitForSelector('.tv-overlay iframe');
    assert.equal((await browser.pages()).length, tabsBefore, 'no new tab');
    await owa.close();
  });

  const relevant = errors.filter((e) => !/favicon|net::ERR_FAILED/.test(e));
  await step('no console/page errors', async () => assert.deepEqual(relevant, []));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} step(s) failed` : '\nall e2e steps passed');
process.exit(failed ? 1 : 0);
