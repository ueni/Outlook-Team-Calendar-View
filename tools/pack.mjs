// Builds the installable extension package: dist/outlook-team-calendar-view-v<version>.zip
// (manifest.json at the zip root – ready for "Load unpacked" after extracting, or for store upload).
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${ROOT}manifest.json`, 'utf8'));
const out = `dist/outlook-team-calendar-view-v${version}.zip`;
const include = ['manifest.json', '_locales', 'icons', 'src', 'LICENSE'];

mkdirSync(`${ROOT}dist`, { recursive: true });
rmSync(`${ROOT}${out}`, { force: true });
execFileSync('zip', ['-r', '-X', '-q', out, ...include, '-x', '*.DS_Store', 'icons/*.svg'], { cwd: ROOT, stdio: 'inherit' });
const list = execFileSync('unzip', ['-Z1', out], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
if (!list.includes('manifest.json')) throw new Error('manifest.json missing at the zip root');
console.log(`${out} (${list.length} files)`);
