# Calendar loading benchmark

Compares the loading code of the team view (`loadData`) before (`main`) and after (one fetch per
mailbox, shared in-flight loads, merged duplicate people), against the same simulated Outlook backend:
requests split into 42-day windows and ≤ 20 mailboxes like `src/background.js`, 180 ms + 6 ms per
mailbox and request, sequential. Data: fictional demo calendars, deterministic per mailbox.

Scenario data: 80 people in 7 overlapping teams (departments, projects, leads) and 10 extra records for
mailboxes that are already stored under another spelling. Range 13 weeks (3 windows per calendar).

Run: `npm run bench` runs it in the installed Chromium (headless; `HEADFUL=1` shows the window), prints the
results and saves a screenshot to `test-output/bench.png`. The page `tools/bench/index.html` can also be
opened from any local web server and started with *Run benchmark*.

## Results (Chromium 159 and Chrome, 17 Dec 2026, identical within ±10 ms)

| Scenario | Load time | Requests | Mailbox × window | Calendars fetched again | Duplicate table rows |
|---|---|---|---|---|---|
| 1. Open the view (all 7 teams) | 4368 → 3647 ms (−17 %) | 15 → 12 | 270 → 240 | 10 → 0 | 29 → 0 |
| 2. Open + a second refresh while loading | 4390 → 3648 ms (−17 %) | 30 → 12 | 540 → 240 | 80 → 0 | 331 → 0 |
| 3. Show teams one after another, quickly | 4727 → 1655 ms (−65 %) | 87 → 15 | 1494 → 240 | 80 → 0 | 1387 → 0 |
| 4. Development, then two overlapping teams | 2450 → 2437 ms (−1 %) | 9 → 9 | 135 → 132 | 1 → 0 | 2 → 0 |

- Scenario 1 and 4: people in several teams were already loaded once; the gain comes from mailboxes stored
  twice (other spelling), which are now one person.
- Scenario 2 and 3: the old code started a second fetch for everything still loading and appended its
  result again, so entries appeared twice in table and CSV. Loads now share in-flight requests.
