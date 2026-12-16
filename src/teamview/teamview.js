import { loadConfig, saveConfig, CONFIG_KEY, normalizeConfig } from '../lib/config.js';
import {
  STATUSES, STATUS_LABELS, buildColumns, buildRows, computeDayCells, tableRows, toCsv,
} from '../lib/engine.js';
import {
  addDays, dayKey, fmtDate, fmtTime, parseDayKey, startOfWeek, isoWeek,
} from '../lib/dates.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DENSITY = {
  day: { s: 12, m: 18, l: 28 },
  week: { s: 28, m: 40, l: 60 },
};
const ROW_H = { s: 18, m: 22, l: 28 };

const state = {
  config: null,
  navStart: null,          // Date (Monday) currently shown; null = profile default
  density: localStorage.getItem('tv-density') || 'm',
  view: 'chart',
  search: '',
  collapsed: new Set(JSON.parse(localStorage.getItem('tv-collapsed') || '[]')),
  cache: { key: null, entries: [], errors: [] },
  loading: false,
  model: null,             // last render model for tooltips
};

if (new URLSearchParams(location.search).get('embedded')) document.body.classList.add('embedded');

function profile() {
  return state.config.profiles.find((p) => p.id === state.config.activeProfileId) || state.config.profiles[0];
}

function range() {
  const p = profile();
  const start = state.navStart || addDays(startOfWeek(new Date()), 7 * (p.startOffsetWeeks || 0));
  return { start, end: addDays(start, 7 * p.rangeWeeks) };
}

let lastSaved = '';
async function persist() {
  lastSaved = JSON.stringify(normalizeConfig(state.config));
  await saveConfig(state.config);
}

async function persistProfile(patch) {
  Object.assign(profile(), patch);
  await persist();
}

function relevantPersons() {
  const p = profile();
  const groups = p.groupIds?.length ? state.config.groups.filter((g) => p.groupIds.includes(g.id)) : state.config.groups;
  const ids = new Set(groups.flatMap((g) => g.memberIds));
  return state.config.persons.filter((x) => ids.has(x.id));
}

// ---- data ------------------------------------------------------------------
async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) throw new Error(res?.error || 'Extension error');
  return res.result;
}

async function loadData(force = false) {
  const { start, end } = range();
  const persons = relevantPersons();
  const key = `${state.config.source.type}|${+start}|${+end}|${persons.map((p) => p.email).join(',')}`;
  if (!force && state.cache.key === key) return;
  state.loading = true;
  setStatus('Loading calendars…');
  try {
    const r = await send({
      type: 'fetchSchedule', source: state.config.source,
      persons: persons.map(({ id, name, email }) => ({ id, name, email })),
      start: +start, end: +end,
    });
    state.cache = { key, entries: r.entries, errors: r.errors || [], at: new Date() };
  } catch (e) {
    state.cache = { key: null, entries: [], errors: [], fatal: e.message };
  } finally {
    state.loading = false;
  }
}

function setStatus(html) { $('#status').innerHTML = html; }

