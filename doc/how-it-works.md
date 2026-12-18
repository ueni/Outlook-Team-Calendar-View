# How it works

<img src="images/logo.png" width="72" align="right" alt="">

Outlook Team Calendar View is a Manifest V3 browser extension for Microsoft Edge, Google Chrome and Chromium (116+)
and Mozilla Firefox (140+). Both packages are built from the same source; see [Firefox](#firefox) below.
It needs **no Entra ID / Azure app registration** and no admin consent. Instead it uses Outlook on the web the way
Outlook itself does: from inside your signed-in Outlook tab.

## Architecture

```
┌──────────────── Outlook tab (outlook.office.com / outlook.cloud.microsoft) ────────────────┐
│  owa-bridge.js  (page / MAIN world)          outlook.js  (content script, isolated world)  │
│  · notes the auth headers Outlook sends   ◄──►  · relays messages                          │
│    to /owa/service.svc (in memory only)         · reads the calendar pane (calendar groups)│
│  · runs service.svc calls on request            · "Team view" button + overlay (iframe)    │
└───────────────────────────────────▲────────────────────────────────────────────────────────┘
                                    │ chrome.tabs.sendMessage
┌───────────────────────────────────┴───────────┐        ┌───────────────────────────────────┐
│ background.js (service worker)                │ ◄────► │ teamview.html  (+ settings.js)    │
│ · finds the Outlook tab                       │ runtime│ · chart / table, team bar, filters│
│ · splits requests (≤ 42 days, ≤ 20 people)    │ message│ · settings panel                  │
│ · demo data provider · opens the view in place│        │ · config in chrome.storage.local  │
└───────────────────────────────────────────────┘        └───────────────────────────────────┘
```

Pure logic lives in `src/lib/` (dates and week numbering, filtering, aggregation, columns, merged bars), so it is
unit-tested without a browser.

## People, teams and calendars

People are stored once per mailbox (email address, case-insensitive); teams only hold references
(`memberIds`) to them. Someone in several teams is one person with one calendar, and a configuration that
contains the same mailbox twice is merged when it is read.

The team view loads only the calendars of the shown teams, each once per date range. A refresh while
calendars are still loading waits for them instead of requesting them again, so the table and CSV export
never list an entry twice. A new date range, another data source or *Reload* starts over.

## Outlook interfaces used

All calls go to Outlook's own web service, `POST /owa/service.svc?action=…`, with the same headers Outlook uses:

| Action | Used for |
|---|---|
| `GetUserAvailabilityInternal` | Free/busy and out-of-office entries of up to 20 people per call, up to 42 days per call (the scheduling-assistant service). The body is wrapped as `{ request: { Header, Body } }`. |
| `GetCalendarFolders` | Calendar groups and shared calendars, with owner email addresses, for the import |
| `FindPeople` | Directory search when adding people, and email lookup for imported names |
| `GetOwaUserConfiguration` | Your first day of the week, week-numbering rule and work days, and your own address (sender for `GetMailTips`) |
| `GetMailTips` | Automatic replies of up to 20 people per call (`MailTipsRequested: OutOfOfficeMessage`), as Outlook shows them when you write to someone. Each mailbox is asked once per load, independent of the date range. The answer carries the EWS `<m:MailTips>` XML in `MessageText`: `OutOfOffice/ReplyBody/Message` (escaped HTML) and, when scheduled, `Duration/StartTime`/`EndTime` (UTC). |

Some calendar groups (for example *Team: …* groups) exist only in Outlook's calendar pane, so the import also reads the
pane's DOM (`li[aria-label="<group>"] [role=option]`) and merges both sources by name.

These are **internal Outlook interfaces**. They were verified against Outlook on the web in December 2026. If
Microsoft changes them, `src/providers/owa.js` and `scrapeCalendarPane` in `src/content/outlook.js` are the places to adapt.

## Privacy and security

- **Same visibility as Outlook.** Free/busy and out-of-office for people in your organisation; subjects only
  where colleagues share details with you; private entries never show subjects.
- **No credentials stored.** The bridge script notes the request headers Outlook itself sends (for example the
  authorization and canary headers) in a variable inside the Outlook page, and uses them only for calls from that page.
  They are never written to storage and never leave the tab.
- **Local configuration only.** Teams, people (name and email) and views are kept in `chrome.storage.local`. Calendar
  data is held in memory while the view is open.
- **No telemetry, no third-party servers, no remote code.** The Fluent UI library is bundled locally
  (`src/vendor/fluent.js`), as Manifest V3 requires.
- **Minimal permissions**: `storage`, `scripting` (to attach the updated script to Outlook tabs that are already open
  after an update, so no reload is needed) and host access to the three Outlook web domains.

## Calendar weeks

Week columns follow your Outlook settings: the first day of the week (0–6), the week-numbering rule
(*week with January 1*, *first 4-day week* (ISO 8601) or *first full week*) and the work days (a bitmask, used for
"non-work days"). With *Same as my Outlook calendar* switched on, they are read from `GetOwaUserConfiguration` each
time the view opens.

## Opening without extra tabs

`openTeamView` in the background script:

1. If an Outlook tab exists, focus it and show the overlay (with settings, if requested).
2. Otherwise focus an existing team-view tab, found via `chrome.runtime.getContexts` (Firefox: the open team-view pages
   answer a `teamViewTab` message), so no `tabs` permission is needed.
3. Only if neither exists, open a new tab.

## Firefox

`npm run pack` builds two zips from the same files. The Firefox one gets its manifest from
[`tools/firefox-manifest.mjs`](../tools/firefox-manifest.mjs):

| Chrome / Edge | Firefox |
|---|---|
| `background.service_worker` (module) | `background.scripts` (module): Firefox has no extension service workers |
| `options_page` | `options_ui` with `open_in_tab` |
| `minimum_chrome_version: 116` | `browser_specific_settings.gecko`: id `outlook-team-calendar-view@ueni`, `strict_min_version: 140.0` |
| – | `data_collection_permissions: none`: nothing is sent to the author or third parties |

The code is the same: Firefox accepts the `chrome.*` namespace. Two differences are handled at runtime:

- **No `runtime.getContexts`:** the background asks open team-view pages for their tab id instead.
- **Site access can be switched off** by the user in Firefox. The team view and the popup then show
  **Allow access to Outlook**, which requests the host permissions again (`src/lib/access.js`).

Tests: `npm run test:firefox` installs the Firefox zip as a temporary add-on through geckodriver and checks popup, team
view, settings, the background script and tab reuse. `npx web-ext lint -s <unpacked folder>` runs Mozilla's add-on
linter.
