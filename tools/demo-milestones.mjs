// Fictional milestones for documentation and store screenshots, dated relative to today (work days),
// so they always fall into the shown range.
const PLAN = [
  // [team index, work days from today, title, colour]
  [0, 6, 'Sprint review', 'teal'],
  [0, 17, 'Release 2.0', 'berry'],
  [1, 11, 'Test report', 'green'],
  [1, 27, 'Pen test', 'orange'],
  [2, 21, 'Customer demo', 'purple'],
  [2, 36, 'Go-live', 'red'],
];

/** Adds the milestones to the stored config of the open team view page and reloads it. */
export async function seedMilestones(page) {
  await page.evaluate(async (plan) => {
    const { teamviewConfig: c } = await chrome.storage.local.get('teamviewConfig');
    const workday = (n) => {
      const d = new Date();
      while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n--; }
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    c.groups.forEach((g) => { g.milestones = []; });
    plan.forEach(([gi, n, title, color], i) => c.groups[gi]?.milestones.push({ id: `demo-ms-${i}`, date: workday(n), title, color }));
    await chrome.storage.local.set({ teamviewConfig: c });
  }, PLAN);
  await page.reload();
  await page.waitForSelector('.tv-ms');
}
