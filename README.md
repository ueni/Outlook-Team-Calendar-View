# Outlook Team Calendar View (Edge / Chrome / Chromium extension)

Compressed team calendar for **Outlook on the web**: absences/holidays (and optionally
busy / working elsewhere / tentative) of many people on one chart, grouped by your own
group definitions, with switchable **filter profiles**.

- **No app registration needed**: data comes from your logged-in Outlook web session,
  through the same availability service the Outlook scheduling assistant uses.
- Rows = people, grouped; columns = days or weeks; consecutive absence days merge into one bar (`5d`, `2w`).
- Group header row = heat strip of how many members are absent per day/week; ▲ marks days where fewer
  than the group's *minimum available* are present.
- Filter profiles: groups, entry types, minimum length, subject include/exclude keywords,
  working-day hours (half-day detection), days/weeks, range, weekends, "only people with entries".
- Density S/M/L, people search, table view, CSV export, config import/export (share groups with colleagues).
- "Team view" button inside Outlook's calendar (overlay), or open it as a full tab from the toolbar icon.

## Install (developer mode)

1. `edge://extensions` or `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select this folder.
3. Open Outlook on the web (`https://outlook.office.com/calendar`), sign in, **reload the tab once**.
4. Extension icon → **Settings** → *Data source*: choose **Outlook on the web** → *Check Outlook connection*.
5. Add people (paste from an Outlook To-line works), create groups, adjust profiles.

The extension starts with **demo data** so you can try it without an account.

## What can be seen

Exactly what Outlook's scheduling assistant shows you: free/busy and out-of-office for everyone in
your organization; subjects only where colleagues share calendar details with you. Private
entries never show subjects. The extension stores only your configuration (people, groups,
profiles) in `chrome.storage.local`. Calendar data stays in memory, and the captured Outlook
session headers stay inside the Outlook page.

## How it works

| File | Role |
|---|---|
| `src/content/owa-bridge.js` | MAIN-world script in the Outlook page: remembers the auth headers Outlook sends to `/owa/service.svc`, runs availability calls on request |
| `src/content/outlook.js` | isolated content script: relays messages, adds the *Team view* button + overlay |
| `src/background.js` | finds the Outlook tab, splits requests (≤ 42 days, ≤ 20 people per call), demo provider |
| `src/providers/owa.js` | builds `GetUserAvailabilityInternal` requests, parses responses |
| `src/lib/engine.js` | pure logic: filters, per-day aggregation, columns, merged runs, group aggregates |
| `src/teamview/` | chart UI · `src/options/` settings · `src/popup/` toolbar popup |

## Tests

```bash
npm install
npm test            # unit tests (node --test) + e2e in installed Chromium (puppeteer-core)
HEADFUL=1 npm run test:e2e   # watch it
CHROME_PATH=/usr/bin/microsoft-edge npm run test:e2e
```

The e2e test loads the unpacked extension, checks the chart, the settings and the full Outlook-session path
against a mocked `outlook.office.com`. Screenshots land in `test-output/`.
