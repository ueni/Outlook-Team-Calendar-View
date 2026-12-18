import '../vendor/fluent.js';
import { applyTheme } from '../lib/theme.js';
import { icon, hasIcon } from '../lib/icons.js';
import { h, fill } from '../lib/dom.js';
import { initSettings } from './settings.js';
import { SPONSOR_URL } from '../lib/links.js';
import { hasOutlookAccess, requestOutlookAccess } from '../lib/access.js';
import { SUPPORT_KEY, recordUse, shouldAsk, markAsked, markDone } from '../lib/support.js';
import { initMilestones, milestoneMarks, milestoneLines, milestoneTip, fmtDay } from './milestones.js';
import { milestonesIn } from '../lib/milestones.js';
import { t, setLang, applyI18n, locale } from '../lib/i18n.js';
import { loadConfig, saveConfig, CONFIG_KEY, calendarKey, normalizeConfig, normalizeCalendar } from '../lib/config.js';
import {
  STATUSES, autoReplyEntries, buildColumns, buildRows, computeDayCells, matchEntry, quickFilter, tableRows, toCsv,
} from '../lib/engine.js';
import {
  addDays, calFromOutlook, dayKey, fmtDate, fmtTime, parseDayKey, weekNumber, weekStart,
} from '../lib/dates.js';

const $ = (s) => document.querySelector(s);
const statusLabel = (s) => t(`status.${s}`);
const W = () => t('week.abbr');

const DENSITY = { day: { s: 14, m: 20, l: 30 }, week: { s: 30, m: 44, l: 64 } };
const ROW_H = { s: 20, m: 26, l: 32 };
const NAME_W = { s: 180, m: 210, l: 240 };

const state = {
  config: null,
  navStart: null,
  density: localStorage.getItem('tv-density') || 'm',
  view: 'chart',
  query: '',
  collapsed: new Set(JSON.parse(localStorage.getItem('tv-collapsed') || '[]')),
  // Entries per range; people are fetched on demand, so showing a team again is instant.
  // automatic replies are current and independent of the range: asked once per mailbox, kept across range changes
  ar: { source: null, asked: new Set(), byMail: new Map(), entriesFor: null, entries: [] },
  cache: { base: null, loaded: new Set(), pending: new Set(), entries: [], errors: [] },
  model: null,
};

if (new URLSearchParams(location.search).get('embedded')) document.body.classList.add('embedded');
const injectIcons = (root = document) => root.querySelectorAll('[data-icon]').forEach((el) => {
  if (!el.firstChild && hasIcon(el.dataset.icon)) el.append(icon(el.dataset.icon));
});
injectIcons();

const profile = () => state.config.profiles.find((p) => p.id === state.config.activeProfileId) || state.config.profiles[0];
const cal = () => state.config.calendar;

function range() {
  const p = profile();
  const start = state.navStart || addDays(weekStart(new Date(), cal().weekStartDay), 7 * (p.startOffsetWeeks || 0));
  return { start, end: addDays(start, 7 * p.rangeWeeks) };
}

// Our own writes: storage change events for them must not reload the config (they can arrive
// out of order when several saves happen quickly).
const ownWrites = new Set();
async function persist() {
  const json = JSON.stringify(normalizeConfig(state.config));
  ownWrites.add(json);
  if (ownWrites.size > 50) ownWrites.delete(ownWrites.values().next().value);
  await saveConfig(state.config);
}
async function persistProfile(patch) {
  Object.assign(profile(), patch);
  await persist();
}

/** Teams shown in the chart (profile.groupIds; empty = all). */
function visibleGroups() {
  const ids = profile().groupIds || [];
  const all = state.config.groups;
  const shown = all.filter((g) => ids.includes(g.id));
  return shown.length ? shown : all;
}
/** Only members of the shown teams are loaded – hiding a team speeds up loading. */
function loadPersons() {
  const ids = new Set(visibleGroups().flatMap((g) => g.memberIds));
  return state.config.persons.filter((x) => ids.has(x.id));
}

// ---- data ------------------------------------------------------------------
async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) {
    // Pages load new files at once, the background only after an extension reload.
    if (/^Unknown message/.test(res?.error || '')) throw new Error(t('err.updated'));
    throw new Error(res?.error || t('err.extension'));
  }
  return res.result;
}

/** Calendar entries of the range plus the scheduled automatic replies. */
function allEntries() {
  const ar = state.ar;
  if (!ar.byMail.size) return state.cache.entries;
  if (ar.entriesFor !== state.config.persons) { // rebuilt when people change
    ar.entriesFor = state.config.persons;
    ar.entries = autoReplyEntries(state.config.persons.flatMap((p) => {
      const a = ar.byMail.get(calendarKey(p.email));
      return a ? [{ ...a, personId: p.id }] : [];
    }));
  }
  return state.cache.entries.concat(ar.entries);
}

