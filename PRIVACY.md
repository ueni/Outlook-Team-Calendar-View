# Privacy policy – Outlook Team Calendar View

*Last updated: December 18, 2026*

Outlook Team Calendar View ("the extension") is a browser extension for Microsoft Edge, Google Chrome, Chromium and Mozilla Firefox
that shows the absences of colleagues as a compact chart inside Outlook on the web.

## What the extension accesses

- **Calendar availability in Outlook on the web.** When you open the team view, the extension asks Outlook on the
  web, from inside your own signed-in Outlook tab, for the free/busy and out-of-office information of the people
  you configured. It sees exactly what Outlook shows you; subjects only where colleagues share details with you.
- **Automatic replies (out-of-office messages)** of the people you configured, read from Outlook on the web the same
  way Outlook shows them when you write to someone (Outlook's "MailTips"): the reply text and, if scheduled, its
  period. Only replies that are currently switched on are visible.
- **Names and email addresses** of the people you add to your teams (typed in, pasted, found in your company directory
  via Outlook, or taken over from your Outlook calendar groups).
- **Outlook settings** needed for the chart: first day of the week, week numbering and work days.

## What is stored, and where

- Your configuration (teams, people's names and email addresses, saved views, language and theme) is stored **only
  in your browser** (`chrome.storage.local`).
- Calendar data and automatic replies are kept **in memory only** while the view is open and are not stored.
- Two small local notes, also only in your browser: the date of first use and on how many days the team view was
  opened (so the "Support the project" line is shown once, after a few weeks, and never again after you answer),
  and the version you updated to (for the one-time "What's new" note). They are never sent anywhere.
- The extension does **not** store your Outlook sign-in. Request headers Outlook itself uses are only held in memory
  inside your Outlook tab and are used solely for requests from that tab to Outlook.

## What is shared

**Nothing.** The extension has no server. It sends no data to the author or to any third party, contains no
analytics or telemetry, and loads no remote code. The only network requests are those to Outlook on the web
(Microsoft), the same service you are already signed in to. Exported configuration files are created only when
you click *Export*, and stay where you save them.

## Your control

- Remove people or teams at any time in the settings; *Reset to demo* deletes your configuration.
- Uninstalling the extension deletes all of its stored data.

## Contact

Questions or requests: please open an issue at
<https://github.com/ueni/Outlook-Team-Calendar-View/issues>.

---

## Datenschutzerklärung (Deutsch, Kurzfassung)

Die Erweiterung liest Verfügbarkeiten (frei/gebucht, abwesend) der von Ihnen konfigurierten Personen aus Ihrem
angemeldeten Outlook-im-Web-Tab, also genau das, was Outlook Ihnen ohnehin zeigt. Ihre Konfiguration (Teams, Namen,
E-Mail-Adressen, Ansichten) wird **nur lokal in Ihrem Browser** gespeichert, Kalenderdaten nur im Arbeitsspeicher.
Es werden **keine Daten** an den Autor oder Dritte übertragen, es gibt keine Analyse/Telemetrie und keinen
nachgeladenen Code. Ihre Outlook-Anmeldung wird nicht gespeichert. Beim Deinstallieren werden alle gespeicherten Daten
gelöscht. Kontakt: <https://github.com/ueni/Outlook-Team-Calendar-View/issues>.

*Outlook and Microsoft 365 are trademarks of Microsoft Corporation. This project is not affiliated with Microsoft.*
