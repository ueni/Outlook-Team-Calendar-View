// Team milestones / deliveries: one date per milestone, stored on the team (group.milestones).
// Pure helpers for the chart: day ↔ x position within the columns, normalising stored data.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_TITLE = 80;
/** Colours a milestone can have (keys; the shades for light and dark mode live in the CSS). */
export const MS_COLORS = ['berry', 'red', 'orange', 'green', 'teal', 'purple'];

/** Keep only valid milestones: { id, date: 'YYYY-MM-DD', title, color }. Sorted by date. */
export function normalizeMilestones(list, makeId) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => m && DAY_RE.test(m.date))
    .map((m) => ({
      id: String(m.id || makeId()), date: m.date, title: String(m.title ?? '').trim().slice(0, MAX_TITLE),
      color: MS_COLORS.includes(m.color) ? m.color : MS_COLORS[0],
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * x position (px, centre of the day) of a day in the chart, or null when it lies outside the shown range.
 * A day that is not shown (e.g. hidden weekend) sits at the start of the next shown column.
 */
export function dayToX(columns, colW, key) {
  if (!columns.length || key < columns[0].days[0] || key > columns[columns.length - 1].days.at(-1)) return null;
  for (let i = 0; i < columns.length; i++) {
    const days = columns[i].days;
    const j = days.indexOf(key);
    if (j >= 0) return Math.round((i + (j + 0.5) / days.length) * colW);
    if (days[0] > key) return i * colW;
  }
  return null;
}

/** The shown day under x (px from the start of the track); in week columns by the position inside the week. */
export function xToDay(columns, colW, x) {
  if (!columns.length) return null;
  const i = Math.max(0, Math.min(columns.length - 1, Math.floor(x / colW)));
  const days = columns[i].days;
  const j = Math.max(0, Math.min(days.length - 1, Math.floor(((x - i * colW) / colW) * days.length)));
  return days[j];
}

/** Move a day by n shown days (skips hidden days); stays inside the shown range. */
export function stepDay(columns, key, n) {
  const all = columns.flatMap((c) => c.days);
  let i = all.indexOf(key);
  if (i < 0) i = Math.max(0, all.findIndex((d) => d > key));
  return all[Math.max(0, Math.min(all.length - 1, i + n))];
}

/** Milestones of a team that fall into a column. */
export function milestonesIn(group, column) {
  return (group.milestones || []).filter((m) => m.date >= column.days[0] && m.date <= column.days.at(-1));
}
