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
- Readability: month lines, alternating week bands, zebra rows, week numbers (KW) and a today marker.
- Weeks follow **your Outlook settings** (first day of week, week numbering rule, work days), read automatically
  from Outlook, or set manually under Settings → General.
- Real-time quick filter (people, groups or entry subjects, with highlight), status chips with counts,
  group selection in the main view.
- Fluent 2 UI (Fluent UI Web Components, the design system Outlook uses), light / dark / auto theme.
- Density S/M/L, table view, CSV export, config import/export (share groups with colleagues).
- "Team view" button inside Outlook's calendar (overlay), or open it as a full tab from the toolbar icon.
- **Team bar** above the chart: one click shows/hides a team, double-click (or Alt+click) shows only that team,
  *Show all* brings everything back. Only the shown teams' calendars are fetched; showing a team again within the
  same period is instant (already loaded). The choice is saved in the current view.
- **Settings as a panel inside the view** (also inside the Outlook overlay) – no extra tabs:
  - *Teams*: pick a team, add people by typing a name (company directory search) or pasting addresses, remove with ×,
    minimum staffing. **Import from Outlook**: choose calendar groups from Outlook's left pane (e.g. `Team: WEBER Johann`),
    entries are merged/de-duplicated, pick people, add to a new or existing team. Missing email addresses are
    resolved via Outlook's directory lookup (`FindPeople`).
  - *Views* (saved filters): teams, entry types, entry rules, layout; rarely used options under *Advanced*.
  - *General*: data source with live connection check, calendar weeks, theme. *Backup*: export/import/reset.
- **Opening never spawns extra tabs**: the toolbar button switches to your Outlook tab and opens the overlay there;
  without Outlook it focuses an existing team-view tab and only opens one if none exists.

## Install (developer mode)

1. `edge://extensions` or `chrome://extensions` → enable **Developer mode**.
2. **Load unpacked** → select this folder.
3. Open Outlook on the web (`https://outlook.office.com/calendar`), sign in, **reload the tab once**.
4. Extension icon → **Settings** → *General*: choose **Outlook on the web** (the connection is checked right there).
5. *Teams* → **Import from Outlook** to take over your calendar groups, or add people by name.
6. Adjust minimum staffing per team and the views.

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
| `src/providers/owa.js` | `GetUserAvailabilityInternal` (body wrapped as `{request: …}`), `GetCalendarFolders`, `FindPeople`; parsing + merging |
| `src/teamview/settings.js` | settings drawer (teams, import, views, general, backup) |
| `src/options/` | forwards the browser's "Extension options" entry to the settings drawer |
| `src/lib/engine.js` | pure logic: filters, per-day aggregation, columns, merged runs, group aggregates |
| `src/teamview/` | chart UI + settings · `src/popup/` toolbar popup |

Verified against Outlook on the web (`outlook.cloud.microsoft`, Dec 2026): availability, calendar folders,
people lookup and the calendar-pane DOM (`li[aria-label=<group>] [role=option]`). These are internal Outlook
interfaces; if Microsoft changes them, `src/providers/owa.js` / `scrapeCalendarPane` in `src/content/outlook.js` are the places to adapt.

## Build

`src/vendor/fluent.js` is a committed, locally bundled copy of Fluent UI Web Components + tokens
(MV3 extensions must not load remote code). Rebuild it after updating the packages: `npm run build:vendor`.

## Tests

```bash
npm install
npm test            # unit tests (node --test) + e2e in installed Chromium (puppeteer-core)
HEADFUL=1 npm run test:e2e   # watch it
CHROME_PATH=/usr/bin/microsoft-edge npm run test:e2e
```

The e2e test loads the unpacked extension, checks the chart, the settings and the full Outlook-session path
against a mocked `outlook.office.com`. Screenshots land in `test-output/`.
