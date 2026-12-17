// Chrome Web Store / Edge Add-ons images (demo data only):
//   store/images/screenshot-*.png (1280×800), promo-small-440x280.png, promo-marquee-1400x560.png
//   CHROMIUM=/path/to/chrome npm run store:assets
import { createRequire } from 'node:module';
import { rmSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedMilestones } from './demo-milestones.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const OUT = `${ROOT}/store/images`;
mkdirSync(OUT, { recursive: true });
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const profile = mkdtempSync(join(tmpdir(), 'tv-store-'));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM || '/snap/bin/chromium', headless: true, pipe: true,
  userDataDir: profile, enableExtensions: [ROOT], args: ['--lang=en-US', '--force-color-profile=srgb', '--hide-scrollbars'],
  defaultViewport: { width: 1280, height: 800 },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logo = `data:image/svg+xml;base64,${readFileSync(`${ROOT}/icons/logo.svg`).toString('base64')}`;
try {
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'));
  const base = `chrome-extension://${new URL(sw.url()).host}`;
  const page = await browser.newPage();
  const idle = () => page.waitForFunction(() => !document.body.dataset.busy && document.querySelector('.tv-bar'), { timeout: 20000 });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${OUT}/${name}.png`, captureBeyondViewport: false }); console.log('wrote', name); };
  const closeSettings = async () => { await page.click('#sClose'); await page.waitForFunction(() => document.querySelector('#settingsDrawer').hidden); };

  await page.goto(`${base}/src/teamview/teamview.html`);
  await idle();
  await seedMilestones(page);
  await idle();
  await shot('screenshot-1-team-calendar');

  // milestones: editor with the colour choice (the store allows 5 screenshots; staffing shows on no. 1)
  await page.click('.tv-ms[data-ms="demo-ms-1"] .l');
  await page.waitForSelector('.tv-ms-editor:not([hidden])');
  await page.$eval('#msTitle', (i) => i.blur());
  await shot('screenshot-2-milestones');
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);

  // import from Outlook (fictional Outlook calendar groups)
  await page.evaluate(() => {
    const orig = chrome.runtime.sendMessage.bind(chrome.runtime);
    const people = ['Sofia Marino', 'Lukas Brenner', 'Amara Okafor', 'Jonas Feld', 'Mei Tanaka', 'Paul Richter'];
    const groups = [
      { name: 'My calendars', entries: [{ name: 'Calendar' }, { name: 'Holidays in Germany' }] },
      { name: 'Team: Product Platform', entries: people.map((name) => ({ name, email: `${name.toLowerCase().replace(' ', '.')}@example.com` })) },
      { name: 'People calendars', entries: [{ name: 'Amara Okafor', email: 'amara.okafor@example.com' }, { name: 'Noah Schmid', email: 'noah.schmid@example.com' }] },
    ];
    chrome.runtime.sendMessage = (m) => (m?.type === 'owaCalendarGroups'
      ? Promise.resolve({ ok: true, result: { groups, onCalendarPage: true, collapsed: [] } }) : orig(m));
  });
  await page.click('#settings'); await page.waitForSelector('#settingsDrawer.open');
  await page.click('#tImport');
  await page.waitForSelector('.s-chip[data-g="Team: Product Platform"]');
  await page.click('.s-chip[data-g="Team: Product Platform"]');
  await page.waitForSelector('.s-chip[data-g="People calendars"]');
  await page.click('.s-chip[data-g="People calendars"]');
  await page.waitForSelector('input[data-k]');
  await page.click('input[data-k="paul richter"]');
  await shot('screenshot-3-import-from-outlook');
  await page.click('#iBack');
  await closeSettings();

  // weeks over 6 months, dark
  await page.click('[data-gran="week"]'); await idle();
  await page.click('#range'); await page.waitForSelector('#range fluent-option', { visible: true });
  await page.evaluate(() => [...document.querySelectorAll('#range fluent-option')].find((o) => o.value === '26').click());
  await idle();
  await page.evaluate(() => { document.querySelector('#theme').click(); document.querySelector('#theme').click(); });
  await idle();
  await shot('screenshot-4-weeks-dark');
  await page.evaluate(() => document.querySelector('#theme').click());
  await page.click('[data-gran="day"]'); await idle();
  await page.click('#range'); await page.waitForSelector('#range fluent-option', { visible: true });
  await page.evaluate(() => [...document.querySelectorAll('#range fluent-option')].find((o) => o.value === '12').click());
  await idle();

  // German
  await page.click('#settings'); await page.waitForSelector('#settingsDrawer.open');
  await page.click('.s-nav [data-section="general"]'); await page.waitForSelector('#gLang');
  await page.click('#gLang [data-val="de"]');
  await page.waitForFunction(() => /Abwesend/.test(document.querySelector('#chips').textContent));
  await closeSettings(); await idle();
  await shot('screenshot-5-deutsch');

  // promo tiles (pure HTML composition)
  const shotUrl = `data:image/png;base64,${readFileSync(`${OUT}/screenshot-1-team-calendar.png`).toString('base64')}`;
  const tile = (w, h, big) => `<!DOCTYPE html><html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;
    font-family:'Segoe UI',system-ui,sans-serif;background:linear-gradient(135deg,#2b88d8,#0b4f94);color:#fff;position:relative">
    <div style="position:absolute;left:${big ? 72 : 28}px;top:${big ? 150 : 52}px;width:${big ? 560 : 390}px">
      <img src="${logo}" style="width:${big ? 112 : 72}px;height:${big ? 112 : 72}px;display:block;margin-bottom:${big ? 24 : 14}px">
      <div style="font-size:${big ? 46 : 27}px;font-weight:700;line-height:1.1">Team Calendar View</div>
      <div style="font-size:${big ? 22 : 15}px;opacity:.9;margin-top:${big ? 14 : 8}px;line-height:1.35">Who is away when, and what is due?<br>Absences and milestones of all your teams on one chart.</div>
    </div>
    ${big ? `<img src="${shotUrl}" style="position:absolute;left:690px;top:70px;width:900px;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.35)">` : ''}
  </body></html>`;
  for (const [w, h, name, big] of [[440, 280, 'promo-small-440x280', false], [1400, 560, 'promo-marquee-1400x560', true]]) {
    await page.setViewport({ width: w, height: h });
    await page.setContent(tile(w, h, big));
    await sleep(300);
    await page.screenshot({ path: `${OUT}/${name}.png`, captureBeyondViewport: false });
    console.log('wrote', name);
  }
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
