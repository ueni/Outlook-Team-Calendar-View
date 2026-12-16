# Development

<img src="images/logo.png" width="72" align="right" alt="">

## Project layout

| Path | Role |
|---|---|
| `manifest.json` | MV3 manifest |
| `src/background.js` | service worker: Outlook tab lookup, request splitting, demo provider, opening the view |
| `src/content/owa-bridge.js` | MAIN-world script in the Outlook page: header capture, `service.svc` calls |
| `src/content/outlook.js` / `.css` | isolated content script: message relay, calendar-pane reader, *Team view* button and overlay |
| `src/providers/owa.js` | request builders and response parsers for the Outlook interfaces |
| `src/providers/demo.js` | deterministic demo entries |
| `src/lib/` | `dates.js` (week numbering), `engine.js` (filters, aggregation, columns, bars), `config.js`, `theme.js`, `icons.js`, `i18n.js` (texts en/de) |
| `_locales/` | extension name and description per language (`chrome.i18n`, manifest `__MSG_…__`) |
| `src/teamview/` | the view: `teamview.html/.css/.js` and the settings panel `settings.js/.css` |
| `src/popup/` | toolbar popup |
| `src/options/` | forwards the browser's "Extension options" entry to the settings panel |
| `src/vendor/fluent.js` | bundled Fluent UI Web Components + tokens (committed) |
| `icons/` | `logo.svg` (48/128 px and docs), `logo-small.svg` (16/32 px) and the rendered PNGs |
| `tools/` | build scripts (vendor bundle, icons, screenshots) |
| `tests/` | unit tests (`node --test`) and the end-to-end runner |
| `doc/` | documentation and its images |

## Setup

```bash
npm install
```

Load the folder as an unpacked extension (Developer mode → **Load unpacked**). After changing files, click ↻ on the
extension. Pages pick up changes on reload, but the service worker only after an extension reload. On install/update
the background attaches the new content script to open Outlook tabs; the orphaned old one removes its UI itself.

## Scripts

| Command | What it does |
|---|---|
| `npm test` | unit + end-to-end tests |
| `npm run test:unit` | pure logic tests (`node --test tests/unit/*.test.js`) |
| `npm run test:e2e` | loads the extension in Chromium (puppeteer-core), checks the chart, team bar, settings, and the full Outlook path against a mocked Outlook; screenshots in `test-output/` |
| `npm run build:vendor` | rebuilds `src/vendor/fluent.js` with esbuild after updating `@fluentui/*` |
| `npm run icons` | renders `icons/*.svg` to `icons/icon{16,32,48,128}.png` and `doc/images/logo.png` |
| `npm run pack` | builds `dist/outlook-team-calendar-view-v<version>.zip` (installable / store upload) |
| `npm run version:set -- 1.2.3` | sets the version in `manifest.json`, `package.json`, `package-lock.json` (`--check 1.2.3` only verifies) |
| `npm run screenshots` | regenerates the documentation screenshots in `doc/images/` (demo data and fictional names only) |

The browser defaults to `/snap/bin/chromium`. Override it with `CHROME_PATH=…` for the tests, or `CHROMIUM=…` for
icons and screenshots. `HEADFUL=1 npm run test:e2e` shows the browser while the tests run.

## Conventions

- No remote code: everything the extension runs is in the repository.
- Keep Outlook-specific knowledge in `src/providers/owa.js` and `src/content/`. The view only talks to the background
  through messages (`fetchSchedule`, `owaStatus`, `owaUserOptions`, `owaCalendarGroups`, `owaResolvePeople`,
  `owaFindPeople`, `openTeamView`).
- Pure, testable logic goes into `src/lib/`.
- Never use real names or calendar data in tests, fixtures or screenshots.
- Every visible text goes through `t('key')` from `src/lib/i18n.js` (static markup: `data-i18n` / `data-i18n-attr`).
  Add each new key to **both** `en` and `de`; a unit test checks that keys, placeholders and plural forms match.
  The Outlook content script (`src/content/outlook.js`) has its own small `TEXTS` table, because it is not a module.

## Releases

Releases are built by [`.github/workflows/release.yml`](../.github/workflows/release.yml):

- **From GitHub:** *Actions → Release → Run workflow* and enter the new version, for example `0.2.0`. The workflow sets the
  version, commits "Release v0.2.0" to the branch, creates the tag `v0.2.0`, runs the unit tests, builds the zip and
  publishes a GitHub release with generated release notes and install instructions.
- **From your machine:** set the version, commit, then push a tag:

  ```bash
  npm run version:set -- 0.2.0
  git commit -am "Release v0.2.0"
  git tag -a v0.2.0 -m "Release v0.2.0"
  git push && git push origin v0.2.0
  ```

  The workflow refuses to release if the tag and the manifest version differ.

If the branch is protected, allow GitHub Actions to push to it, or use the tag-based way.
