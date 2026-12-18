// Renders icons/logo.svg (and logo-small.svg for tiny sizes) to the PNG icons with the installed Chromium.
//   CHROMIUM=/path/to/chrome npm run icons
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const puppeteer = createRequire(import.meta.url)('puppeteer-core');
const exe = process.env.CHROMIUM || '/snap/bin/chromium';
const svg = (f) => readFileSync(`${ROOT}icons/${f}`, 'utf8');
const jobs = [
  [16, 'logo-small.svg', 'icons/icon16.png'],
  [32, 'logo-small.svg', 'icons/icon32.png'],
  [48, 'logo.svg', 'icons/icon48.png'],
  [128, 'logo.svg', 'icons/icon128.png'],
  [256, 'logo.svg', 'doc/images/logo.png'],
  [300, 'logo.svg', 'store/images/logo-300x300.png'], // Edge Add-ons store logo
];
const browser = await puppeteer.launch({ executablePath: exe, headless: true, pipe: true, args: ['--force-color-profile=srgb'] });
const page = await browser.newPage();
for (const [size, file, out] of jobs) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(file).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</body></html>`);
  writeFileSync(`${ROOT}${out}`, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
  console.log('wrote', out);
}
await browser.close();