async function loadData(force = false) {
  const { start, end } = range();
  const persons = loadPersons();
  const base = `${state.config.source.type}|${+start}|${+end}`;
  if (force || state.cache.base !== base || state.cache.fatal) state.cache = { base, loaded: new Set(), pending: new Set(), entries: [], errors: [] };
  if (force || state.ar.source !== state.config.source.type) state.ar = { source: state.config.source.type, asked: new Set(), byMail: new Map(), entriesFor: null, entries: [] };
  const cache = state.cache;
  // One fetch per calendar (mailbox), however many teams the person is in. Calendars count as loaded as soon
  // as their fetch starts; a refresh meanwhile waits for it instead of fetching (and adding) them again.
  const missing = persons.filter((p) => !cache.loaded.has(calendarKey(p.email)));
  if (missing.length) {
    missing.forEach((p) => cache.loaded.add(calendarKey(p.email)));
    setStatus(h('fluent-spinner', { size: 'tiny' }), ` ${t('line.loading', { n: missing.length })}`);
    const job = fetchInto(cache, missing, start, end);
    cache.pending.add(job);
    job.finally(() => cache.pending.delete(job));
  }
  await Promise.all(cache.pending);
}

async function fetchInto(cache, persons, start, end) {
  const ar = state.ar;
  const autoReplyFor = [...new Set(persons.map((p) => calendarKey(p.email)))].filter((k) => !ar.asked.has(k));
  autoReplyFor.forEach((k) => ar.asked.add(k));
  try {
    const r = await send({
      type: 'fetchSchedule', source: state.config.source,
      persons: persons.map(({ id, name, email }) => ({ id, name, email })),
      start: +start, end: +end, autoReplyFor,
    });
    if (state.ar === ar && r.autoReplies?.length) {
      // kept per mailbox, so they survive changes of teams and people (new ids, same mailbox)
      for (const a of r.autoReplies) ar.byMail.set(calendarKey(a.email), { ...a, personId: undefined });
      ar.entriesFor = null;
    }
    if (state.cache !== cache) return; // range changed meanwhile
    cache.entries = cache.entries.concat(r.entries);
    cache.errors = cache.errors.concat(r.errors || []);
    cache.at = new Date();
  } catch (e) {
    autoReplyFor.forEach((k) => ar.asked.delete(k));
    if (state.cache === cache) state.cache = { base: null, loaded: new Set(), pending: new Set(), entries: [], errors: [], fatal: e.message };
  }
}

/** Take first day of week / week numbering / work days from Outlook (when connected). */
async function syncOutlookCalendar() {
  if (state.config.source.type !== 'owa' || cal().mode !== 'outlook') return false;
  try {
    const uo = await send({ type: 'owaUserOptions' });
    const c = calFromOutlook(uo);
    const next = normalizeCalendar({ ...cal(), weekStartDay: c.weekStartDay, firstWeekOfYear: c.firstWeekOfYear, workDays: c.workDays });
    if (JSON.stringify(next) === JSON.stringify(cal())) return false;
    state.config.calendar = next;
    await persist();
    return true;
  } catch { return false; }
}

function setStatus(...nodes) { fill($('#status'), ...nodes); }
const errText = (text, title) => h('span', { class: 'err', title }, `⚠ ${text}`);

// ---- toolbar ---------------------------------------------------------------
function fillDropdown(dd, items, selected) {
  const sig = JSON.stringify(items);
  const lb = dd.querySelector('fluent-listbox');
  if (dd.dataset.sig !== sig) {
    fill(lb, items.map((i) => h('fluent-option', { value: i.value }, i.label)));
    dd.dataset.sig = sig;
  }
  const sel = new Set(selected.map(String));
  lb.querySelectorAll('fluent-option').forEach((o) => { if (o.selected !== sel.has(o.value)) o.selected = sel.has(o.value); });
}
const dropdownValues = (dd) => [...dd.querySelectorAll('fluent-option')].filter((o) => o.selected).map((o) => o.value);

const RANGE_WEEKS = [2, 4, 8, 12, 26, 52];
const rangeLabel = (w) => (w >= 12 && [12, 26, 52].includes(w) ? t('range.months', { n: Math.round(w / 4.33) }) : t('range.weeks', { n: w }));
function rangeOptions(current) {
  const list = RANGE_WEEKS.includes(current) ? RANGE_WEEKS : [...RANGE_WEEKS, current];
  return list.map((w) => [w, rangeLabel(w)]);
}

/** Apply the configured language to static texts (dynamic parts follow on the next render). */
function applyLanguage() {
  setLang(state.config.ui.lang);
  applyI18n(document);
  document.querySelectorAll('fluent-dropdown').forEach((dd) => { delete dd.dataset.sig; }); // rebuild option labels
}

