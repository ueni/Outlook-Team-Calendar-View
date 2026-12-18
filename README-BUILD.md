# Building the extension packages

Requirements: **Node.js 22**, npm 10 or newer, and `zip` / `unzip` (Linux or macOS).

```bash
npm ci                 # exact dependency versions from package-lock.json
npm run build:vendor   # regenerates src/vendor/fluent.js from tools/vendor-src/fluent.js (esbuild)
npm run pack           # builds both packages into dist/
```

Result:

- `dist/outlook-team-calendar-view-v<version>.zip`: Microsoft Edge, Google Chrome, Chromium
- `dist/outlook-team-calendar-view-v<version>-firefox.zip`: Mozilla Firefox (manifest from `tools/firefox-manifest.mjs`)

`src/vendor/fluent.js` is the only generated file: [Fluent UI Web Components](https://github.com/microsoft/fluentui)
and tokens (MIT, Microsoft), bundled and minified with esbuild. Rebuilding it with the steps above gives a file that is
byte-identical to the one in the repository and in the packages. Every other file is original, unminified source code
and is copied into the packages unchanged.

Tests: `npm run test:unit`, `npm run test:e2e` (Chromium), `npm run test:firefox` (Firefox through geckodriver).
