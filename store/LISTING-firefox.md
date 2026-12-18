# Firefox Add-ons (addons.mozilla.org) listing – copy & paste

Developer Hub: https://addons.mozilla.org/developers/ → **Submit a New Add-on** → *On this site*.

Package: `dist/outlook-team-calendar-view-v<version>-firefox.zip` (`npm run pack`, or the `-firefox.zip` from the
GitHub release). Images: `store/images/` (the same screenshots as for the other stores).

---

## Upload

- **Compatible platforms:** Firefox only (**not** Firefox for Android – Outlook on the web is a desktop page).
- **Source code:** *Yes* – `src/vendor/fluent.js` is a generated (esbuild) bundle. Upload the source archive
  (see "Source code submission" below).

## Describe add-on

**Name:** Outlook Team Calendar View

**Add-on URL:** `outlook-team-calendar-view`

**Summary (max 250 characters):**
```
Who is away when, and what is due? See the absences, automatic replies and milestones of your whole team on one compact chart, right inside Outlook on the web. No admin or app registration needed.
```

**Summary (Deutsch):**
```
Wer ist wann weg, und was steht an? Abwesenheiten, automatische Antworten und Meilensteine Ihres ganzen Teams in einem kompakten Diagramm, direkt in Outlook im Web. Kein Admin, keine App-Registrierung nötig.
```

**Description (English):**
```
Who is away when, and what is due? See the absences and milestones of your whole team, or of several teams, on one compact chart, right inside Outlook on the web.

Outlook shows one calendar at a time, hour by hour. To plan holidays, cover shifts or pick a release date you need the opposite: many people, many weeks, at a glance. Team Calendar View turns the calendars you can already see in Outlook into a compressed absence chart.

★ Teams as you define them
Group people your way, or take over calendar groups straight from Outlook's calendar pane ("Team: …", shared calendars) in three clicks. Duplicates are merged, missing email addresses are looked up in your company directory.

★ Weeks to months on one screen
Rows are people, columns are days or calendar weeks. Consecutive absence days merge into one bar (5d, 2w). Month lines, alternating week bands and a today marker keep it readable.

★ Staffing at a glance
A heat strip per team shows how many members are away each day. Set a minimum per team and days below it are flagged with a red ▲.

★ Milestones and deliveries
Set releases, deliveries or reviews right on the team rows: double-click to add, drag to another day or onto another team, click to rename and pick one of six colours. A line through the team's rows shows at once who is away around the date.

★ Automatic replies included
See whose out-of-office reply is on, read it with one hover, and spot absences nobody put in the calendar: a scheduled reply is drawn as a hatched bar.

★ Fast and focused
One click shows or hides a team, double-click shows only that team. Only the teams you show are loaded, and each calendar only once.

★ Filters and saved views
Real-time quick filter for people, teams and subjects; entry types (out of office, busy, working elsewhere, tentative, automatic reply); minimum length; subject keywords. Save combinations as views such as "Holidays" or "Dev team by week".

★ Feels like Outlook
Fluent 2 design, light and dark mode, calendar weeks taken from your own Outlook settings (first day of week, week numbering, work days). English and German.

★ No admin, no app registration
Works with your signed-in Outlook on the web session; no Entra ID / Azure app or admin consent needed.

PRIVACY
The extension sees exactly what Outlook already shows you: free/busy, out-of-office and automatic replies of colleagues, subjects only where they share details with you. Your configuration stays in your browser, calendar data is kept in memory only, and nothing is sent to the author or any third party. No tracking, no remote code.

Works with Outlook on the web (outlook.office.com, outlook.office365.com, outlook.cloud.microsoft).
Open source (MIT): https://github.com/ueni/Outlook-Team-Calendar-View
Free, built in spare time. If it saves your team time, support it: https://github.com/sponsors/ueni

Outlook and Microsoft 365 are trademarks of Microsoft Corporation. This is an independent project, not affiliated with or endorsed by Microsoft.
```