function syncToolbar() {
  const p = profile();
  fillDropdown($('#profile'), state.config.profiles.map((x) => ({ value: x.id, label: x.name })), [p.id]);
  renderTeamChips();
  const rangeItems = rangeOptions(p.rangeWeeks);
  fillDropdown($('#range'), rangeItems.map(([v, l]) => ({ value: String(v), label: l })), [String(p.rangeWeeks)]);
  $('#from').value = dayKey(range().start);
  $('#weekends').checked = !!p.showWeekends;
  $('#weekends').disabled = p.granularity === 'week';
  $('#hideEmpty').checked = !!p.hideEmpty;
  const press = (b, on) => { b.pressed = on; on ? b.setAttribute('appearance', 'primary') : b.removeAttribute('appearance'); };
  document.querySelectorAll('[data-gran]').forEach((b) => press(b, b.dataset.gran === p.granularity));
  document.querySelectorAll('[data-density]').forEach((b) => press(b, b.dataset.density === state.density));
  document.querySelectorAll('[data-view]').forEach((b) => press(b, b.dataset.view === state.view));
  const th = state.config.ui.theme;
  $('#theme').title = t('act.themeTitle', { v: t(`theme.${th}`) });
  const themeIcon = th === 'light' ? 'sun' : th === 'dark' ? 'moon' : 'auto';
  fill($('#theme'), h('span', { 'data-icon': themeIcon }, icon(themeIcon)));
  $('#clear').hidden = !state.query;
  renderChips();
  renderLegend();
}

function statusCounts() {
  const p = profile();
  const { start, end } = range();
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const visible = new Set(loadPersons().map((x) => x.id));
  for (const e of allEntries()) {
    if (!visible.has(e.personId)) continue;
    if (e.end <= +start || e.start >= +end) continue;
    if (matchEntry(e, { ...p, statuses: STATUSES })) counts[e.status]++;
  }
  return counts;
}

function renderTeamChips() {
  const shown = new Set(visibleGroups().map((g) => g.id));
  const all = state.config.groups;
  fill($('#teams'), all.length ? all.map((g) => h('button', {
    type: 'button', class: 'team-chip', 'data-team': g.id, 'aria-pressed': String(shown.has(g.id)),
    title: t(shown.has(g.id) ? 'teams.hide' : 'teams.show', { name: g.name }),
  }, h('span', { class: 'tick' }, icon('check')), g.name, h('span', { class: 'n' }, g.memberIds.length)))
    : h('span', { class: 'team-hint' }, t('teams.none')));
  $('#teamsAll').hidden = shown.size === all.length;
}

/** Show/hide teams; the selection is kept in the current view. */
async function setTeams(ids) {
  const all = state.config.groups.map((g) => g.id);
  const next = all.filter((id) => ids.includes(id));
  if (!next.length) return; // keep at least one team
  await persistProfile({ groupIds: next.length === all.length ? [] : next });
  refresh();
}

function renderChips() {
  const p = profile();
  const counts = statusCounts();
  fill($('#chips'), STATUSES.map((s) => h('button', { type: 'button', class: 'chip', 'data-status': s, 'aria-pressed': String(p.statuses.includes(s)) },
    h('span', { class: 'dot', style: `background:var(--s-${s})` }), statusLabel(s), h('span', { class: 'n' }, counts[s]))));
}

function renderLegend() {
  const p = profile();
  fill($('#legend'),
    h('span', { class: 'heat', title: t('legend.absentTitle') }, `${t('legend.absent')} `, [1, 2, 3, 4, 5, 6].map((i) => h('i', { style: `background:var(--seq-${i})` }))),
    h('span', { title: t('legend.belowTitle') }, h('span', { class: 'warn' }, '▲'), ` ${t('legend.below')}`),
    h('span', null, h('span', { class: 'today-mark' }), t('legend.today')),
    h('span', null, h('span', { class: 'month-mark' }), t('legend.month')),
    h('span', { title: t('ms.addHint') }, h('span', { class: 'ms-sym' }), ` ${t('legend.milestone')}`),
    h('span', { title: t('legend.autoReplyTitle') }, h('span', { class: 'ar-sym' }, icon('autoReply')), ` ${t('legend.autoReply')}`),
    p.minHours ? h('span', null, t('legend.minHours', { n: p.minHours })) : null,
    p.includeKeywords ? h('span', null, t('legend.subject', { v: p.includeKeywords })) : null);
}

