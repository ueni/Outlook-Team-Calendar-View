// Runs the loading benchmark (tools/bench/index.html) in the installed Chromium and prints the results.
// Usage: npm run bench            (headless)
//        HEADFUL=1 npm run bench  (visible window)
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const CHROME = process.env.CHROME_PATH || '/snap/bin/chromium';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css' };

// static server for the repository (ES modules need http, not file://)
const server = http.createServer(async (req, res) => {
  const p = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = path.join(ROOT, p.endsWith('/') ? `${p}index.html` : p);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/tools/bench/index.html?auto`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: !process.env.HEADFUL,
  args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US', '--window-size=1100,1500'],
  defaultViewport: { width: 1000, height: 1400 },
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  console.log(`${await browser.version()} – ${url}`);
  await page.goto(url);
  await page.waitForFunction(() => window.benchResults, { timeout: 120000, polling: 500 });
  const results = await page.evaluate(() => window.benchResults);
  await mkdir(path.join(ROOT, 'test-output'), { recursive: true });
  const shot = path.join(ROOT, 'test-output', 'bench.png');
  await page.screenshot({ path: shot, fullPage: true });

  const cols = [['ms', 'ms'], ['requests', 'requests'], ['mailboxWindows', 'mailbox×window'], ['refetched', 'fetched again'], ['tableRows', 'table rows'], ['duplicateRows', 'duplicate rows']];
  for (const r of results) {
    console.log(`\n${r.scenario}`);
    for (const [k, label] of cols) {
      const b = r.before[k]; const a = r.after[k];
      const pct = b ? ` (${a - b > 0 ? '+' : ''}${Math.round((a - b) / b * 100)} %)` : '';
      console.log(`  ${label.padEnd(16)} ${String(b).padStart(6)} → ${String(a).padStart(6)}${a === b ? '' : pct}`);
    }
  }
  console.log(`\nscreenshot: ${shot}`);
} finally {
  await browser.close();
  server.close();
}
