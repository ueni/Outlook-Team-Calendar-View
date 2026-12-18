# User guide

<img src="images/logo.png" width="72" align="right" alt="">

Contents: [Opening](#opening-the-team-view) · [The chart](#the-chart) · [Team bar](#team-bar) · [Filtering](#filtering) ·
[Navigation & layout](#navigation-and-layout) · [Settings](#settings) · [Tips](#tips--troubleshooting)

---

## Opening the team view

| Where | How |
|---|---|
| Outlook calendar | The blue **Team view** button (bottom right) opens the view as an overlay on top of Outlook. |
| Toolbar | Extension icon → **Open team view**. If an Outlook tab is open, the browser switches to it and opens the overlay. Otherwise an existing team-view tab is reused, and a new tab opens only if there is none. |
| Settings | Extension icon → **Settings**, or ⚙️ in the view. Settings open as a panel inside the view. |

<img src="images/popup.png" width="250" alt="Toolbar popup">

## The chart

![Main view](images/main-view.png)

- **Rows** are people, grouped by team. Click a team's name to collapse or expand it.
- **Columns** are days, or weeks in weekly mode. Month starts get a strong line, weeks alternate in a light band, and
  today is marked in red. Week numbers follow your Outlook settings (see [Calendar weeks](#general)).
- **Bars** are entries. Consecutive full days merge into one bar labelled with its length (`5d`, `2w`); a short bar
  means a partial day.

  | Colour | Entry type |
  |---|---|
  | Blue | Out of office |
  | Orange | Busy |
  | Green | Working elsewhere |
  | Yellow | Tentative |
  | Hatched, slate outline | Automatic reply (see below) |

- **The team row** is a heat strip showing how many members are away on that day, darker meaning more. In weekly mode
  it shows the average per day. A red **▲** marks days where fewer people are available than the team's *minimum
  available*.
- **Hover** anything for details: who is away, the subject (when shared with you), times, and team availability.

![Tooltip](images/tooltip.png)

The **table** button switches to a list of the filtered entries (name, type, start, end, days, subject). **⤓** exports that list as CSV.

## Automatic replies

![Automatic reply](images/auto-reply.png)

The chart also shows the **automatic replies** (out-of-office messages) of your colleagues, the same ones Outlook shows
you when you write to someone.

- An **envelope** next to a name means that person's automatic reply is on. **Hover** it to read the reply and see
  its period, or *no end date* when it was switched on by hand.
- When the reply is **scheduled**, its period is drawn as a **hatched bar**. Calendar entries win on the same day,
  so the hatching only shows on days the calendar doesn't cover: someone who forgot a calendar entry, or who is away
  longer than the calendar says. The team row counts those days as away too.
- The **Automatic reply** chip shows or hides the hatched bars, like the other entry types. The envelope stays, because
  it describes the person, not a day. New views and the holiday view include automatic replies. For a view you saved
  earlier, click the chip once to add them.
- Exchange reports an automatic reply only **while it is on**. A reply scheduled for next month appears once it
  starts. Replies are read when the view loads and again with **Refresh**.

## Milestones and deliveries

Each team can have milestones, for example a release, a delivery, a sprint review or a go-live. They sit in their own
lane at the top of the team row, and a dashed line runs through the team's people, so you see at once who is
away around that date.

![Milestones on the team rows](images/main-view.png)

| Gesture | Effect |
|---|---|
| **Double-click** in a team row | New milestone on the day under the pointer (in week columns, the position inside the week picks the day); the editor opens for the title |
| **Drag** a milestone left / right | Moves it to another day; the label shows the new date while dragging, and the chart scrolls at its edges |
| **Drag** it onto another team's row | Hands it over to that team |
| **Esc** while dragging | Cancels the move |
| **Click** a milestone | Opens the editor: title, colour, date, delete |
| **← / →** on a focused milestone | One day earlier / later (**Shift**: one week) |
| **Delete** on a focused milestone | Removes it |

![Dragging a milestone onto another team](images/milestone-drag.png)

**Colours.** Pick one of six colours in the editor: berry, red, orange, green, teal or purple. The chart shows each
choice right away, **Done** (or **Enter**) keeps it, and **Esc** goes back. Each colour has its own shade in dark
mode. Blue is not offered, because it is the colour of absences.

![Milestone editor](images/milestone-editor.png)

When milestones lie close together, their labels are shortened, and the full title is shown on hover. Milestones are
saved with the team, so they are part of the configuration backup (*Export*).

## Team bar

![Team bar](images/team-bar.png)

The **Teams** row lists all your teams:

- **Click** a team to show or hide it.
- **Double-click** (or **Alt+click**) to show *only* that team.
- **Show all** brings every team back.

Only the calendars of teams you show are loaded, so hiding big teams you don't need right now makes loading faster.
Showing a team again within the same period is instant. The selection is saved in the current view.

## Filtering

![Quick filter](images/quick-filter.png)

- **Quick filter** (Ctrl+F): type a name, team or subject; the chart updates with every keystroke and matches are
  highlighted. Matching a person or team shows all their entries, while matching a subject shows only those entries.
- **Entry-type chips**: switch out-of-office, busy, working elsewhere or tentative on or off; the number shows how many
  entries of that type are in range.
- **Non-work days**: show or hide weekends and other non-work days.
- **Only with entries**: hide people who have nothing in the period.

## Navigation and layout

| Control | Effect |
|---|---|
| ‹ **Today** › | Step back or forward by half the range, or jump back to the current week |
| Date field | Start at any week |
| Range | 2 weeks … 12 months |
| **Days / Weeks** | Column per day or per calendar week |
| **S / M / L** | Density (row height and column width) |
| **Chart / Table** | Switch representation |
| ↻ | Reload calendar data |
| ◐ | Theme: auto → light → dark |

![Weeks over 6 months](images/weeks-6-months.png)

![Dark mode](images/dark-mode.png)

The **view** selector (top left) switches between saved views, for example *Holidays / absences* and *All availability*.

## Settings

Settings open as a panel on the right and are saved as you type. Press **Esc** or click × to close.

### Teams

![Teams](images/settings-teams.png)

- Pick a team on the left; rename it by clicking its name.
- **Minimum available**: below this number of available members, days get the red ▲. Set it to 0 to switch it off.
- **Add people**: type a name and the company directory is searched (with Outlook connected), or type
  `Name <email>`. **Paste a list of addresses…** accepts whole Outlook To-lines.
- **×** removes someone from the team. People who no longer belong to any team are removed entirely.
- **New team** creates an empty team; **Delete team** removes it, while its members stay in their other teams.

#### Import from Outlook

![Import](images/settings-import.png)

1. **Choose Outlook groups**: the calendar groups from Outlook's left calendar pane (for example *Team: …*,
   *People calendars*). Select one or more.
2. **Choose people**: entries from all selected groups, with duplicates merged. Filter, tick or untick.
3. **Add to team**: a new team (named after the group) or an existing one, then click **Import**.

Missing email addresses are looked up in the company directory. Tip: keep Outlook's calendar page open and the
groups expanded there, so "Team: …" groups are found as well.

### Views

![Views](images/settings-views.png)

A view is a saved set of filters and layout:

- **What to show**: teams (none selected means all) and entry types.
- **Entries**: minimum length in hours (default **10 h**, so only whole days count and half days or appointments are left out),
  and "subject contains" /
  "subject does not contain" keywords (comma-separated).
- **Layout**: days or weeks, range, start offset in weeks from this week, non-work days, only people with entries.
- **Advanced**: working hours (used to detect half days), and how entries without a visible subject are treated.

Use **Show this view** to make it the active view in the chart; **Duplicate** and **Delete** manage the list.

### General

![General](images/settings-general.png)

- **Calendar data**: *Outlook on the web* (your signed-in Outlook tab; the connection is checked here) or *Demo data*.
- **Calendar weeks**: *Same as my Outlook calendar* reads the first day of the week, the week-numbering rule and
  your work days from Outlook. Switch it off to set them manually.
- **Appearance**:
  - **Language**: *Auto (browser)* follows your browser language (German for `de-*`, otherwise English), or choose
    **English** or **Deutsch**. The switch is instant: dates, weekday and month names, calendar week labels
    (*W* / *KW*) and all texts follow it, including the Outlook button and the extension's error messages. The date
    field itself is drawn by the browser in its own interface language. Names you entered, such as teams and views,
    stay as they are.
  - **Theme**: auto, light or dark.

  ![Language setting](images/settings-language-de.png)

### Backup

- **Export configuration** saves teams, people and views as JSON. Share it with colleagues so they get the same teams.
- **Import configuration** replaces your configuration with a file.
- **Clear teams** (*Empty start*) removes all teams and people and resets the views to the default holiday view.
  Data source, calendar weeks, language and theme stay as they are, so you can build your teams from scratch.
- **Reset to demo** replaces everything with the demo configuration.

## Support the project

Team Calendar View is free and open source. If it saves you time, you can support its development on
**[GitHub Sponsors](https://github.com/sponsors/ueni)**, once or monthly. The link is also in the toolbar popup
(**♥ Support the project**) and in **Settings → General**. It only opens the GitHub page; the extension itself sends nothing.

After about four weeks of regular use the team view asks once, in a small line above the chart, whether you would
like to support the project. **No thanks** (or a click on the sponsor button) hides it for good; if you ignore it,
it disappears by itself after three days. After an update the toolbar icon shows a small **new** badge, and the
popup links to the release notes once.

## Tips & troubleshooting

| Problem | Solution |
|---|---|
| "No Outlook tab found" / "not ready" | Open Outlook on the web, sign in and reload the tab once (needed after installing or updating the extension). |
| "The extension was updated – reload it" | Click ↻ on the extension in `chrome://extensions` / `edge://extensions`. Open Outlook tabs are updated automatically. |
| "Team view was updated. Reload this page" | Shown in Outlook if the page could not be updated automatically. Click **Reload**. |
| "n calendar(s) not readable" | Hover the warning to see who. Usually the address is wrong or the person is outside your organisation. |
| No subjects shown | Outlook only shows subjects if the colleague shares details with you, and private entries never show them. |
| "Team: …" group missing in the import | Open Outlook's calendar page and expand the group in the left pane, then reopen the import. |
| Loading is slow | Hide teams you don't need in the team bar, or shorten the range. |
