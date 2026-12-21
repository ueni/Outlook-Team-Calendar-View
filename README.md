<p align="center">
  <img src="doc/images/logo.png" width="128" height="128" alt="Outlook Team Calendar View logo">
</p>

<h1 align="center">Outlook Team Calendar View</h1>

<p align="center">
  <b>Who is away when, and what is due? See the absences and milestones of your whole team, or of several teams, on one compact chart, right inside Outlook on the web.</b>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0f6cbd">
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-0f6cbd">
  <img alt="Edge · Chrome · Chromium · Firefox" src="https://img.shields.io/badge/Edge%20%C2%B7%20Chrome%20%C2%B7%20Firefox-supported-00b894">
  <img alt="Created with AI" src="https://img.shields.io/badge/created%20with-AI-f47230">
  <a href="https://github.com/sponsors/ueni"><img alt="Sponsor" src="https://img.shields.io/badge/sponsor-%E2%99%A5-db61a2"></a>
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/goefkjgcmblnhfochcklembodbgnhemj"><img alt="Get it from Microsoft Edge Add-ons" src="https://img.shields.io/badge/Microsoft%20Edge%20Add--ons-Get%20it%20free-0f6cbd?style=for-the-badge&logo=microsoftedge&logoColor=white"></a>
  &nbsp;
  <a href="https://chromewebstore.google.com/detail/knhblonhognmmpfjdkaphpainkbannek"><img alt="Available in the Chrome Web Store" src="https://img.shields.io/badge/Chrome%20Web%20Store-Add%20to%20Chrome-4285f4?style=for-the-badge&logo=googlechrome&logoColor=white"></a>
  &nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/outlook-team-calendar-view/"><img alt="Get the add-on for Firefox" src="https://img.shields.io/badge/Firefox%20Add--ons-Get%20the%20add--on-ff7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white"></a>
</p>

<p align="center">
  Free and open source, built in spare time. If it saves your team time, <a href="https://github.com/sponsors/ueni"><b>♥ sponsor it on GitHub</b></a>.
</p>

<p align="center">
  <img src="doc/images/main-view.png" alt="Team calendar: three teams, three months, absences as bars, staffing heat strip and coloured milestones per team">
</p>

---

## ✨ New: milestones and deliveries

Releases, deliveries, reviews, go-lives: set them **right where you see who is away**. Each team gets its own
milestones, and a dashed line runs through the team's rows, so a holiday clash before a release jumps out at once.

<p align="center"><img src="doc/images/milestone-drag.png" alt="Dragging the milestone 'Release 2.0' from Development onto Project Management"></p>

- **Double-click** a team row to set a milestone on that day. In week view, where you click inside the week picks the day.
- **Drag** it to another day, or **onto another team** to hand it over. The label shows the new date while you drag, and **Esc** cancels.
- **Click** it to rename it, change the date or **pick one of six colours**. The chart previews each colour as you choose.
- **Keyboard:** **← / →** moves it by a day (**Shift**: a week), and **Delete** removes it.

<p align="center"><img src="doc/images/milestone-editor.png" alt="Milestone editor with title, six colours and date"></p>

Also new: **each calendar is loaded only once**, even when a person is in several teams, and nothing is listed twice.
Switching teams on and off quickly is up to 65 % faster.

---

## Why?

Outlook shows one calendar at a time, or a handful side by side, hour by hour. To plan holidays, cover shifts
or a release date, you need the opposite: **many people, many weeks, at a glance**.

Outlook Team Calendar View turns the calendars you can already see in Outlook into a **compressed absence chart**:

- 👥 **Teams as you define them.** Group people your way, or take over calendar groups straight from Outlook.
- 📅 **Weeks to months on one screen.** Rows are people, columns are days or weeks, and absences merge into bars (`5d`, `2w`).
- 🚦 **Staffing at a glance.** A heat strip per team shows how many members are away; **▲** marks days below your minimum staffing.
- ◆ **Milestones and deliveries per team.** Double-click a team row to set one, drag it to another day or team, and give it one of six colours.
- ⚡ **Fast and focused.** One click shows or hides a team. Only the teams you show are loaded, and each calendar only once.
- 🔍 **Real-time filter.** Type a name, team or subject; entry-type chips with counts.
- 🎛️ **Saved views.** For example "Holidays", "All availability" or "Dev team by week", each with its own filters.
- 🌗 **Feels like Outlook.** Fluent 2 design, light and dark mode, and calendar weeks taken from *your* Outlook settings.
- 🌍 **English and German.** It follows your browser language, or you pick one in Settings. The German UI uses Outlook's own terms (*Abwesend*, *KW* …).
- 🔒 **No admin, no app registration.** It uses your signed-in Outlook web session and talks only to Outlook itself.

## Quick start

### 1. Install (1 minute)

Install it from your browser's store. Updates then arrive automatically.