function wireToolbar() {
  $('#profile').addEventListener('change', async () => {
    const v = dropdownValues($('#profile'))[0];
    if (!v || v === state.config.activeProfileId) return;
    state.config.activeProfileId = v;
    state.navStart = null;
    await persist();
    refresh();
  });
  // Teams: click toggles at once, double-click (or Alt+click) shows only that team.
  $('#teams').addEventListener('click', (e) => {
    const id = e.target.closest('[data-team]')?.dataset.team;
    if (!id) return;
    if (e.altKey || e.detail === 2) { setTeams([id]); return; }
    if (e.detail > 2) return;
    const cur = visibleGroups().map((g) => g.id);
    setTeams(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  });
  $('#teamsAll').addEventListener('click', () => setTeams(state.config.groups.map((g) => g.id)));
  $('#range').addEventListener('change', async () => {
    const v = Number(dropdownValues($('#range'))[0]);
    if (!v || v === profile().rangeWeeks) return;
    await persistProfile({ rangeWeeks: v });
    refresh();
  });
  $('#from').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.navStart = weekStart(parseDayKey(e.target.value), cal().weekStartDay);
    refresh();
  });
  const step = (dir) => {
    const weeks = Math.max(1, Math.round(profile().rangeWeeks / 2));
    state.navStart = addDays(range().start, dir * weeks * 7);
    refresh();
  };
  $('#prev').addEventListener('click', () => step(-1));
  $('#next').addEventListener('click', () => step(1));
  $('#today').addEventListener('click', () => { state.navStart = null; refresh(); });
  $('#weekends').addEventListener('change', async (e) => { await persistProfile({ showWeekends: e.target.checked }); refresh(); });
  $('#hideEmpty').addEventListener('change', async (e) => { await persistProfile({ hideEmpty: e.target.checked }); refresh(); });
  document.querySelectorAll('[data-gran]').forEach((b) => b.addEventListener('click', async () => {
    await persistProfile({ granularity: b.dataset.gran }); refresh();
  }));
  document.querySelectorAll('[data-density]').forEach((b) => b.addEventListener('click', () => {
    state.density = b.dataset.density; localStorage.setItem('tv-density', state.density); refresh();
  }));
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.view; refresh(); }));
  $('#chips').addEventListener('click', async (e) => {
    const s = e.target.closest('[data-status]')?.dataset.status;
    if (!s) return;
    const set = new Set(profile().statuses);
    set.has(s) ? set.delete(s) : set.add(s);
    await persistProfile({ statuses: STATUSES.filter((x) => set.has(x)) });
    refresh();
  });
  // Real-time quick filter: re-render on every keystroke (no reload, no debounce).
  $('#q').addEventListener('input', () => { state.query = $('#q').value || ''; syncToolbar(); render(); });
  $('#clear').addEventListener('click', () => {
    state.query = ''; $('#q').value = '';
    syncToolbar(); render();
  });
  $('#refresh').addEventListener('click', () => refresh(true));
  $('#settings').addEventListener('click', () => settings.open());
  $('#csv').addEventListener('click', exportCsv);
  $('#theme').addEventListener('click', async () => {
    const order = ['auto', 'light', 'dark'];
    state.config.ui.theme = order[(order.indexOf(state.config.ui.theme) + 1) % 3];
    applyTheme(state.config.ui.theme);
    await persist();
    syncToolbar();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#q').focus(); }
  });
}

function filteredEntries() {
  return quickFilter(state.config, allEntries(), state.query);
}