**Description (Deutsch):**
```
Wer ist wann weg, und was steht an? Sehen Sie Abwesenheiten und Meilensteine Ihres ganzen Teams oder mehrerer Teams in einem kompakten Diagramm, direkt in Outlook im Web.

Outlook zeigt einen Kalender nach dem anderen, Stunde für Stunde. Für Urlaubsplanung, Vertretungen oder einen Release-Termin brauchen Sie das Gegenteil: viele Personen, viele Wochen, auf einen Blick. Team Calendar View macht aus den Kalendern, die Sie in Outlook ohnehin sehen, ein kompaktes Abwesenheitsdiagramm.

★ Teams nach Ihren Vorstellungen
Gruppieren Sie Personen selbst oder übernehmen Sie Kalendergruppen direkt aus dem Kalenderbereich von Outlook („Team: …“, freigegebene Kalender) mit drei Klicks. Doppelte Einträge werden zusammengeführt, fehlende E-Mail-Adressen im Firmenverzeichnis gesucht.

★ Wochen bis Monate auf einem Bildschirm
Zeilen sind Personen, Spalten sind Tage oder Kalenderwochen. Aufeinanderfolgende Abwesenheitstage werden zu einem Balken (5T, 2W). Monatslinien, abwechselnde Wochenbänder und eine Heute-Markierung sorgen für Übersicht.

★ Besetzung auf einen Blick
Ein Farbstreifen pro Team zeigt, wie viele Mitglieder an jedem Tag fehlen. Legen Sie ein Minimum pro Team fest – Tage darunter werden mit einem roten ▲ markiert.

★ Meilensteine und Lieferungen
Setzen Sie Releases, Lieferungen oder Reviews direkt in die Teamzeilen: Doppelklick zum Anlegen, Ziehen auf einen anderen Tag oder zu einem anderen Team, Klicken zum Umbenennen und für eine von sechs Farben. Eine Linie durch die Zeilen des Teams zeigt sofort, wer um diesen Termin herum fehlt.

★ Automatische Antworten inklusive
Sehen Sie, wessen Abwesenheitsnotiz aktiv ist, lesen Sie sie per Mausberührung und erkennen Sie Abwesenheiten, die niemand in den Kalender eingetragen hat: Eine geplante Antwort erscheint als schraffierter Balken.

★ Schnell und fokussiert
Ein Klick blendet ein Team ein oder aus, ein Doppelklick zeigt nur dieses Team. Es werden nur die angezeigten Teams geladen, jeder Kalender nur einmal.

★ Filter und gespeicherte Ansichten
Schnellfilter in Echtzeit für Personen, Teams und Betreff; Eintragsarten (abwesend, gebucht, an anderem Ort tätig, mit Vorbehalt, automatische Antwort); Mindestdauer; Betreff-Stichwörter. Speichern Sie Kombinationen als Ansichten wie „Urlaub“ oder „Entwicklung nach Wochen“.

★ Wie Outlook
Fluent-2-Design, heller und dunkler Modus, Kalenderwochen aus Ihren eigenen Outlook-Einstellungen (Wochenbeginn, Wochennummerierung, Arbeitstage). Deutsch und Englisch.

★ Kein Admin, keine App-Registrierung
Funktioniert mit Ihrer angemeldeten Outlook-im-Web-Sitzung; keine Entra-ID-/Azure-App und keine Administratorzustimmung nötig.

DATENSCHUTZ
Die Erweiterung sieht genau das, was Outlook Ihnen ohnehin zeigt: frei/gebucht, Abwesenheiten und automatische Antworten von Kolleginnen und Kollegen, Betreffzeilen nur, wenn diese Details freigeben. Ihre Konfiguration bleibt in Ihrem Browser, Kalenderdaten nur im Arbeitsspeicher, und es wird nichts an den Autor oder Dritte gesendet. Kein Tracking, kein nachgeladener Code.

Funktioniert mit Outlook im Web (outlook.office.com, outlook.office365.com, outlook.cloud.microsoft).
Open Source (MIT): https://github.com/ueni/Outlook-Team-Calendar-View
Kostenlos, in der Freizeit entwickelt. Wenn es Ihrem Team Zeit spart, unterstützen Sie es: https://github.com/sponsors/ueni

Outlook und Microsoft 365 sind Marken der Microsoft Corporation. Dies ist ein unabhängiges Projekt, nicht mit Microsoft verbunden oder von Microsoft unterstützt.
```

**Categories:** Social & Communication; Other

**Tags:** calendar, outlook, office 365, productivity, team

**Support email:** leave empty · **Support website:** https://github.com/ueni/Outlook-Team-Calendar-View/issues

**Homepage:** https://github.com/ueni/Outlook-Team-Calendar-View

**License:** MIT License

**Privacy policy:** *This add-on has a privacy policy* → paste the text of [`PRIVACY.md`](../PRIVACY.md)
(AMO wants the text itself, not a link).

**Data collection** (declared in the manifest as `data_collection_permissions: none`): the extension sends nothing to
the author or any third party. Calendar requests go only to Outlook on the web, the service the user is signed in to.

## Notes to reviewer

```
How to test without a Microsoft 365 account:
1. Install the add-on and click its toolbar button → "Open team view". It starts with demo data (fictional people), so every feature can be tried: teams, filters, weeks/days, milestones (double-click a team row), settings.
2. With a Microsoft 365 work account, open https://outlook.office.com/calendar, sign in and click "Team view" in the Outlook calendar. Calendar data is requested through the user's own Outlook on the web session (same-origin requests to /owa/service.svc: GetUserAvailability, GetMailTips, FindPeople, GetOwaUserConfiguration). Nothing is sent anywhere else.

Why the permissions:
- storage: the user's configuration (teams, names and email addresses, views, milestones).
- scripting: after install/update, attaches the content script to Outlook tabs that are already open.
- host permissions (outlook.office.com, outlook.office365.com, outlook.cloud.microsoft): the "Team view" button in Outlook and the calendar requests through the signed-in session.

innerHTML warnings: all dynamic values are escaped with esc() (src/teamview/*.js) before they are put into HTML.

Source code: src/vendor/fluent.js is the only generated file (Fluent UI Web Components, MIT, Microsoft, bundled with esbuild). Build steps are in the source archive's README-BUILD.md. All other files are the original, unminified source.
```

## Source code submission

Create the archive from the release tag (no build output, no node_modules):

```
git archive --format=zip -o outlook-team-calendar-view-v<version>-source.zip v<version>
```

Build instructions for the reviewer (also in [`README-BUILD.md`](../README-BUILD.md) inside the archive):

```
Requirements: Node.js 22, npm 10+, zip/unzip (Linux or macOS).
1. npm ci
2. npm run build:vendor   → regenerates src/vendor/fluent.js (byte-identical to the shipped file)
3. npm run pack           → dist/outlook-team-calendar-view-v<version>-firefox.zip
```
