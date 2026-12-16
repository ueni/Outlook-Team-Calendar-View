import '../vendor/fluent.js';
import { applyTheme } from '../lib/theme.js';
import { calFromOutlook } from '../lib/dates.js';
import {
  normalizeCalendar,
  defaultProfile, demoConfig, loadConfig, normalizeConfig, parsePersons, saveConfig, uid,
} from '../lib/config.js';
import { STATUSES, STATUS_LABELS } from '../lib/engine.js';
import { initImport } from './import.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let cfg;
let saveTimer;
let importer;

function save(rerender = false) {
  clearTimeout(saveTimer);
  $('#saved').textContent = 'Saving…';
  saveTimer = setTimeout(async () => {
    await saveConfig(cfg);
    $('#saved').textContent = 'All changes saved';
  }, 250);
  if (rerender) renderAll();
}

// ---- tabs --------------------------------------------------------------------
function showTab(name) {
  document.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  location.hash = name;
}

// ---- source ------------------------------------------------------------------
function renderSource() {
  document.querySelectorAll('input[name=source]').forEach((r) => { r.checked = r.value === cfg.source.type; });
}

async function checkOwa() {
  const el = $('#owaStatus');
  el.className = 'muted';
  el.textContent = 'Checking…';
  const res = await chrome.runtime.sendMessage({ type: 'owaStatus' });
  const r = res?.result;
  if (!r?.tab) { el.className = 'err'; el.textContent = r?.error || res?.error || 'No Outlook tab found.'; return; }
  if (!r.hasAuth) {
    el.className = 'err';
    el.textContent = 'Outlook tab found, but no session seen yet. Click around in Outlook (e.g. open the calendar) or reload the Outlook tab.';
    return;
  }
  el.className = 'ok';
  el.textContent = '✓ Connected to your Outlook session.';
}

// ---- calendar weeks + appearance ---------------------------------------------
const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
function renderCalendar() {
  const c = cfg.calendar;
  document.querySelectorAll('input[name=calMode]').forEach((r) => { r.checked = r.value === c.mode; });
  $('#calWeekStart').value = String(c.weekStartDay);
  $('#calFirstWeek').value = c.firstWeekOfYear;
  $('#calWorkDays').innerHTML = WEEKDAYS.map(([d, l]) => `<label><input type="checkbox" data-wd="${d}" ${c.workDays & (1 << d) ? 'checked' : ''}>${l}</label>`).join('');
  const manual = c.mode === 'manual';
  document.querySelectorAll('.cal-form select, .cal-form input').forEach((el) => { el.disabled = !manual; });
  $('#theme').value = cfg.ui.theme;
}
async function readOutlookCalendar() {
  $('#calStatus').className = 'muted';
  $('#calStatus').textContent = 'Reading…';
  const res = await chrome.runtime.sendMessage({ type: 'owaUserOptions' });
  if (!res?.ok) { $('#calStatus').className = 'err'; $('#calStatus').textContent = res?.error || 'Failed'; return; }
  const c = calFromOutlook(res.result);
  cfg.calendar = normalizeCalendar({ ...cfg.calendar, weekStartDay: c.weekStartDay, firstWeekOfYear: c.firstWeekOfYear, workDays: c.workDays });
  $('#calStatus').className = 'ok';
  $('#calStatus').textContent = '✓ Taken from Outlook.';
  save(true);
}
function wireCalendar() {
  document.querySelectorAll('input[name=calMode]').forEach((r) => r.addEventListener('change', () => {
    cfg.calendar.mode = r.value; save(true);
    if (r.value === 'outlook' && cfg.source.type === 'owa') readOutlookCalendar();
  }));
  $('#calWeekStart').addEventListener('change', (e) => { cfg.calendar.weekStartDay = Number(e.target.value); save(); });
  $('#calFirstWeek').addEventListener('change', (e) => { cfg.calendar.firstWeekOfYear = e.target.value; save(); });
  $('#calWorkDays').addEventListener('change', (e) => {
    const d = Number(e.target.dataset.wd);
    cfg.calendar.workDays = e.target.checked ? cfg.calendar.workDays | (1 << d) : cfg.calendar.workDays & ~(1 << d);
    save();
  });
  $('#calRead').addEventListener('click', readOutlookCalendar);
  $('#theme').addEventListener('change', (e) => { cfg.ui.theme = e.target.value; applyTheme(cfg.ui.theme); save(); });
}