// ---- toolbar -----------------------------------------------------------------
function syncToolbar() {
  const p = profile();
  $('#profile').innerHTML = state.config.profiles
    .map((x) => `<option value="${esc(x.id)}" ${x.id === p.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  $('#range').value = String(p.rangeWeeks);
  if (!$('#range').value) {
    $('#range').insertAdjacentHTML('beforeend', `<option value="${p.rangeWeeks}">${p.rangeWeeks} weeks</option>`);
    $('#range').value = String(p.rangeWeeks);
  }
  $('#from').value = dayKey(range().start);
  $('#weekends').checked = !!p.showWeekends;
  $('#hideEmpty').checked = !!p.hideEmpty;
  document.querySelectorAll('[data-gran]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.gran === p.granularity)));
  document.querySelectorAll('[data-density]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.density === state.density)));
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  $('#weekends').disabled = p.granularity === 'week';

  // Legend doubles as the status filter.
  $('#legend').innerHTML = STATUSES.map((s) => `
    <label><input type="checkbox" data-status="${s}" ${p.statuses.includes(s) ? 'checked' : ''}>
      <span class="tv-swatch" style="background:var(--s-${s})"></span>${esc(STATUS_LABELS[s])}</label>`).join('')
    + `<span class="tv-heat" title="Group rows: people absent per day (darker = more)">Group: absent
        ${[1, 2, 3, 4, 5, 6].map((i) => `<i style="background:var(--seq-${i})"></i>`).join('')}</span>
       <span title="Fewer people available than the group's minimum"><span class="tv-warn" style="color:var(--critical)">▲</span> below minimum staffing</span>`
    + (p.minHours ? `<span>· entries ≥ ${p.minHours} h</span>` : '')
    + (p.includeKeywords ? `<span>· subject contains: ${esc(p.includeKeywords)}</span>` : '')
    + (p.excludeKeywords ? `<span>· excluding: ${esc(p.excludeKeywords)}</span>` : '');
}

function wireToolbar() {
  $('#profile').addEventListener('change', async (e) => {
    state.config.activeProfileId = e.target.value;
    state.navStart = null;
    await persist();
    refresh();
  });
  $('#range').addEventListener('change', async (e) => { await persistProfile({ rangeWeeks: Number(e.target.value) }); refresh(); });
  $('#from').addEventListener('change', (e) => {
    if (!e.target.value) return;
    state.navStart = startOfWeek(parseDayKey(e.target.value));
    refresh();
  });
  const step = (dir) => {
    const { start } = range();
    const weeks = Math.max(1, Math.round(profile().rangeWeeks / 2));
    state.navStart = addDays(start, dir * weeks * 7);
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
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view; refresh();
  }));
  $('#legend').addEventListener('change', async (e) => {
    const s = e.target.dataset.status;
    if (!s) return;
    const set = new Set(profile().statuses);
    e.target.checked ? set.add(s) : set.delete(s);
    await persistProfile({ statuses: STATUSES.filter((x) => set.has(x)) });
    refresh();
  });
  let t;
  $('#search').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { state.search = e.target.value; refresh(); }, 150); });
  $('#refresh').addEventListener('click', () => refresh(true));
  $('#settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('#csv').addEventListener('click', exportCsv);
}

function exportCsv() {
  const { start, end } = range();
  const csv = toCsv(tableRows(state.config, profile(), state.cache.entries, start, end));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `team-calendar-${dayKey(start)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---- rendering ---------------------------------------------------------------
function heatLevel(absent, total) {
  if (!absent) return 0;
  return Math.max(1, Math.min(6, Math.ceil((absent / Math.max(1, total)) * 6)));
}

function renderChart(model) {
  const { columns, rows, colW, rowH } = model;
  const chart = $('#chart');
  const width = columns.length * colW;
  chart.style.setProperty('--row-h', `${rowH}px`);
  chart.style.setProperty('--group-h', `${rowH + 4}px`);
  chart.style.setProperty('--name-w', state.density === 's' ? '170px' : '210px');

  if (!state.config.persons.length || !state.config.groups.length) {
    chart.innerHTML = `<div class="tv-empty">No people or groups configured yet.<br><button type="button" id="goSettings">Open settings</button></div>`;
    $('#goSettings').onclick = () => chrome.runtime.openOptionsPage();
    return;
  }
  if (!rows.length) {
    chart.innerHTML = '<div class="tv-empty">Nothing matches the current filter.</div>';
    return;
  }

  const todayKey = dayKey(new Date());
  const isWeek = profile().granularity === 'week';
  // Background stripes (weekends / week starts) and today line, shared by every track.
  let bg = '';
  columns.forEach((c, i) => {
    if (c.isWeekend) bg += `<div class="tv-bg weekend" style="left:${i * colW}px;width:${colW}px"></div>`;
    else if (!isWeek && c.start.getDay() === 1 && i > 0) bg += `<div class="tv-bg weekstart" style="left:${i * colW}px;width:0"></div>`;
  });
  const todayIdx = columns.findIndex((c) => c.days.includes(todayKey));
  if (todayIdx >= 0) {
    const c = columns[todayIdx];
    const off = isWeek ? (c.days.indexOf(todayKey) + 0.5) / c.days.length : 0.5;
    bg += `<div class="tv-today" style="left:${Math.round((todayIdx + off) * colW) - 1}px"></div>`;
  }

  // Header: months + day/week labels
  let months = '';
  let mStart = 0;
  columns.forEach((c, i) => {
    const next = columns[i + 1];
    if (!next || next.month !== c.month || (isWeek && next.start.getFullYear() !== c.start.getFullYear())) {
      const w = (i + 1 - mStart) * colW;
      const label = c.start.toLocaleDateString(undefined, { month: w > 70 ? 'long' : 'short', year: w > 110 ? 'numeric' : undefined });
      months += `<div class="tv-month" style="left:${mStart * colW}px;width:${w}px">${w >= 26 ? esc(label) : ''}</div>`;
      mStart = i + 1;
    }
  });
  let days = '';
  columns.forEach((c, i) => {
    let label = c.label;
    if (!isWeek && colW < 16 && !(c.start.getDay() === 1 || c.days.includes(todayKey))) label = '';
    const cls = `tv-day${c.isWeekend ? ' weekend' : ''}${c.days.includes(todayKey) && !isWeek ? ' today' : ''}`;
    days += `<div class="${cls}" style="left:${i * colW}px;width:${colW}px">${label}</div>`;
  });

  let html = `<div class="tv-row tv-head"><div class="tv-name">${rows.filter((r) => r.type === 'person').length} people</div>`
    + `<div class="tv-track" style="width:${width}px">${months}${days}</div></div>`;

  const fs = colW >= 16;
  let collapsed = false;
  rows.forEach((r, ri) => {
    if (r.type === 'group') {
      collapsed = state.collapsed.has(r.group.id);
      let cells = '';
      r.agg.forEach((a, i) => {
        const lvl = heatLevel(a.absent, a.total);
        if (!lvl && !a.below) return;
        const txt = fs ? (a.below ? '<span class="tv-warn">▲</span>' : (Number.isInteger(a.absent) ? a.absent : a.absent.toFixed(1))) : '';
        const color = lvl ? `var(--seq-ink-${lvl})` : 'var(--text-primary)';
        cells += `<div class="tv-heatcell${a.below ? ' below' : ''}" style="left:${i * colW + 1}px;width:${colW - 2}px;background:${lvl ? `var(--seq-${lvl})` : 'transparent'};color:${color}">${txt}</div>`;
      });
      html += `<div class="tv-row group${collapsed ? ' collapsed' : ''}" data-row="${ri}" data-group="${esc(r.group.id)}">
        <div class="tv-name" role="button" tabindex="0" aria-expanded="${!collapsed}"><span class="tv-caret">▾</span><span class="tv-n">${esc(r.group.name)}</span> <span class="tv-count">${r.members}</span></div>
        <div class="tv-track" style="width:${width}px">${bg}${cells}</div></div>`;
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
      const label = w >= 26 && run.full ? (isWeek ? `${n}w` : `${n}d`) : '';
      bars += `<div class="tv-bar ${run.status}" style="left:${left}px;width:${w}px;height:${h}px">${label}</div>`;
    }
    html += `<div class="tv-row person" data-row="${ri}">
      <div class="tv-name" title="${esc(r.person.email)}"><span class="tv-n">${esc(r.person.name)}</span></div>
      <div class="tv-track" style="width:${width}px">${bg}${bars}</div></div>`;
  });
  chart.innerHTML = html;
}

function renderTable() {
  const { start, end } = range();
  const rows = tableRows(state.config, profile(), state.cache.entries, start, end)
    .filter((r) => !state.search || `${r.person.name} ${r.person.email}`.toLowerCase().includes(state.search.toLowerCase()));
  const fmt = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  $('#tableWrap').innerHTML = rows.length ? `<table class="tv-table">
    <thead><tr><th>Name</th><th>Status</th><th>Start</th><th>End</th><th>Days</th><th>Subject</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(r.person.name)}</td>
      <td><span class="tv-swatch" style="background:var(--s-${r.status})"></span> ${esc(STATUS_LABELS[r.status])}</td>
      <td>${fmt(r.start)}</td><td>${fmt(r.end)}</td>
      <td>${((r.end - r.start) / 86400000).toFixed(1)}</td>
      <td class="subj">${r.isPrivate ? '<i>Private</i>' : esc(r.subject || '—')}</td></tr>`).join('')}</tbody></table>`
    : '<div class="tv-empty">No entries match the current filter.</div>';
}

function render() {
  const p = profile();
  const { start, end } = range();
  const columns = buildColumns(start, p.rangeWeeks, p.granularity, p.showWeekends);
  const cells = computeDayCells(state.cache.entries, start, end, p);
  const rows = buildRows(state.config, p, cells, columns, state.search);
  const colW = DENSITY[p.granularity === 'week' ? 'week' : 'day'][state.density];
  state.model = { columns, rows, colW, rowH: ROW_H[state.density] };

  $('#chart').hidden = state.view !== 'chart';
  $('#tableWrap').hidden = state.view !== 'table';
  if (state.view === 'chart') renderChart(state.model); else renderTable();

  const src = state.config.source.type === 'owa' ? 'Outlook (web session)' : 'Demo data';
  const parts = [];
  if (state.cache.fatal) parts.push(`<span class="err">⚠ ${esc(state.cache.fatal)}</span>`);
  else {
    const fmtD = (d) => d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
    parts.push(`${fmtD(start)} – ${fmtD(addDays(end, -1))} · W${isoWeek(start)}–W${isoWeek(addDays(end, -1))}`);
    parts.push(`Source: ${esc(src)}`);
    if (state.cache.at) parts.push(`updated ${fmtTime(state.cache.at)}`);
  }
  if (state.cache.errors?.length) parts.push(`<span class="err" title="${esc(state.cache.errors.join('\n'))}">⚠ ${state.cache.errors.length} calendar(s) not readable</span>`);
  setStatus(parts.join(' · '));
}

let refreshSeq = 0;
async function refresh(force = false) {
  const seq = ++refreshSeq;
  document.body.dataset.busy = '1';
  syncToolbar();
  render(); // instant re-render with cached data (filters)
  await loadData(force);
  if (seq !== refreshSeq) return; // a newer refresh is running
  render();
  delete document.body.dataset.busy;
}

// ---- interaction: tooltip + collapse ----------------------------------------
function tooltipFor(rowEl, x) {
  const m = state.model;
  if (!m) return null;
  const r = m.rows[Number(rowEl.dataset.row)];
  const i = Math.floor(x / m.colW);
  const col = m.columns[i];
  if (!r || !col) return null;
  const isWeek = col.days.length > 1 || profile().granularity === 'week';
  const when = isWeek ? `Week ${col.week} · ${col.start.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })} – ${addDays(col.end, -1).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}`
    : fmtDate(col.start);
  if (r.type === 'group') {
    const a = r.agg[i];
    const avail = Math.round((a.total - a.absent) * 10) / 10;
    const min = Number(r.group.minAvailable) || 0;
    return `<h4>${esc(r.group.name)}</h4><div class="tt-sub">${esc(when)}</div>
      <div>${a.absent} of ${a.total} absent${isWeek ? ' (avg per day)' : ''} · <b>${avail}</b> available</div>
      ${min ? `<div>${a.below ? '<span style="color:var(--critical)">▲ Below</span>' : 'Meets'} minimum of ${min}</div>` : ''}`;
  }
  const c = r.cells[i];
  let body;
  if (!c) body = '<div>No matching entries</div>';
  else {
    const fmtRange = (e) => {
      const s = new Date(e.start); const en = new Date(e.end);
      const multi = en - s >= 86400000 || dayKey(s) !== dayKey(new Date(e.end - 1));
      return multi
        ? `${s.toLocaleDateString(undefined, { day: '2-digit', month: 'short' })} – ${new Date(e.end - 1).toLocaleDateString(undefined, { day: '2-digit', month: 'short' })}`
        : `${fmtTime(s)}–${fmtTime(en)}`;
    };
    body = `<ul>${c.entries.slice(0, 8).map((e) => `<li><span class="tv-swatch" style="background:var(--s-${e.status})"></span>
      <span><b>${esc(STATUS_LABELS[e.status])}</b> ${e.isPrivate ? '<i>Private</i>' : esc(e.subject || '')}</span>
      <span class="tt-time">${esc(fmtRange(e))}</span></li>`).join('')}</ul>
      ${c.entries.length > 8 ? `<div class="tt-sub">+${c.entries.length - 8} more</div>` : ''}
      ${isWeek ? `<div class="tt-sub">${c.days} of ${col.days.length} days affected</div>` : ''}`;
  }
  return `<h4>${esc(r.person.name)}</h4><div class="tt-sub">${esc(when)}</div>${body}`;
}

function wireChart() {
  const chart = $('#chart');
  const tip = $('#tooltip');
  chart.addEventListener('mousemove', (e) => {
    const track = e.target.closest('.tv-track');
    const rowEl = e.target.closest('.tv-row');
    if (!track || !rowEl || rowEl.classList.contains('tv-head')) { tip.hidden = true; return; }
    const x = e.clientX - track.getBoundingClientRect().left;
    const html = tooltipFor(rowEl, x);
    if (!html) { tip.hidden = true; return; }
    tip.innerHTML = html;
    tip.hidden = false;
    const pad = 14;
    const { innerWidth: W, innerHeight: H } = window;
    const r = tip.getBoundingClientRect();
    let left = e.clientX + pad; let top = e.clientY + pad;
    if (left + r.width > W - 4) left = e.clientX - r.width - pad;
    if (top + r.height > H - 4) top = e.clientY - r.height - pad;
    tip.style.left = `${Math.max(4, left)}px`;
    tip.style.top = `${Math.max(4, top)}px`;
  });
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

// ---- boot --------------------------------------------------------------------
async function main() {
  state.config = await loadConfig();
  wireToolbar();
  wireChart();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[CONFIG_KEY]) return;
    if (JSON.stringify(changes[CONFIG_KEY].newValue) === lastSaved) return; // our own write
    state.config = normalizeConfig(changes[CONFIG_KEY].newValue);
    refresh();
  });
  await refresh();
}

main().catch((e) => setStatus(`<span class="err">⚠ ${esc(e.message)}</span>`));
