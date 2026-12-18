// Builds the installable extension packages (manifest.json at the zip root):
//   dist/outlook-team-calendar-view-v<version>.zip          Edge / Chrome / Chromium
//   dist/outlook-team-calendar-view-v<version>-firefox.zip  Firefox (manifest from tools/firefox-manifest.mjs)
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { firefoxManifest } from './firefox-manifest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(`${ROOT}manifest.json`, 'utf8'));
const base = `dist/outlook-team-calendar-view-v${manifest.version}`;
const include = ['manifest.json', '_locales', 'icons', 'src', 'LICENSE'];
const exclude = ['-x', '*.DS_Store', 'icons/*.svg'];

function zip(cwd, out) {
  rmSync(`${ROOT}${out}`, { force: true });
  execFileSync('zip', ['-r', '-X', '-q', `${ROOT}${out}`, ...include, ...exclude], { cwd, stdio: 'inherit' });
  const list = execFileSync('unzip', ['-Z1', out], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  if (!list.includes('manifest.json')) throw new Error(`manifest.json missing at the root of ${out}`);
  console.log(`${out} (${list.length} files)`);
}

mkdirSync(`${ROOT}dist`, { recursive: true });
zip(ROOT, `${base}.zip`);

// Firefox: same files, different manifest.
const stage = `${ROOT}dist/firefox-stage`;
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of include.filter((f) => f !== 'manifest.json')) cpSync(`${ROOT}${f}`, `${stage}/${f}`, { recursive: true });
writeFileSync(`${stage}/manifest.json`, `${JSON.stringify(firefoxManifest(manifest), null, 2)}\n`);
zip(stage, `${base}-firefox.zip`);
rmSync(stage, { recursive: true, force: true });