function exportCsv() {
  const { start, end } = range();
  const { entries } = filteredEntries();
  const csv = toCsv(tableRows(state.config, profile(), entries, start, end), {
    header: [t('table.name'), t('csv.email'), t('table.status'), t('table.start'), t('table.end'), t('table.subject')],
    status: statusLabel,
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `team-calendar-${dayKey(start)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- rendering ---------------------------------------------------------------
const heatLevel = (absent, total) => (absent ? Math.max(1, Math.min(6, Math.ceil((absent / Math.max(1, total)) * 6))) : 0);

/** Text with the quick-filter match marked (nodes). */
function highlight(text) {
  const q = state.query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return text;
  return [text.slice(0, i), h('mark', null, text.slice(i, i + q.length)), text.slice(i + q.length)];
}

/** Contiguous column spans for a key function. */
function spans(columns, keyFn) {
  const out = [];
  columns.forEach((c, i) => {
    const k = keyFn(c);
    const last = out[out.length - 1];
    if (last && last.key === k) last.end = i + 1; else out.push({ key: k, start: i, end: i + 1, col: c });
  });
  return out;
}

function renderChart(model) {
  const { columns, rows, colW, rowH, isWeek } = model;
  const chart = $('#chart');
  const width = columns.length * colW;
  const nameW = NAME_W[state.density];
  const headH = isWeek ? 40 : 66;
  chart.style.setProperty('--row-h', `${rowH}px`);
  chart.style.setProperty('--name-w', `${nameW}px`);
  chart.style.setProperty('--head-h', `${headH}px`);

  if (!state.config.persons.length || !state.config.groups.length) {
    const go = h('fluent-button', { appearance: 'primary', id: 'goSettings' }, t('chart.openSettings'));
    go.onclick = () => settings.open('teams');
    fill(chart, h('div', { class: 'tv-empty' }, t('chart.empty'), h('br'), go));
    return;
  }
  if (!rows.length) {
    fill(chart, h('div', { class: 'tv-empty' }, t('chart.noMatch')));
    return;
  }

  const todayKey = dayKey(new Date());
  const weekSpans = spans(columns, (c) => c.weekIndex);
  const monthSpans = spans(columns, (c) => `${c.year}-${c.month}`);
  const div = (cls, style, ...children) => h('div', { class: cls, style }, ...children);

  // ---- background grid (one layer for the whole body) ----
  const grid = [];
  for (const w of weekSpans) if (w.key % 2 === 1) grid.push(div('g-band', `left:${w.start * colW}px;width:${(w.end - w.start) * colW}px`));
  columns.forEach((c, i) => {
    if (c.isWeekend) grid.push(div('g-nonwork', `left:${i * colW}px;width:${colW}px`));
    if (i > 0 && (isWeek || c.weekStart) && !c.monthStart) grid.push(div('g-week', `left:${i * colW}px`));
    if (c.monthStart) grid.push(div('g-month', `left:${i * colW}px`));
  });
  const todayIdx = columns.findIndex((c) => c.days.includes(todayKey));
  if (todayIdx >= 0) {
    const c = columns[todayIdx];
    const off = isWeek ? (c.days.indexOf(todayKey) + 0.5) / c.days.length : 0.5;
    grid.push(div('g-today', `left:${Math.round((todayIdx + off) * colW)}px`));
  }

  // ---- header ----
  const head = [];
  for (const m of monthSpans) {
    const w = (m.end - m.start) * colW;
    const d = new Date(m.col.year, m.col.month, 1); // the month the span is grouped by
    const label = d.toLocaleDateString(locale(), { month: w > 80 ? 'long' : 'short', ...(w > 120 || m.start === 0 ? { year: 'numeric' } : {}) });
    head.push(div('h-cell h-month', `left:${m.start * colW}px;width:${w}px`, w >= 28 ? label : ''));
  }
  for (const w of weekSpans) {
    const wpx = (w.end - w.start) * colW;
    const label = wpx >= 44 ? `${W()} ${w.col.week}` : (wpx >= 22 ? String(w.col.week) : '');
    const cell = div(`h-cell h-week${w.key % 2 ? ' band' : ''}`, `left:${w.start * colW}px;width:${wpx}px`, label);
    cell.title = `${W()} ${w.col.week}`;
    head.push(cell);
  }
  if (!isWeek) {
    columns.forEach((c, i) => {
      const isToday = c.days[0] === todayKey;
      const wd = c.start.toLocaleDateString(locale(), { weekday: 'narrow' });
      const showNum = colW >= 18 || isToday || c.weekStart || i === 0;
      const cls = `h-cell h-day${c.weekIndex % 2 ? ' band' : ''}${c.isWeekend ? ' nonwork' : ''}${isToday ? ' today' : ''}`;
      head.push(div(cls, `left:${i * colW}px;width:${colW}px`, h('span', null, showNum ? c.label : ''), colW >= 18 ? h('small', null, wd) : null));
    });
  }
  const personCount = rows.filter((r) => r.type === 'person').length;
  const body = h('div', { class: 'tv-body' }, div('tv-grid', `width:${width}px`, grid));
  const canvas = div('tv-canvas', `width:${nameW + width}px`,
    h('div', { class: 'tv-head' }, h('div', { class: 'tv-name' }, t('chart.people', { n: personCount })), div('tv-track', `width:${width}px`, head)),
    body);

  const showNumbers = colW >= 18;
  let collapsed = false;
  let zebra = 0;
  let msLines = [];
  rows.forEach((r, ri) => {
    if (r.type === 'group') {
      collapsed = state.collapsed.has(r.group.id);
      zebra = 0;
      const cells = [];
      r.agg.forEach((a, i) => {
        const lvl = heatLevel(a.absent, a.total);
        if (!lvl && !a.below) return;
        const txt = showNumbers ? (a.below ? h('span', { class: 'warn' }, '▲') : (Number.isInteger(a.absent) ? a.absent : a.absent.toFixed(1))) : null;
        cells.push(div(`tv-heatcell${a.below ? ' below' : ''}`,
          `left:${i * colW + 1}px;width:${colW - 2}px;background:${lvl ? `var(--seq-${lvl})` : 'transparent'};color:${lvl ? `var(--seq-ink-${lvl})` : 'inherit'}`, txt));
      });
      msLines = milestoneLines(r.group, model);
      const marks = milestoneMarks(r.group, model);
      body.append(h('div', { class: `tv-row group${collapsed ? ' collapsed' : ''}${marks.length ? ' has-ms' : ''}`, 'data-row': ri, 'data-group': r.group.id },
        h('div', { class: 'tv-name', role: 'button', tabindex: 0, 'aria-expanded': String(!collapsed) },
          h('span', { class: 'caret' }, icon('chevronRight')), h('span', { class: 'n' }, highlight(r.group.name)), h('span', { class: 'count' }, r.members)),
        div('tv-track', `width:${width}px`, cells, marks)));
      return;
    }
    if (collapsed) return;
    const bars = r.runs.map((run) => {
      const left = run.start * colW + 1;
      const w = (run.end - run.start) * colW - 2;
      const full = rowH - 6;
      const ht = run.full ? full : Math.max(5, Math.round(full * Math.min(1, Math.max(run.fraction, 0.25))));
      const n = run.end - run.start;
      const label = w >= 26 && run.full ? `${n}${t(isWeek ? 'bar.week' : 'bar.day')}` : '';
      return div(`tv-bar ${run.status}`, `left:${left}px;width:${w}px;height:${ht}px`, label);
    });
    const ar = autoReplyOf(r.person.id)
      ? h('span', { class: 'tv-ar', 'data-person': r.person.id, role: 'img', 'aria-label': t('ar.on') }, icon('autoReply')) : null;
    body.append(h('div', { class: `tv-row person${zebra++ % 2 ? ' alt' : ''}`, 'data-row': ri },
      h('div', { class: 'tv-name' }, h('span', { class: 'n', title: r.person.email }, highlight(r.person.name)), ar),
      div('tv-track', `width:${width}px`, msLines.map((l) => l.cloneNode(true)), bars)));
  });
  fill(chart, canvas);
}

function renderTable() {
  const { start, end } = range();
  const { entries, personIds } = filteredEntries();
  const rows = tableRows(state.config, profile(), entries, start, end).filter((r) => !personIds || personIds.has(r.personId));
  const fmt = (ms) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
  const cell = (...c) => h('td', null, ...c);
  fill($('#tableWrap'), rows.length ? h('table', { class: 'tv-table' },
    h('thead', null, h('tr', null, ['name', 'status', 'start', 'end', 'days', 'subject'].map((k) => h('th', null, t(`table.${k}`))))),
    h('tbody', null, rows.map((r) => h('tr', null,
      cell(highlight(r.person.name)),
      cell(h('span', { class: 'sw', style: `background:var(--s-${r.status})` }), statusLabel(r.status)),
      cell(fmt(r.start)), cell(fmt(r.end)),
      cell(((r.end - r.start) / 86400000).toFixed(1)),
      h('td', { class: 'subj' }, r.isPrivate ? h('i', null, t('table.private')) : highlight(r.subject || '—'))))))
    : h('div', { class: 'tv-empty' }, t('table.empty')));
}

function render() {
  const p = profile();
  const { start, end } = range();
  const isWeek = p.granularity === 'week';
  const columns = buildColumns(start, p.rangeWeeks, p.granularity, p.showWeekends, cal());
  const aggCells = computeDayCells(allEntries(), start, end, p);
  const qf = filteredEntries();
  const cells = qf.personIds ? computeDayCells(qf.entries, start, end, p) : aggCells;
  const rows = buildRows(state.config, p, cells, columns, { personIds: qf.personIds, aggCells });
  const colW = DENSITY[isWeek ? 'week' : 'day'][state.density];
  state.model = { columns, rows, colW, rowH: ROW_H[state.density], isWeek };

  $('#chart').hidden = state.view !== 'chart';
  $('#tableWrap').hidden = state.view !== 'table';
  if (state.view === 'chart') renderChart(state.model); else renderTable();

  if (document.body.dataset.busy && !state.cache.at && !state.cache.fatal) return; // keep the loading message
  const last = addDays(end, -1);
  const fmtD = (d) => d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });
  const parts = [];
  if (state.cache.fatal) parts.push(errText(state.cache.fatal));
  else {
    parts.push(h('span', { class: 'range' }, `${fmtD(start)} – ${fmtD(last)}`));
    parts.push(`${W()} ${weekNumber(start, cal())} – ${weekNumber(last, cal())}`);
    parts.push(t(state.config.source.type === 'owa' ? 'line.outlook' : 'line.demo'));
    if (state.cache.at) parts.push(t('line.updated', { t: fmtTime(state.cache.at) }));
  }
  if (state.cache.errors?.length) parts.push(errText(t('line.unreadable', { n: state.cache.errors.length }), state.cache.errors.join('\n')));
  setStatus(parts.flatMap((x, i) => (i ? [h('span', { 'aria-hidden': 'true' }, '·'), x] : [x])));
}

let refreshSeq = 0;
async function refresh(force = false) {
  const seq = ++refreshSeq;
  document.body.dataset.busy = '1';
  syncToolbar();
  render();
  await loadData(force);
  if (seq !== refreshSeq) return;
  syncToolbar(); // chip counts
  render();
  delete document.body.dataset.busy;
}

// ---- interaction: tooltip + collapse ----------------------------------------
// ---- automatic replies --------------------------------------------------------
function autoReplyOf(personId) {
  const p = state.config.persons.find((x) => x.id === personId);
  return (p && state.ar.byMail.get(calendarKey(p.email))) || null;
}

function autoReplyTip(personId) {
  const a = autoReplyOf(personId);
  const person = state.config.persons.find((p) => p.id === personId);
  if (!a || !person) return null;
  const d = (ms) => new Date(ms).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const when = a.start != null ? t('ar.period', { from: d(a.start), to: d(a.end - 1) }) : t('ar.noDates');
  const msg = a.message.replace(/\n{2,}/g, '\n'); // compact: no blank lines in the tooltip
  const text = msg.length > 600 ? `${msg.slice(0, 600)}…` : msg;
  return [
    h('h4', null, person.name),
    h('div', { class: 'sub' }, h('span', { class: 'tip-ar' }, icon('autoReply')), ` ${t('ar.on')} · ${when}`),
    text ? h('div', { class: 'tip-ar-text' }, text) : null,
  ];
}

function tooltipFor(rowEl, x) {
  const m = state.model;
  if (!m) return null;
  const r = m.rows[Number(rowEl.dataset.row)];
  const i = Math.floor(x / m.colW);
  const col = m.columns[i];
  if (!r || !col) return null;
  const dshort = (d) => d.toLocaleDateString(locale(), { day: '2-digit', month: 'short' });
  const when = m.isWeek
    ? `${W()} ${col.week} · ${dshort(col.start)} – ${addDays(col.end, -1).toLocaleDateString(locale(), { day: '2-digit', month: 'short', year: 'numeric' })}`
    : `${fmtDate(col.start, locale())} · ${W()} ${col.week}`;
  if (r.type === 'group') {
    const a = r.agg[i];
    const avail = Math.round((a.total - a.absent) * 10) / 10;
    const min = Number(r.group.minAvailable) || 0;
    return [
      h('h4', null, r.group.name), h('div', { class: 'sub' }, when),
      h('div', null, `${t('tip.absent', { a: a.absent, t: a.total })}${m.isWeek ? t('tip.avg') : ''} · `, h('b', null, t('tip.available', { n: avail }))),
      min ? h('div', null, a.below ? h('span', { style: 'color:var(--critical)' }, `▲ ${t('tip.belowMin', { n: min })}`) : t('tip.meetsMin', { n: min })) : null,
      milestonesIn(r.group, col).map((ms) => h('div', { class: 'tip-ms' }, h('span', { class: 'ms-sym' }), ' ', h('b', null, ms.title || t('ms.default')),
        ` · ${fmtDay(ms.date, { weekday: 'short', day: 'numeric', month: 'short' })}`)),
      h('div', { class: 'sub hint' }, t('ms.addHint')),
    ];
  }
  const c = r.cells[i];
  let body;
  if (!c) body = h('div', { class: 'sub' }, t('tip.none'));
  else {
    const fmtRange = (e) => {
      const s = new Date(e.start); const en = new Date(e.end);
      const multi = en - s >= 86400000 || dayKey(s) !== dayKey(new Date(e.end - 1));
      return multi ? `${dshort(s)} – ${dshort(new Date(e.end - 1))}` : `${fmtTime(s)}–${fmtTime(en)}`;
    };
    body = [
      h('ul', null, c.entries.slice(0, 8).map((e) => h('li', null,
        h('span', { class: 'sw', style: `background:var(--s-${e.status})` }),
        h('span', null, h('b', null, statusLabel(e.status)), ' ', e.isPrivate ? h('i', null, t('table.private')) : (e.subject || '')),
        h('span', { class: 'time' }, fmtRange(e))))),
      c.entries.length > 8 ? h('div', { class: 'sub' }, t('tip.more', { n: c.entries.length - 8 })) : null,
      m.isWeek ? h('div', { class: 'sub' }, t('tip.daysAffected', { d: c.days, t: col.days.length })) : null,
    ];
  }
  return [h('h4', null, r.person.name), h('div', { class: 'sub' }, when), body];
}

function wireChart() {
  const chart = $('#chart');
  const tip = $('#tooltip');
  chart.addEventListener('mousemove', (e) => {
    const track = e.target.closest('.tv-track');
    const rowEl = e.target.closest('.tv-row');
    const arEl = e.target.closest('.tv-ar');
    if (arEl && !milestones.isBusy()) { showTipAt(e, autoReplyTip(arEl.dataset.person)); return; }
    if (!track || !rowEl || !rowEl.dataset.row || milestones.isBusy()) { tip.hidden = true; return; }
    const msEl = e.target.closest('.tv-ms');
    const group = msEl && state.config.groups.find((g) => g.id === rowEl.dataset.group);
    const ms = group?.milestones?.find((m) => m.id === msEl.dataset.ms);
    showTipAt(e, ms ? milestoneTip(group, ms) : tooltipFor(rowEl, e.clientX - track.getBoundingClientRect().left));
  });
  function showTipAt(e, content) {
    if (!content) { tip.hidden = true; return; }
    fill(tip, content);
    tip.hidden = false;
    const pad = 14;
    const r = tip.getBoundingClientRect();
    let left = e.clientX + pad; let top = e.clientY + pad;
    if (left + r.width > innerWidth - 4) left = e.clientX - r.width - pad;
    if (top + r.height > innerHeight - 4) top = e.clientY - r.height - pad;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${Math.max(4, top)}px`;
  }
  chart.addEventListener('mouseleave', () => { tip.hidden = true; });
  const toggle = (el) => {
    const g = el.closest('.tv-row.group')?.dataset.group;
    if (!g) return;
    state.collapsed.has(g) ? state.collapsed.delete(g) : state.collapsed.add(g);
    localStorage.setItem('tv-collapsed', JSON.stringify([...state.collapsed]));
    render();
  };
  chart.addEventListener('click', (e) => { if (e.target.closest('.tv-row.group .tv-name')) toggle(e.target); });
  chart.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.tv-row.group .tv-name')) { e.preventDefault(); toggle(e.target); }
  });
}