| Browser | Install |
|---|---|
| **Microsoft Edge** | **[Get it from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/goefkjgcmblnhfochcklembodbgnhemj)** |
| **Google Chrome**, Chromium, Brave, Vivaldi | **[Add to Chrome from the Chrome Web Store](https://chromewebstore.google.com/detail/knhblonhognmmpfjdkaphpainkbannek)** |
| **Mozilla Firefox** 140+ | **[Get the add-on from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/outlook-team-calendar-view/)** |

Then open [Outlook on the web](https://outlook.office.com/calendar), sign in, and **reload the tab once**.

<details>
<summary>Install without a store (for example to try an unreleased version)</summary>

1. Download the latest **[release](https://github.com/ueni/Outlook-Team-Calendar-View/releases/latest)** zip and extract it,
   or clone this repository.
2. Open `edge://extensions` or `chrome://extensions`, then switch on **Developer mode**.
3. Click **Load unpacked** and select the extracted (or cloned) folder.
4. Open [Outlook on the web](https://outlook.office.com/calendar), sign in, and **reload the tab once**.

</details>

> The extension starts with **demo data**, so you can look around before connecting anything.

### 2. Open the team view

Click the **Team view** button in Outlook's calendar, or the extension icon → **Open team view**.
It opens as an overlay in your Outlook tab, with no extra browser tabs.

<p align="center"><img src="doc/images/popup.png" alt="Toolbar popup" width="250"></p>

### 3. Connect Outlook and add your team

⚙️ **Settings** → **General** → choose **Outlook on the web**. The connection is checked right away.

Then go to **Teams** → **Import from Outlook**: pick the calendar groups from Outlook's left pane, untick anyone
you don't need, and add them to a new or existing team. Duplicates are merged automatically.

<p align="center"><img src="doc/images/settings-import.png" alt="Import calendar groups from Outlook in three steps"></p>

You can also add people one by one: type a name, and the company directory is searched as you type.

### 4. Read the chart

<p align="center"><img src="doc/images/tooltip.png" alt="Tooltip on a team day below minimum staffing"></p>

- **Bars** are entries: blue *out of office*, orange *busy*, green *working elsewhere*, yellow *tentative*.
- **✉ Automatic replies:** an envelope next to a name means the person's automatic reply is on. Hover it for the
  text and the period; a scheduled period is drawn as a **hatched bar**, so you also see absences nobody put in the calendar.
- The **team row** counts how many people are away per day, darker meaning more. A red **▲** means fewer people than
  the team's *minimum available*.
- Double-click a **team row** to set a milestone or delivery. Drag it to move it, and click it to rename it, recolour it or delete it.
- Hover anything for details. Use the **Teams** row to show or hide teams with one click (double-click: only this team).

<p align="center"><img src="doc/images/team-bar.png" alt="Team bar: Quality Assurance hidden"></p>

➡️ The **[user guide](doc/user-guide.md)** covers every feature in detail.

## More pictures

| Weeks, 6 months | Dark mode |
|---|---|
| <img src="doc/images/weeks-6-months.png" alt="Weekly columns over six months"> | <img src="doc/images/dark-mode.png" alt="Dark mode"> |
| **Teams settings** | **Saved views** |
| <img src="doc/images/settings-teams.png" alt="Teams settings with directory search"> | <img src="doc/images/settings-views.png" alt="View settings"> |
| **Milestones: drag & drop** | **Milestones: title, colour, date** |
| <img src="doc/images/milestone-drag.png" alt="Dragging a milestone to another team"> | <img src="doc/images/milestone-editor.png" alt="Milestone editor"> |
| **Automatic replies** | |
| <img src="doc/images/auto-reply.png" alt="Automatic reply: icon, hatched period and text"> | |
| **Deutsch** | **Language setting** |
| <img src="doc/images/main-view-de.png" alt="Team calendar in German"> | <img src="doc/images/settings-language-de.png" alt="Language setting"> |

## Privacy

The extension sees **exactly what Outlook already shows you**: free/busy and out-of-office for colleagues in your
organisation, subjects only where people share details with you, and the automatic replies (out-of-office messages)
Outlook shows you when you write to someone. Private entries never show a subject.

- Calendar data and automatic replies are kept in memory only. Your configuration (teams, people, views) stays in the browser's local extension storage.
- Your Outlook sign-in is never stored or sent anywhere; requests are made from inside your own Outlook tab.
- It sends no telemetry and loads no remote code.

Details: [how it works](doc/how-it-works.md).

## Documentation

| | |
|---|---|
| 📘 [User guide](doc/user-guide.md) | Chart, milestones, team bar, filters, views, settings, backup |
| ⚙️ [How it works](doc/how-it-works.md) | Architecture, Outlook interfaces, privacy and security |
| 🛠️ [Development](doc/development.md) | Project layout, build, tests, screenshots, icons |

## Support the project

Outlook Team Calendar View is free and open source, and it is built in spare time. If it saves you or your team time
when planning holidays and releases, you can support its development:

- ♥ **[Sponsor on GitHub](https://github.com/sponsors/ueni)**, once or monthly (also linked in the extension: toolbar popup and Settings → General)
- ★ **Leave a rating** in the [Edge Add-ons store](https://microsoftedge.microsoft.com/addons/detail/goefkjgcmblnhfochcklembodbgnhemj), the [Chrome Web Store](https://chromewebstore.google.com/detail/knhblonhognmmpfjdkaphpainkbannek) or [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/outlook-team-calendar-view/): good ratings are how colleagues find it
- ⭐ **Star the repository**, so more people find it
- 🐞 **[Report bugs or suggest ideas](https://github.com/ueni/Outlook-Team-Calendar-View/issues)**

### Using it in your company?

If your team plans holidays and releases with Team Calendar View, please consider a **company sponsorship**
on [GitHub Sponsors](https://github.com/sponsors/ueni). It keeps the extension maintained as Outlook changes,
and company sponsors get their logo listed here. GitHub Sponsors can issue invoices for your accounting.

Thank you!

## Author & license

Created by **Nico Ueberfeldt**. Released under the [MIT License](LICENSE).

> 🤖 **Created with AI.** This extension, including its code, tests, logo and documentation, was built with the help of
> an AI assistant (Claude by Anthropic), directed, reviewed and tested by the author.

*Outlook and Microsoft 365 are trademarks of Microsoft Corporation. This is an independent project and is not
affiliated with, endorsed by or supported by Microsoft.*
