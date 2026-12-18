import '../vendor/fluent.js';
import { applyTheme } from '../lib/theme.js';
import { icons } from '../lib/icons.js';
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
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
  if (!el.firstChild) el.innerHTML = icons[el.dataset.icon] || '';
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
    setStatus(`<fluent-spinner size="tiny"></fluent-spinner> ${t('line.loading', { n: missing.length })}`);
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

function setStatus(html) { $('#status').innerHTML = html; }

// ---- toolbar ---------------------------------------------------------------
function fillDropdown(dd, items, selected) {
  const sig = JSON.stringify(items);
  const lb = dd.querySelector('fluent-listbox');
  if (dd.dataset.sig !== sig) {
    lb.innerHTML = items.map((i) => `<fluent-option value="${esc(i.value)}">${esc(i.label)}</fluent-option>`).join('');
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
  $('#theme').innerHTML = `<span data-icon="${th === 'light' ? 'sun' : th === 'dark' ? 'moon' : 'auto'}"></span>`;
  injectIcons($('#theme'));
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
  $('#teams').innerHTML = all.map((g) => `<button type="button" class="team-chip" data-team="${esc(g.id)}" aria-pressed="${shown.has(g.id)}"
      title="${esc(t(shown.has(g.id) ? 'teams.hide' : 'teams.show', { name: g.name }))}"><span class="tick">${icons.check}</span>${esc(g.name)}<span class="n">${g.memberIds.length}</span></button>`).join('')
    || `<span class="team-hint">${esc(t('teams.none'))}</span>`;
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
  $('#chips').innerHTML = STATUSES.map((s) => `<button type="button" class="chip" data-status="${s}" aria-pressed="${p.statuses.includes(s)}">
      <span class="dot" style="background:var(--s-${s})"></span>${esc(statusLabel(s))}<span class="n">${counts[s]}</span></button>`).join('');
}

function renderLegend() {
  const p = profile();
  $('#legend').innerHTML = `<span class="heat" title="${esc(t('legend.absentTitle'))}">${esc(t('legend.absent'))}
      ${[1, 2, 3, 4, 5, 6].map((i) => `<i style="background:var(--seq-${i})"></i>`).join('')}</span>
    <span title="${esc(t('legend.belowTitle'))}"><span class="warn">▲</span> ${esc(t('legend.below'))}</span>
    <span><span class="today-mark"></span>${esc(t('legend.today'))}</span>
    <span><span class="month-mark"></span>${esc(t('legend.month'))}</span>
    <span title="${esc(t('ms.addHint'))}"><span class="ms-sym"></span> ${esc(t('legend.milestone'))}</span>
    <span title="${esc(t('legend.autoReplyTitle'))}"><span class="ar-sym">${icons.autoReply}</span> ${esc(t('legend.autoReply'))}</span>
    ${p.minHours ? `<span>${esc(t('legend.minHours', { n: p.minHours }))}</span>` : ''}
    ${p.includeKeywords ? `<span>${esc(t('legend.subject', { v: p.includeKeywords }))}</span>` : ''}`;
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

function highlight(text) {
  const q = state.query.trim();
  if (!q) return esc(text);
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text);
  return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + q.length))}</mark>${esc(text.slice(i + q.length))}`;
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
    chart.innerHTML = `<div class="tv-empty">${esc(t('chart.empty'))}<br>
      <fluent-button appearance="primary" id="goSettings">${esc(t('chart.openSettings'))}</fluent-button></div>`;
    $('#goSettings').onclick = () => settings.open('teams');
    return;
  }
  if (!rows.length) {
    chart.innerHTML = `<div class="tv-empty">${esc(t('chart.noMatch'))}</div>`;
    return;
  }

  const todayKey = dayKey(new Date());
  const weekSpans = spans(columns, (c) => c.weekIndex);
  const monthSpans = spans(columns, (c) => `${c.year}-${c.month}`);

  // ---- background grid (one layer for the whole body) ----
  let grid = '';
  for (const w of weekSpans) if (w.key % 2 === 1) grid += `<div class="g-band" style="left:${w.start * colW}px;width:${(w.end - w.start) * colW}px"></div>`;
  columns.forEach((c, i) => {
    if (c.isWeekend) grid += `<div class="g-nonwork" style="left:${i * colW}px;width:${colW}px"></div>`;
    if (i > 0 && (isWeek || c.weekStart) && !c.monthStart) grid += `<div class="g-week" style="left:${i * colW}px"></div>`;
    if (c.monthStart) grid += `<div class="g-month" style="left:${i * colW}px"></div>`;
  });
  const todayIdx = columns.findIndex((c) => c.days.includes(todayKey));
  if (todayIdx >= 0) {
    const c = columns[todayIdx];
    const off = isWeek ? (c.days.indexOf(todayKey) + 0.5) / c.days.length : 0.5;
    grid += `<div class="g-today" style="left:${Math.round((todayIdx + off) * colW)}px"></div>`;
  }

  // ---- header ----
  let head = '';
  for (const m of monthSpans) {
    const w = (m.end - m.start) * colW;
    const d = new Date(m.col.year, m.col.month, 1); // the month the span is grouped by
    const label = d.toLocaleDateString(locale(), { month: w > 80 ? 'long' : 'short', ...(w > 120 || m.start === 0 ? { year: 'numeric' } : {}) });
    head += `<div class="h-cell h-month" style="left:${m.start * colW}px;width:${w}px">${w >= 28 ? esc(label) : ''}</div>`;
  }
  for (const w of weekSpans) {
    const wpx = (w.end - w.start) * colW;
    const label = wpx >= 44 ? `${W()} ${w.col.week}` : (wpx >= 22 ? String(w.col.week) : '');
    head += `<div class="h-cell h-week${w.key % 2 ? ' band' : ''}" style="left:${w.start * colW}px;width:${wpx}px" title="${W()} ${w.col.week}">${label}</div>`;
  }
  if (!isWeek) {
    columns.forEach((c, i) => {
      const isToday = c.days[0] === todayKey;
      const wd = c.start.toLocaleDateString(locale(), { weekday: 'narrow' });
      const showNum = colW >= 18 || isToday || c.weekStart || i === 0;
      const cls = `h-cell h-day${c.weekIndex % 2 ? ' band' : ''}${c.isWeekend ? ' nonwork' : ''}${isToday ? ' today' : ''}`;
      head += `<div class="${cls}" style="left:${i * colW}px;width:${colW}px"><span>${showNum ? c.label : ''}</span>${colW >= 18 ? `<small>${esc(wd)}</small>` : ''}</div>`;
    });
  }
  const personCount = rows.filter((r) => r.type === 'person').length;
  let html = `<div class="tv-canvas" style="width:${nameW + width}px">
    <div class="tv-head"><div class="tv-name">${esc(t('chart.people', { n: personCount }))}</div><div class="tv-track" style="width:${width}px">${head}</div></div>
    <div class="tv-body"><div class="tv-grid" style="width:${width}px">${grid}</div>`;

  const showNumbers = colW >= 18;
  let collapsed = false;
  let zebra = 0;
  let msLines = '';
  rows.forEach((r, ri) => {
    if (r.type === 'group') {
      collapsed = state.collapsed.has(r.group.id);
      zebra = 0;
      let cells = '';
      r.agg.forEach((a, i) => {
        const lvl = heatLevel(a.absent, a.total);
        if (!lvl && !a.below) return;
        const txt = showNumbers ? (a.below ? '<span class="warn">▲</span>' : (Number.isInteger(a.absent) ? a.absent : a.absent.toFixed(1))) : '';
        cells += `<div class="tv-heatcell${a.below ? ' below' : ''}" style="left:${i * colW + 1}px;width:${colW - 2}px;background:${lvl ? `var(--seq-${lvl})` : 'transparent'};color:${lvl ? `var(--seq-ink-${lvl})` : 'inherit'}">${txt}</div>`;
      });
      msLines = milestoneLines(r.group, model);
      const marks = milestoneMarks(r.group, model);
      html += `<div class="tv-row group${collapsed ? ' collapsed' : ''}${marks ? ' has-ms' : ''}" data-row="${ri}" data-group="${esc(r.group.id)}">
        <div class="tv-name" role="button" tabindex="0" aria-expanded="${!collapsed}"><span class="caret">${icons.chevronRight}</span><span class="n">${highlight(r.group.name)}</span><span class="count">${r.members}</span></div>
        <div class="tv-track" style="width:${width}px">${cells}${marks}</div></div>`;
      return;
    }
    if (collapsed) return;
    let bars = '';
    for (const run of r.runs) {
      const left = run.start * colW + 1;
      const w = (run.end - run.start) * colW - 2;
      const full = rowH - 6;
      const h = run.full ? full : Math.max(5, Math.round(full * Math.min(1, Math.max(run.fraction, 0.25))));
      const n = run.end - run.start;
      const label = w >= 26 && run.full ? `${n}${t(isWeek ? 'bar.week' : 'bar.day')}` : '';
      bars += `<div class="tv-bar ${run.status}" style="left:${left}px;width:${w}px;height:${h}px">${label}</div>`;
    }
    html += `<div class="tv-row person${zebra++ % 2 ? ' alt' : ''}" data-row="${ri}">
      <div class="tv-name"><span class="n" title="${esc(r.person.email)}">${highlight(r.person.name)}</span>${autoReplyOf(r.person.id) ? `<span class="tv-ar" data-person="${esc(r.person.id)}" role="img" aria-label="${esc(t('ar.on'))}">${icons.autoReply}</span>` : ''}</div>
      <div class="tv-track" style="width:${width}px">${msLines}${bars}</div></div>`;
  });
  html += '</div></div>';
  chart.innerHTML = html;
}

function renderTable() {
  const { start, end } = range();
  const { entries, personIds } = filteredEntries();
  const rows = tableRows(state.config, profile(), entries, start, end).filter((r) => !personIds || personIds.has(r.personId));
  const fmt = (ms) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
  $('#tableWrap').innerHTML = rows.length ? `<table class="tv-table">
    <thead><tr>${['name', 'status', 'start', 'end', 'days', 'subject'].map((k) => `<th>${esc(t(`table.${k}`))}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${highlight(r.person.name)}</td>
      <td><span class="sw" style="background:var(--s-${r.status})"></span>${esc(statusLabel(r.status))}</td>
      <td>${fmt(r.start)}</td><td>${fmt(r.end)}</td>
      <td>${((r.end - r.start) / 86400000).toFixed(1)}</td>
      <td class="subj">${r.isPrivate ? `<i>${esc(t('table.private'))}</i>` : highlight(r.subject || '—')}</td></tr>`).join('')}</tbody></table>`
    : `<div class="tv-empty">${esc(t('table.empty'))}</div>`;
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
  if (state.cache.fatal) parts.push(`<span class="err">⚠ ${esc(state.cache.fatal)}</span>`);
  else {
    parts.push(`<span class="range">${fmtD(start)} – ${fmtD(last)}</span>`);
    parts.push(`${W()} ${weekNumber(start, cal())} – ${weekNumber(last, cal())}`);
    parts.push(esc(t(state.config.source.type === 'owa' ? 'line.outlook' : 'line.demo')));
    if (state.cache.at) parts.push(esc(t('line.updated', { t: fmtTime(state.cache.at) })));
  }
  if (state.cache.errors?.length) parts.push(`<span class="err" title="${esc(state.cache.errors.join('\n'))}">⚠ ${esc(t('line.unreadable', { n: state.cache.errors.length }))}</span>`);
  setStatus(parts.join('<span aria-hidden="true">·</span>'));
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
  return `<h4>${esc(person.name)}</h4><div class="sub"><span class="tip-ar">${icons.autoReply}</span> ${esc(t('ar.on'))} · ${esc(when)}</div>
    ${text ? `<div class="tip-ar-text">${esc(text)}</div>` : ''}`;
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
    return `<h4>${esc(r.group.name)}</h4><div class="sub">${esc(when)}</div>
      <div>${esc(t('tip.absent', { a: a.absent, t: a.total }))}${m.isWeek ? esc(t('tip.avg')) : ''} · <b>${esc(t('tip.available', { n: avail }))}</b></div>
      ${min ? `<div>${a.below ? `<span style="color:var(--critical)">▲ ${esc(t('tip.belowMin', { n: min }))}</span>` : esc(t('tip.meetsMin', { n: min }))}</div>` : ''}
      ${milestonesIn(r.group, col).map((ms) => `<div class="tip-ms"><span class="ms-sym"></span> <b>${esc(ms.title || t('ms.default'))}</b> · ${esc(fmtDay(ms.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>`).join('')}
      <div class="sub hint">${esc(t('ms.addHint'))}</div>`;
  }
  const c = r.cells[i];
  let body;
  if (!c) body = `<div class="sub">${esc(t('tip.none'))}</div>`;
  else {
    const fmtRange = (e) => {
      const s = new Date(e.start); const en = new Date(e.end);
      const multi = en - s >= 86400000 || dayKey(s) !== dayKey(new Date(e.end - 1));
      return multi ? `${dshort(s)} – ${dshort(new Date(e.end - 1))}` : `${fmtTime(s)}–${fmtTime(en)}`;
    };
    body = `<ul>${c.entries.slice(0, 8).map((e) => `<li><span class="sw" style="background:var(--s-${e.status})"></span>
      <span><b>${esc(statusLabel(e.status))}</b> ${e.isPrivate ? `<i>${esc(t('table.private'))}</i>` : esc(e.subject || '')}</span>
      <span class="time">${esc(fmtRange(e))}</span></li>`).join('')}</ul>
      ${c.entries.length > 8 ? `<div class="sub">${esc(t('tip.more', { n: c.entries.length - 8 }))}</div>` : ''}
      ${m.isWeek ? `<div class="sub">${esc(t('tip.daysAffected', { d: c.days, t: col.days.length }))}</div>` : ''}`;
  }
  return `<h4>${esc(r.person.name)}</h4><div class="sub">${esc(when)}</div>${body}`;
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
  function showTipAt(e, html) {
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html;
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

main().catch((e) => setStatus(`<span class="err">⚠ ${esc(e.message)}</span>`));