// ---- settings drawer (no separate tab) ------------------------------------------
let settingsTimer;
const settings = initSettings({
  getConfig: () => state.config,
  setConfig: (c) => { state.config = normalizeConfig(c); },
  send,
  onChange: (opts = {}) => {
    if (opts.view) state.navStart = null;
    if (opts.lang) applyLanguage();
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(async () => {
      await persist();
      refresh();
    }, opts.reload || opts.view || opts.lang ? 0 : 250);
  },
});

// ---- milestones / deliveries per team ---------------------------------------------
const milestones = initMilestones({
  chart: $('#chart'),
  model: () => state.model,
  groups: () => state.config.groups,
  save: async () => { await persist(); render(); },
  hideTip: () => { $('#tooltip').hidden = true; },
});

// ---- support prompt: once, only after weeks of real use ------------------------
async function supportPrompt() {
  const box = $('#ask');
  let s = recordUse((await chrome.storage.local.get(SUPPORT_KEY))[SUPPORT_KEY]);
  const save = () => chrome.storage.local.set({ [SUPPORT_KEY]: s });
  if (shouldAsk(s)) {
    s = markAsked(s);
    $('#askSponsor').href = SPONSOR_URL;
    box.hidden = false;
    const answer = (how) => { s = markDone(s, how); box.hidden = true; save(); };
    $('#askSponsor').addEventListener('click', () => answer('sponsor'));
    $('#askNo').addEventListener('click', () => answer('no'));
  }
  await save();
}

