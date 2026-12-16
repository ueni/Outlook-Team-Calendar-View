// Sets or checks the extension version in manifest.json, package.json and package-lock.json.
//   node tools/set-version.mjs 1.2.3          → write
//   node tools/set-version.mjs --check 1.2.3  → exit 1 if any file differs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === '--check';
const version = check ? args[1] : args[0];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('Usage: set-version.mjs [--check] <major.minor.patch>');
  process.exit(2);
}
const files = ['manifest.json', 'package.json', 'package-lock.json'].filter((f) => existsSync(ROOT + f));
let bad = 0;
for (const f of files) {
  const json = JSON.parse(readFileSync(ROOT + f, 'utf8'));
  if (check) {
    if (json.version !== version) { console.error(`${f}: version ${json.version}, expected ${version}`); bad++; }
    continue;
  }
  if (f === 'manifest.json') {
    // keep the hand-formatted manifest: replace only the top-level version value
    const text = readFileSync(ROOT + f, 'utf8').replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
    JSON.parse(text);
    writeFileSync(ROOT + f, text);
  } else {
    json.version = version;
    if (f === 'package-lock.json' && json.packages?.['']) json.packages[''].version = version;
    writeFileSync(ROOT + f, `${JSON.stringify(json, null, 2)}\n`);
  }
  console.log(`${f}: ${version}`);
}
if (bad) process.exit(1);
if (check) console.log(`version ${version} OK (${files.join(', ')})`);
