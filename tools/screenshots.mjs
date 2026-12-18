// Takes the documentation screenshots (doc/images/*.png) with demo data only – no real calendars or names.
//   CHROMIUM=/path/to/chrome npm run screenshots
import { createRequire } from 'node:module';
import { rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const OUT = `${ROOT}/doc/images`;
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const { seedMilestones } = await import('./demo-milestones.mjs');
const profile = mkdtempSync(join(tmpdir(), 'tv-shots-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || '/snap/bin/chromium', headless: true, pipe: true,
  userDataDir: profile, enableExtensions: [ROOT], args: ['--lang=en-US', '--force-color-profile=srgb'],
  defaultViewport: { width: 1440, height: 820 },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
  const base = `chrome-extension://${new URL(sw.url()).host}`;
  const page = await browser.newPage();
  const idle = () => page.waitForFunction(() => !document.body.dataset.busy && document.querySelector('.tv-bar'), { timeout: 20000 });
  const shot = async (name, clip) => { await sleep(350); await page.screenshot({ path: `${OUT}/${name}.png`, clip, captureBeyondViewport: false }); console.log('wrote', name); };

  await page.goto(`${base}/src/teamview/teamview.html`);
  await idle();
  await seedMilestones(page);
  await idle();
  await shot('main-view');

  // milestones: editor with colour choice, and a drag onto another team
  const msBox = async (id) => page.$eval(`.tv-ms[data-ms="${id}"] .d`, (d) => { const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.click('.tv-ms[data-ms="demo-ms-1"] .l');
  await page.waitForSelector('.tv-ms-editor:not([hidden])');
  await page.click('.tv-ms-editor .sw[data-c="berry"]');
  await page.$eval('#msTitle', (i) => i.blur());
  await shot('milestone-editor', { x: 0, y: 150, width: 1440, height: 520 });
  await page.keyboard.press('Escape');
  const from = await msBox('demo-ms-2');
  const target = await page.$$eval('.tv-row.group .tv-track', (t) => { const r = t[2].getBoundingClientRect(); return r.y + r.height / 2 + 8; });
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y, { steps: 4 });
  await page.mouse.move(from.x + 150, target, { steps: 10 });
  await page.waitForSelector('.tv-ms.ghost');
  await shot('milestone-drag', { x: 0, y: 150, width: 1440, height: 520 });
  await page.keyboard.press('Escape'); await page.mouse.up(); await sleep(100);
  await page.evaluate(() => document.activeElement?.blur()); // no focus ring in the following pictures

  // tooltip on a day below minimum staffing
  const cell = await page.$('.tv-row.group .tv-heatcell.below') || await page.$('.tv-row.group .tv-heatcell');
  const box = await cell.boundingBox();
  await page.mouse.move(box.x + box.width / 2 - 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('#tooltip:not([hidden])');
  await sleep(200);
  const tb = await page.$eval('#tooltip', (t) => { const r = t.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const y0 = Math.max(0, Math.min(box.y, tb.y) - 150);
  await shot('tooltip', { x: 0, y: y0, width: Math.min(1440, Math.max(box.x + box.width, tb.x + tb.w) + 60), height: Math.max(box.y + box.height, tb.y + tb.h) - y0 + 50 });
  await page.mouse.move(5, 5);

  // automatic reply: the icon of a person whose reply period is drawn hatched
  const arIcon = await page.evaluateHandle(() => [...document.querySelectorAll('.tv-row.person')].find((r) => r.querySelector('.tv-bar.autoReply') && r.querySelector('.tv-ar'))?.querySelector('.tv-ar') || document.querySelector('.tv-ar'));
  const ab = await arIcon.boundingBox();
  await page.mouse.move(ab.x + ab.width / 2 - 2, ab.y + ab.height / 2);
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await page.waitForSelector('#tooltip:not([hidden])');
  await sleep(200);
  const at = await page.$eval('#tooltip', (t) => { const r = t.getBoundingClientRect(); return { y: r.y, h: r.height }; });
  const ay0 = Math.max(0, Math.min(ab.y, at.y) - 140);
  await shot('auto-reply', { x: 0, y: ay0, width: 1100, height: Math.max(ab.y + ab.height, at.y + at.h) - ay0 + 40 });
  await page.mouse.move(5, 5);

  // team bar: hide one team
  await page.click('#teams .team-chip:nth-child(2)'); await idle();
  await shot('team-bar', { x: 0, y: 0, width: 1440, height: 560 });
  await page.click('#teamsAll'); await idle();

  // quick filter
  await page.type('#q', 'Becker'); await sleep(200);
  await shot('quick-filter', { x: 0, y: 0, width: 1440, height: 420 });
  await page.click('#clear'); await sleep(200);

  // weeks, 6 months
  await page.click('[data-gran="week"]'); await idle();
  await page.click('#range'); await page.waitForSelector('#range fluent-option', { visible: true });
  await page.evaluate(() => [...document.querySelectorAll('#range fluent-option')].find((o) => o.value === '26').click());
  await idle();
  await page.evaluate(() => document.activeElement?.blur()); // no focus ring on the range picker
  await shot('weeks-6-months');

  // dark
  await page.evaluate(() => document.querySelector('#theme').click()); // auto -> light
  await page.evaluate(() => document.querySelector('#theme').click()); // light -> dark
  await idle();
  await shot('dark-mode');
  await page.evaluate(() => document.querySelector('#theme').click()); // dark -> auto
  await page.click('[data-gran="day"]'); await idle();
  await page.click('#range'); await page.waitForSelector('#range fluent-option', { visible: true });
  await page.evaluate(() => [...document.querySelectorAll('#range fluent-option')].find((o) => o.value === '12').click());
  await idle();

  // settings: teams
  await page.click('#settings'); await page.waitForSelector('#settingsDrawer.open');
  await page.type('#tSearch', 'Mara Lindqvist <mara.lindqvist@example.com>');
  await page.waitForSelector('#tSuggest .s-suggest-item');
  await shot('settings-teams');
  await page.keyboard.press('Escape');
  await page.$eval('#tSearch', (i) => { i.value = ''; });

  // settings: import from Outlook (fictional Outlook calendar groups)
  await page.evaluate(() => {
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    const groups = [
      { name: 'My calendars', entries: [{ name: 'Calendar' }, { name: 'Holidays in Germany' }] },
      { name: 'Team: Product Platform', entries: ['Sofia Marino', 'Lukas Brenner', 'Amara Okafor', 'Jonas Feld', 'Mei Tanaka', 'Paul Richter'].map((name) => ({ name, email: `${name.toLowerCase().replace(' ', '.')}@example.com` })) },
      { name: 'People calendars', entries: [{ name: 'Amara Okafor', email: 'amara.okafor@example.com' }, { name: 'Noah Schmid', email: 'noah.schmid@example.com' }] },
    ];
    chrome.runtime.sendMessage = (m) => (m?.type === 'owaCalendarGroups'
      ? Promise.resolve({ ok: true, result: { groups, onCalendarPage: true, collapsed: [] } }) : orig(m));
  });
  await page.click('#tImport');
  await page.waitForSelector('.s-chip[data-g="Team: Product Platform"]');
  await page.click('.s-chip[data-g="Team: Product Platform"]');
  await page.waitForSelector('.s-chip[data-g="People calendars"]');
  await page.click('.s-chip[data-g="People calendars"]');
  await page.waitForSelector('input[data-k]');
  await page.click('input[data-k="paul richter"]');
  await shot('settings-import');
  await page.click('#iBack');

  // settings: views + general
  await page.click('.s-nav [data-section="views"]'); await page.waitForSelector('#vName');
  await shot('settings-views');
  await page.click('.s-nav [data-section="general"]'); await page.waitForSelector('#gTheme');
  await shot('settings-general');
  await page.click('#sClose');
  await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);

  // German UI (Settings → General → Language)
  await page.click('#settings'); await page.waitForSelector('#settingsDrawer.open');
  await page.click('.s-nav [data-section="general"]'); await page.waitForSelector('#gLang');
  await page.click('#gLang [data-val="de"]');
  await page.waitForFunction(() => /Abwesend/.test(document.querySelector('#chips').textContent));
  await shot('settings-language-de');
  await page.click('#sClose'); await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);
  await idle();
  await shot('main-view-de');
  await page.click('#settings'); await page.waitForSelector('#gLang');
  await page.click('#gLang [data-val="auto"]');
  await page.click('#sClose'); await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden);

  // toolbar popup
  await page.setViewport({ width: 250, height: 200 });
  await page.goto(`${base}/src/popup/popup.html`);
  await sleep(500);
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewport({ width: 250, height: h });
  await shot('popup');
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