// ---- access to Outlook (Firefox lets users switch it off per site) --------------
async function accessNotice() {
  const box = $('#access');
  box.hidden = await hasOutlookAccess();
  if (box.hidden) return;
  $('#accessBtn').addEventListener('click', async () => {
    if (await requestOutlookAccess()) { box.hidden = true; refresh(); }
  });
}

// ---- boot --------------------------------------------------------------------
async function main() {
  state.config = await loadConfig();
  applyTheme(state.config.ui.theme);
  applyLanguage();
  wireToolbar();
  wireChart();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[CONFIG_KEY]) return;
    const json = JSON.stringify(changes[CONFIG_KEY].newValue);
    if (ownWrites.has(json) || json === JSON.stringify(normalizeConfig(state.config))) return; // our own write
    state.config = normalizeConfig(changes[CONFIG_KEY].newValue);
    applyTheme(state.config.ui.theme);
    applyLanguage();
    refresh();
  });
  // Open settings on request: ?settings=1, toolbar popup (runtime message), Outlook overlay (postMessage).
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (document.body.classList.contains('embedded')) return false;
    if (msg?.type === 'showSettings') settings.open();
    if (msg?.type === 'teamViewTab') { // Firefox has no runtime.getContexts: the background asks the pages
      chrome.tabs.getCurrent().then((tab) => reply({ tabId: tab?.id }), () => reply(null));
      return true;
    }
    return false;
  });
  window.addEventListener('message', (e) => { if (e.data?.channel === 'teamview-ui' && e.data.op === 'showSettings') settings.open(); });
  if (new URLSearchParams(location.search).get('settings')) settings.open();
  await accessNotice().catch(() => {});
  await refresh();
  supportPrompt().catch(() => {});
  if (await syncOutlookCalendar()) refresh();
}

main().catch((e) => setStatus(errText(e.message)));
