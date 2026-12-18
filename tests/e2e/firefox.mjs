// Firefox smoke test: installs the Firefox package (dist/…-firefox.zip, built by `npm run pack`)
// as a temporary add-on through geckodriver and checks popup, team view (demo data), settings,
// the background script and opening the team view without runtime.getContexts.
// Usage: npm run test:firefox   (GECKODRIVER=/path/to/geckodriver to override)
// Firefox blocks WebDriver navigation to moz-extension:// pages, so pages are opened from the
// browser's own (chrome) context, which geckodriver allows with --allow-system-access.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GECKO_ID } from '../../tools/firefox-manifest.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = path.join(ROOT, 'test-output');
const TMP = path.join(ROOT, '.ff-tmp'); // snap Firefox cannot read /tmp
const { version } = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const zip = path.join(ROOT, `dist/outlook-team-calendar-view-v${version}-firefox.zip`);
const ext = path.join(TMP, 'ext');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(ext, { recursive: true });
mkdirSync(OUT, { recursive: true });
execFileSync('unzip', ['-q', zip, '-d', ext]);

const PORT = 4466;
const UUID = '6f1c5a2e-7d4b-4c1e-9a3f-2b8d0e5c7a91';
const base = `moz-extension://${UUID}`;
const gd = spawn(process.env.GECKODRIVER || '/snap/bin/firefox.geckodriver', ['--port', String(PORT), '--allow-system-access'],
  { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, TMPDIR: TMP } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wd(method, p, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}
let sid;
const S = (p) => `/session/${sid}${p}`;
const run = (script, ...args) => wd('POST', S('/execute/sync'), { script, args });
const runAsync = (script, ...args) => wd('POST', S('/execute/async'), { script, args });
async function until(script, what, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await run(script).catch(() => false)) return;
  throw new Error(`timed out waiting for ${what}`);
}
async function open(page) { // load an extension page in the current tab from the chrome context
  await wd('POST', S('/moz/context'), { context: 'chrome' });
  await run(`gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]),
    { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); return true;`, `${base}/${page}`);
  await wd('POST', S('/moz/context'), { context: 'content' });
  await until(`return location.href.startsWith(${JSON.stringify(`${base}/${page}`)}) && document.readyState === 'complete'`, page);
}
const shot = async (name) => writeFileSync(`${OUT}/${name}`, Buffer.from(await wd('GET', S('/screenshot')), 'base64'));
const errorsScript = 'return window.__errs || []';
const trapErrors = `window.__errs = []; addEventListener('error', (e) => __errs.push(String(e.message)));
  addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason?.message || e.reason))); return true;`;

let failed = 0;
const step = async (name, fn) => {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed++; console.log(`✗ ${name}\n  ${e.stack || e}`); }
};

try {
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${PORT}/status`).then(() => true, () => false)) break; await sleep(100); }
  ({ sessionId: sid } = await wd('POST', '/session', { capabilities: { alwaysMatch: { 'moz:firefoxOptions': {
    args: process.env.HEADFUL ? [] : ['-headless'],
    prefs: { 'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: UUID }) },
  } } } }));
  await wd('POST', S('/window/rect'), { width: 1500, height: 1000 });
  assert.equal(await wd('POST', S('/moz/addon/install'), { path: ext, temporary: true }), GECKO_ID);

  await step('popup renders, has access to Outlook, sponsor link', async () => {
    await open('src/popup/popup.html');
    await until("return /12 .* 3 /.test(document.querySelector('#info')?.textContent || '')", 'popup info (12 people, 3 teams)');
    assert.equal(await run("return document.querySelector('#sponsor').href"), 'https://github.com/sponsors/ueni');
    assert.equal(await run("return document.querySelector('#access').hidden"), true, 'host permissions granted at install');
  });

  await step('team view renders the demo chart', async () => {
    await open('src/teamview/teamview.html');
    await run(trapErrors);
    await until("return document.querySelectorAll('.tv-bar').length > 0", 'chart bars');
    assert.equal(await run("return document.querySelectorAll('.tv-row.group').length"), 3);
    assert.equal(await run("return document.querySelectorAll('.tv-row.person').length"), 12);
    assert.equal(await run("return !!document.querySelector('.tv-ar')"), true, 'automatic reply icon');
    assert.equal(await run("return document.querySelector('#access').hidden"), true);
    await shot('firefox-teamview.png');
  });

  await step('settings drawer opens (General with sponsor card)', async () => {
    await run("document.querySelector('#settings').click(); return true");
    await until("return !document.querySelector('#settingsDrawer').hidden", 'settings drawer');
    await run("document.querySelector('.s-nav [data-section=\"general\"]').click(); return true");
    await until("return !!document.querySelector('#gSponsor')", 'general section');
    await shot('firefox-settings.png');
    await run("document.querySelector('#sClose').click(); return true");
    await until("return document.querySelector('#settingsDrawer').hidden", 'drawer closed');
  });

  await step('background script answers (module background, no service worker)', async () => {
    const r = await runAsync("const done = arguments[arguments.length - 1]; chrome.runtime.sendMessage({ type: 'owaStatus' }).then(done, (e) => done({ err: String(e) }))");
    assert.equal((r.result ?? r).tab, false, `no Outlook tab open: ${JSON.stringify(r)}`);
  });

  await step('"Open team view" focuses this tab instead of opening a new one (no runtime.getContexts)', async () => {
    const before = (await wd('GET', S('/window/handles'))).length;
    const r = await runAsync("const done = arguments[arguments.length - 1]; chrome.runtime.sendMessage({ type: 'openTeamView', settings: false }).then(done, (e) => done({ err: String(e) }))");
    assert.equal((r.result ?? r).where, 'tab', JSON.stringify(r));
    assert.equal((await wd('GET', S('/window/handles'))).length, before, 'no new tab');
  });

  await step('no page errors', async () => { assert.deepEqual(await run(errorsScript), []); });
} finally {
  if (sid) await wd('DELETE', S('')).catch(() => {});
  gd.kill();
}
if (failed) { console.log(`\n${failed} Firefox step(s) failed`); process.exit(1); }
console.log('\nall Firefox steps passed');