// ---- people ------------------------------------------------------------------
function groupsOf(pid) {
  return cfg.groups.filter((g) => g.memberIds.includes(pid)).map((g) => g.name);
}

function renderPeople() {
  $('#peopleCount').textContent = `(${cfg.persons.length})`;
  const sorted = [...cfg.persons].sort((a, b) => a.name.localeCompare(b.name));
  $('#peopleTable tbody').innerHTML = sorted.map((p) => `<tr data-id="${esc(p.id)}">
    <td><input data-f="name" value="${esc(p.name)}" aria-label="Name"></td>
    <td><input data-f="email" type="email" value="${esc(p.email)}" aria-label="Email"></td>
    <td class="muted">${esc(groupsOf(p.id).join(', ') || '—')}</td>
    <td><button type="button" class="link" data-del aria-label="Remove ${esc(p.name)}">Remove</button></td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">No people yet – add some on the right.</td></tr>';
  $('#bulkGroup').innerHTML = '<option value="">— none —</option>'
    + cfg.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
}

function wirePeople() {
  $('#peopleTable').addEventListener('input', (e) => {
    const id = e.target.closest('tr')?.dataset.id;
    const p = cfg.persons.find((x) => x.id === id);
    if (!p || !e.target.dataset.f) return;
    p[e.target.dataset.f] = e.target.value.trim();
    save();
  });
  $('#peopleTable').addEventListener('click', (e) => {
    if (!e.target.matches('[data-del]')) return;
    const id = e.target.closest('tr').dataset.id;
    cfg.persons = cfg.persons.filter((p) => p.id !== id);
    cfg.groups.forEach((g) => { g.memberIds = g.memberIds.filter((m) => m !== id); });
    save(true);
  });
  $('#bulkAdd').addEventListener('click', () => {
    const parsed = parsePersons($('#bulk').value);
    const gid = $('#bulkGroup').value;
    const group = cfg.groups.find((g) => g.id === gid);
    let added = 0;
    for (const n of parsed) {
      let p = cfg.persons.find((x) => x.email.toLowerCase() === n.email.toLowerCase());
      if (!p) { p = { id: uid('p'), ...n }; cfg.persons.push(p); added++; }
      if (group && !group.memberIds.includes(p.id)) group.memberIds.push(p.id);
    }
    $('#bulkMsg').textContent = parsed.length ? `${added} added, ${parsed.length - added} already known.` : 'No email addresses found.';
    if (parsed.length) { $('#bulk').value = ''; save(true); }
  });
}

// ---- groups ------------------------------------------------------------------
function renderGroups() {
  const persons = [...cfg.persons].sort((a, b) => a.name.localeCompare(b.name));
  $('#groups').innerHTML = cfg.groups.map((g) => `<div class="card" data-id="${esc(g.id)}">
    <div class="card-head">
      <input class="name" data-f="name" value="${esc(g.name)}" aria-label="Group name">
      <label class="muted">Minimum available <input data-f="minAvailable" type="number" min="0" style="width:70px" value="${g.minAvailable || 0}"></label>
      <span class="muted">${g.memberIds.length} members</span>
      <button type="button" class="link" data-del>Delete group</button>
    </div>
    <div class="members checks">${persons.map((p) => `<label><input type="checkbox" data-member="${esc(p.id)}" ${g.memberIds.includes(p.id) ? 'checked' : ''}>${esc(p.name)}</label>`).join('') || '<span class="muted">Add people first.</span>'}</div>
  </div>`).join('') || '<p class="muted">No groups yet.</p>';
}

function wireGroups() {
  const box = $('#groups');
  box.addEventListener('input', (e) => {
    const g = cfg.groups.find((x) => x.id === e.target.closest('.card')?.dataset.id);
    if (!g) return;
    if (e.target.dataset.f === 'name') { g.name = e.target.value; save(); }
    if (e.target.dataset.f === 'minAvailable') { g.minAvailable = Number(e.target.value) || 0; save(); }
  });
  box.addEventListener('change', (e) => {
    const g = cfg.groups.find((x) => x.id === e.target.closest('.card')?.dataset.id);
    const pid = e.target.dataset.member;
    if (!g || !pid) return;
    g.memberIds = e.target.checked ? [...new Set([...g.memberIds, pid])] : g.memberIds.filter((m) => m !== pid);
    save();
    e.target.closest('.card').querySelector('.card-head span.muted').textContent = `${g.memberIds.length} members`;
  });
  box.addEventListener('click', (e) => {
    if (!e.target.matches('[data-del]')) return;
    const id = e.target.closest('.card').dataset.id;
    const g = cfg.groups.find((x) => x.id === id);
    if (!confirm(`Delete group "${g.name}"? People stay in the list.`)) return;
    cfg.groups = cfg.groups.filter((x) => x.id !== id);
    cfg.profiles.forEach((p) => { p.groupIds = p.groupIds.filter((x) => x !== id); });
    save(true);
  });
  $('#addGroup').addEventListener('click', () => {
    cfg.groups.push({ id: uid('g'), name: 'New group', memberIds: [], minAvailable: 0 });
    save(true);
  });
}

// ---- profiles ----------------------------------------------------------------
function renderProfiles() {
  $('#profiles').innerHTML = cfg.profiles.map((p) => `<div class="card" data-id="${esc(p.id)}">
    <div class="card-head">
      <input class="name" data-f="name" value="${esc(p.name)}" aria-label="Profile name">
      ${p.id === cfg.activeProfileId ? '<span class="muted">(active)</span>' : ''}
      <button type="button" data-dup>Duplicate</button>
      <button type="button" class="link" data-del ${cfg.profiles.length < 2 ? 'disabled' : ''}>Delete</button>
    </div>
    <div class="form">
      <label>Groups (none = all)
        <span class="checks">${cfg.groups.map((g) => `<label><input type="checkbox" data-group="${esc(g.id)}" ${p.groupIds.includes(g.id) ? 'checked' : ''}>${esc(g.name)}</label>`).join('')}</span>
      </label>
      <label>Entry types
        <span class="checks">${STATUSES.map((s) => `<label><input type="checkbox" data-status="${s}" ${p.statuses.includes(s) ? 'checked' : ''}>${esc(STATUS_LABELS[s])}</label>`).join('')}</span>
      </label>
      <label>Minimum entry length (hours)
        <input data-f="minHours" type="number" min="0" max="240" step="0.5" value="${p.minHours}"></label>
      <label>Subject contains (comma separated)
        <input data-f="includeKeywords" value="${esc(p.includeKeywords)}" placeholder="Urlaub, vacation, holiday"></label>
      <label>Subject excludes (comma separated)
        <input data-f="excludeKeywords" value="${esc(p.excludeKeywords)}" placeholder="tentative, optional"></label>
      <label>Entries without visible subject
        <select data-f="unknownSubject">
          <option value="keep" ${p.unknownSubject === 'keep' ? 'selected' : ''}>keep (subject filters ignored)</option>
          <option value="drop" ${p.unknownSubject === 'drop' ? 'selected' : ''}>hide when "subject contains" is set</option>
        </select></label>
      <label>Working day (for half-day detection)
        <span class="inline"><input data-f="workdayStart" type="number" min="0" max="23" value="${p.workdayStart}" style="width:70px"> –
        <input data-f="workdayEnd" type="number" min="1" max="24" value="${p.workdayEnd}" style="width:70px"> h</span></label>
      <label>Columns
        <select data-f="granularity">
          <option value="day" ${p.granularity === 'day' ? 'selected' : ''}>Days</option>
          <option value="week" ${p.granularity === 'week' ? 'selected' : ''}>Weeks (most compressed)</option>
        </select></label>
      <label>Range (weeks)
        <input data-f="rangeWeeks" type="number" min="1" max="104" value="${p.rangeWeeks}"></label>
      <label>Start (weeks from this week)
        <input data-f="startOffsetWeeks" type="number" min="-52" max="52" value="${p.startOffsetWeeks}"></label>
      <label class="inline"><input data-f="showWeekends" type="checkbox" ${p.showWeekends ? 'checked' : ''}> Show weekends</label>
      <label class="inline"><input data-f="hideEmpty" type="checkbox" ${p.hideEmpty ? 'checked' : ''}> Only people with entries</label>
    </div>
  </div>`).join('');
}

function wireProfiles() {
  const box = $('#profiles');
  const profileOf = (el) => cfg.profiles.find((x) => x.id === el.closest('.card')?.dataset.id);
  const NUM = new Set(['minHours', 'workdayStart', 'workdayEnd', 'rangeWeeks', 'startOffsetWeeks']);
  const onField = (e) => {
    const p = profileOf(e.target);
    if (!p) return;
    const f = e.target.dataset.f;
    if (f) {
      if (e.target.type === 'checkbox') p[f] = e.target.checked;
      else if (NUM.has(f)) { if (e.target.value === '') return; p[f] = Number(e.target.value); } else p[f] = e.target.value;
      save();
    } else if (e.target.dataset.group) {
      const id = e.target.dataset.group;
      p.groupIds = e.target.checked ? [...new Set([...p.groupIds, id])] : p.groupIds.filter((x) => x !== id);
      save();
    } else if (e.target.dataset.status) {
      const s = new Set(p.statuses);
      e.target.checked ? s.add(e.target.dataset.status) : s.delete(e.target.dataset.status);
      p.statuses = STATUSES.filter((x) => s.has(x));
      save();
    }
  };
  box.addEventListener('input', (e) => { if (e.target.type !== 'checkbox') onField(e); });
  box.addEventListener('change', (e) => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') onField(e); });
  box.addEventListener('click', (e) => {
    const p = profileOf(e.target);
    if (!p) return;
    if (e.target.matches('[data-dup]')) {
      cfg.profiles.push({ ...structuredClone(p), id: uid('prof'), name: `${p.name} (copy)` });
      save(true);
    } else if (e.target.matches('[data-del]')) {
      if (!confirm(`Delete profile "${p.name}"?`)) return;
      cfg.profiles = cfg.profiles.filter((x) => x.id !== p.id);
      if (cfg.activeProfileId === p.id) cfg.activeProfileId = cfg.profiles[0].id;
      save(true);
    }
  });
  $('#addProfile').addEventListener('click', () => {
    cfg.profiles.push(defaultProfile({ name: 'New profile' }));
    save(true);
  });
}

// ---- backup ------------------------------------------------------------------
function wireBackup() {
  $('#export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }));
    a.download = 'team-calendar-config.json';
    a.click();
  });
  $('#import').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const imported = normalizeConfig(JSON.parse(await f.text()));
      if (!confirm(`Replace the current configuration with ${imported.persons.length} people, ${imported.groups.length} groups and ${imported.profiles.length} profiles?`)) return;
      cfg = imported;
      save(true);
    } catch (err) {
      alert(`Could not import: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  });
  $('#resetDemo').addEventListener('click', () => {
    if (!confirm('Replace everything with the demo configuration?')) return;
    cfg = demoConfig();
    save(true);
  });
}

function renderAll() {
  importer?.refresh();
  renderSource();
  renderCalendar();
  renderPeople();
  renderGroups();
  renderProfiles();
}

async function main() {
  cfg = await loadConfig();
  applyTheme(cfg.ui.theme);
  renderAll();
  wireCalendar();
  document.querySelectorAll('[role=tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  showTab(location.hash.slice(1) || 'source');
  document.querySelectorAll('input[name=source]').forEach((r) => r.addEventListener('change', () => {
    cfg.source = { ...cfg.source, type: r.value };
    save();
  }));
  $('#checkOwa').addEventListener('click', checkOwa);
  $('#openView').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openTeamView' }));
  wirePeople();
  wireGroups();
  wireProfiles();
  wireBackup();
  importer = initImport(() => cfg, save);
}

main();
