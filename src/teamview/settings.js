// Settings drawer inside the team view (no separate page / tab).
// Sections: Teams (members, directory search, import from Outlook), Views, General, Backup.
import { applyTheme } from '../lib/theme.js';
import { icons } from '../lib/icons.js';
import { defaultProfile, demoConfig, normalizeCalendar, normalizeConfig, parsePersons, uid } from '../lib/config.js';
import { STATUSES, STATUS_LABELS } from '../lib/engine.js';
import { calFromOutlook } from '../lib/dates.js';
import { normName } from '../providers/owa.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RULES = {
  firstDay: 'Week with January 1 is week 1',
  firstFourDayWeek: 'First 4-day week (ISO 8601)',
  firstFullWeek: 'First full week',
};
const RANGES = [[2, '2 weeks'], [4, '4 weeks'], [8, '8 weeks'], [12, '3 months'], [26, '6 months'], [52, '12 months']];

function initials(name) {
  const parts = String(name).replace(/[^\p{L}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
}
function workDaysText(mask) {
  const on = WEEKDAYS.filter(([d]) => mask & (1 << d)).map(([, l]) => l);
  return on.join(', ') || 'none';
}

/**
 * @param {object} o
 * @param {() => object} o.getConfig  live config object (mutated in place)
 * @param {(opts?:{reload?:boolean}) => void} o.onChange  persist + re-render the main view
 * @param {(msg) => Promise<any>} o.send  extension messaging
 */
export function initSettings({ getConfig, setConfig, onChange, send }) {
  const root = document.getElementById('settingsDrawer');
  const backdrop = document.getElementById('settingsBackdrop');
  const body = root.querySelector('.s-body');
  const ui = {
    section: 'teams',
    teamId: null,
    viewId: null,
    teamMode: 'detail',   // detail | import
    memberFilter: '',
    showPaste: false,
    imp: null,            // import wizard state
  };
  const cfg = () => getConfig();

  let savedTimer;
  function changed(opts) {
    onChange(opts);
    const el = root.querySelector('#sSaved');
    el.textContent = 'Saved';
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { el.textContent = ''; }, 1500);
  }

  // ---- open / close ----------------------------------------------------------
  function open(section) {
    if (section) ui.section = section;
    if (!ui.teamId || !cfg().groups.some((g) => g.id === ui.teamId)) ui.teamId = cfg().groups[0]?.id || null;
    if (!ui.viewId || !cfg().profiles.some((p) => p.id === ui.viewId)) ui.viewId = cfg().activeProfileId;
    root.hidden = false; backdrop.hidden = false;
    requestAnimationFrame(() => { root.classList.add('open'); backdrop.classList.add('open'); });
    render();
    root.querySelector('#sClose').focus();
  }
  function close() {
    root.classList.remove('open'); backdrop.classList.remove('open');
    setTimeout(() => { root.hidden = true; backdrop.hidden = true; }, 180);
  }
  root.querySelector('#sClose').addEventListener('click', close);
  backdrop.addEventListener('click', close);
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest('.suggest-open')) close(); });
  root.querySelector('.s-nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-section]');
    if (!b) return;
    ui.section = b.dataset.section;
    render();
  });

  // ---- render dispatcher -----------------------------------------------------
  function render() {
    root.querySelectorAll('.s-nav [data-section]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.section === ui.section)));
    if (ui.section === 'teams') renderTeams();
    else if (ui.section === 'views') renderViews();
    else if (ui.section === 'general') renderGeneral();
    else renderBackup();
  }

  // =========================================================================
  // TEAMS
  // =========================================================================
  function team() { return cfg().groups.find((g) => g.id === ui.teamId); }
  function personById(id) { return cfg().persons.find((p) => p.id === id); }

  function dropOrphans() {
    const used = new Set(cfg().groups.flatMap((g) => g.memberIds));
    cfg().persons = cfg().persons.filter((p) => used.has(p.id));
  }

  function addPeople(list, t = team()) {
    let added = 0;
    for (const n of list) {
      if (!n?.email) continue;
      let p = cfg().persons.find((x) => x.email.toLowerCase() === n.email.toLowerCase());
      if (!p) { p = { id: uid('p'), name: n.name || n.email, email: n.email }; cfg().persons.push(p); }
      if (!t.memberIds.includes(p.id)) { t.memberIds.push(p.id); added++; }
    }
    return added;
  }

  function teamListHtml() {
    const groups = cfg().groups;
    return `<div class="s-list">
      <div class="s-list-items" role="listbox" aria-label="Teams">
        ${groups.map((g) => `<button type="button" class="s-item${g.id === ui.teamId && ui.teamMode === 'detail' ? ' active' : ''}" data-team="${esc(g.id)}" role="option" aria-selected="${g.id === ui.teamId}">
          <span class="s-item-name">${esc(g.name)}</span><span class="s-badge">${g.memberIds.length}</span></button>`).join('')
          || '<p class="s-muted s-pad">No teams yet.</p>'}
      </div>
      <div class="s-list-actions">
        <fluent-button id="tNew" size="small" appearance="subtle"><span slot="start" class="ic">${icons.add}</span>New team</fluent-button>
        <fluent-button id="tImport" size="small" appearance="primary"><span slot="start" class="ic">${icons.download}</span>Import from Outlook</fluent-button>
      </div>
    </div>`;
  }

  function renderTeams() {
    const t = team();
    let detail;
    if (ui.teamMode === 'import') detail = importHtml();
    else if (!t) {
      detail = `<div class="s-empty">
        <div class="s-empty-icon">${icons.people}</div>
        <h3>Create your first team</h3>
        <p class="s-muted">Take over a calendar group from Outlook (e.g. “Team: …”) or start an empty team and add people by name.</p>
        <div class="s-row"><fluent-button appearance="primary" data-act="import">Import from Outlook</fluent-button>
        <fluent-button data-act="new">New empty team</fluent-button></div></div>`;
    } else detail = teamDetailHtml(t);
    body.innerHTML = `<div class="s-split">${teamListHtml()}<div class="s-detail">${detail}</div></div>`;
    wireTeams();
  }

  function memberRows(t) {
    const q = normName(ui.memberFilter);
    const members = t.memberIds.map(personById).filter(Boolean)
      .filter((p) => !q || normName(`${p.name} ${p.email}`).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!members.length) return `<p class="s-muted s-pad">${t.memberIds.length ? 'No member matches the filter.' : 'No members yet – add people above.'}</p>`;
    return members.map((p) => `<div class="s-member" data-pid="${esc(p.id)}">
      <span class="s-avatar" aria-hidden="true">${esc(initials(p.name))}</span>
      <span class="s-member-text"><span class="s-member-name">${esc(p.name)}</span><span class="s-member-mail">${esc(p.email)}</span></span>
      <fluent-button size="small" appearance="subtle" icon-only data-remove="${esc(p.id)}" aria-label="Remove ${esc(p.name)} from team" title="Remove from team"><span class="ic">${icons.dismiss}</span></fluent-button>
    </div>`).join('');
  }

  function teamDetailHtml(t) {
    const owa = cfg().source.type === 'owa';
    return `<div class="s-detail-head">
        <input class="s-title-input" id="tName" value="${esc(t.name)}" aria-label="Team name">
        <fluent-button size="small" appearance="subtle" id="tDelete" class="danger"><span slot="start" class="ic">${icons.delete}</span>Delete team</fluent-button>
      </div>
      <div class="s-card">
        <div class="s-field-row">
          <label class="s-field"><span>Minimum available</span>
            <input id="tMin" type="number" min="0" max="999" value="${t.minAvailable || 0}" class="s-num"></label>
          <p class="s-hint">Days with fewer available members get a red ▲ in the chart. 0 = off.</p>
        </div>
      </div>
      <div class="s-card">
        <h4>Add people</h4>
        <div class="s-suggest" id="tSuggestWrap">
          <span class="ic s-input-ic">${icons.search}</span>
          <input id="tSearch" type="search" autocomplete="off" placeholder="${owa ? 'Type a name or email – searches your company directory' : 'Name <email@company.com>'}" aria-label="Add person">
          <div class="s-suggest-list" id="tSuggest" role="listbox" hidden></div>
        </div>
        <div class="s-row s-gap-top">
          <button type="button" class="s-link" id="tPasteToggle">${ui.showPaste ? 'Hide list input' : 'Paste a list of addresses…'}</button>
        </div>
        ${ui.showPaste ? `<div class="s-paste">
          <textarea id="tPaste" rows="5" placeholder="One per line, e.g. an Outlook To-line:&#10;Anna Becker <anna.becker@company.com>; ben@company.com"></textarea>
          <div class="s-row"><fluent-button size="small" appearance="primary" id="tPasteAdd">Add to team</fluent-button><span class="s-muted" id="tPasteMsg"></span></div>
        </div>` : ''}
      </div>
      <div class="s-card s-card-flush">
        <div class="s-card-head">
          <h4>Members <span class="s-badge">${t.memberIds.length}</span></h4>
          ${t.memberIds.length > 6 ? `<input id="tFilter" type="search" class="s-filter" placeholder="Filter members…" value="${esc(ui.memberFilter)}" aria-label="Filter members">` : ''}
        </div>
        <div class="s-members" id="tMembers">${memberRows(t)}</div>
      </div>`;
  }

  let searchSeq = 0;
  async function runSearch(q) {
    const list = root.querySelector('#tSuggest');
    const wrap = root.querySelector('#tSuggestWrap');
    if (!list) return;
    const seq = ++searchSeq;
    const parsed = parsePersons(q);
    let items = parsed.map((p) => ({ ...p, source: 'typed' }));
    if (cfg().source.type === 'owa' && q.trim().length >= 2 && !parsed.length) {
      list.innerHTML = '<div class="s-suggest-msg">Searching…</div>'; list.hidden = false; wrap.classList.add('suggest-open');
      try { items = (await send({ type: 'owaFindPeople', query: q.trim() })).map((p) => ({ ...p, source: 'dir' })); } catch (e) {
        if (seq !== searchSeq) return;
        list.innerHTML = `<div class="s-suggest-msg err">${esc(e.message)}</div>`;
        return;
      }
    }
    if (seq !== searchSeq) return;
    const t = team();
    const inTeam = new Set(t.memberIds.map((id) => personById(id)?.email.toLowerCase()));
    if (!q.trim()) { list.hidden = true; wrap.classList.remove('suggest-open'); return; }
    list.innerHTML = items.length ? items.map((p, i) => `<button type="button" class="s-suggest-item" role="option" data-i="${i}" ${inTeam.has(p.email.toLowerCase()) ? 'disabled' : ''}>
        <span class="s-avatar sm">${esc(initials(p.name))}</span><span class="s-member-text"><span class="s-member-name">${esc(p.name)}</span><span class="s-member-mail">${esc(p.email)}</span></span>
        ${inTeam.has(p.email.toLowerCase()) ? '<span class="s-badge">in team</span>' : `<span class="ic">${icons.add}</span>`}</button>`).join('')
      : `<div class="s-suggest-msg">${cfg().source.type === 'owa' ? 'No match in the directory.' : 'Enter an email address.'}</div>`;
    list._items = items;
    list.hidden = false; wrap.classList.add('suggest-open');
  }

  function refreshMembers() {
    const t = team();
    const m = root.querySelector('#tMembers');
    if (m) m.innerHTML = memberRows(t);
    root.querySelectorAll('.s-card-head .s-badge').forEach((b) => { b.textContent = t.memberIds.length; });
    const item = root.querySelector(`.s-item[data-team="${CSS.escape(t.id)}"] .s-badge`);
    if (item) item.textContent = t.memberIds.length;
  }

  function wireTeams() {
    const $ = (s) => root.querySelector(s);
    body.querySelectorAll('[data-team]').forEach((b) => b.addEventListener('click', () => {
      ui.teamId = b.dataset.team; ui.teamMode = 'detail'; ui.memberFilter = ''; renderTeams();
    }));
    const newTeam = () => {
      const g = { id: uid('g'), name: 'New team', memberIds: [], minAvailable: 0 };
      cfg().groups.push(g); ui.teamId = g.id; ui.teamMode = 'detail';
      changed(); renderTeams();
      root.querySelector('#tName')?.select();
    };
    const startImport = () => { ui.teamMode = 'import'; ui.imp = null; renderTeams(); loadImport(); };
    $('#tNew')?.addEventListener('click', newTeam);
    $('#tImport')?.addEventListener('click', startImport);
    body.querySelector('[data-act="new"]')?.addEventListener('click', newTeam);
    body.querySelector('[data-act="import"]')?.addEventListener('click', startImport);
    if (ui.teamMode === 'import') { wireImport(); return; }
    if (!team()) return;
    const t = new Proxy({}, { get: (_, k) => team()[k], set: (_, k, v) => { team()[k] = v; return true; } }); // always the live team
    $('#tName').addEventListener('input', (e) => {
      t.name = e.target.value;
      const n = root.querySelector(`.s-item[data-team="${CSS.escape(t.id)}"] .s-item-name`);
      if (n) n.textContent = t.name;
      changed();
    });
    $('#tMin').addEventListener('input', (e) => { t.minAvailable = Math.max(0, Number(e.target.value) || 0); changed(); });
    $('#tDelete').addEventListener('click', () => {
      if (!confirm(`Delete team "${t.name}"? Its members stay in other teams they belong to.`)) return;
      cfg().groups = cfg().groups.filter((g) => g.id !== t.id);
      cfg().profiles.forEach((p) => { p.groupIds = p.groupIds.filter((x) => x !== t.id); });
      dropOrphans();
      ui.teamId = cfg().groups[0]?.id || null;
      changed({ reload: true }); renderTeams();
    });
    let st;
    $('#tSearch').addEventListener('input', (e) => { clearTimeout(st); const v = e.target.value; st = setTimeout(() => runSearch(v), 250); });
    $('#tSearch').addEventListener('keydown', (e) => {
      const list = $('#tSuggest');
      if (e.key === 'Enter') { e.preventDefault(); list.querySelector('.s-suggest-item:not([disabled])')?.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.s-suggest-item:not([disabled])')?.focus(); }
      if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); list.hidden = true; $('#tSuggestWrap').classList.remove('suggest-open'); }
    });
    $('#tSuggest').addEventListener('click', (e) => {
      const b = e.target.closest('.s-suggest-item');
      if (!b || b.disabled) return;
      const p = $('#tSuggest')._items[Number(b.dataset.i)];
      addPeople([p], team());
      $('#tSearch').value = ''; $('#tSuggest').hidden = true; $('#tSuggestWrap').classList.remove('suggest-open');
      $('#tSearch').focus();
      changed({ reload: true }); refreshMembers();
    });
    $('#tSuggest').addEventListener('keydown', (e) => {
      const items = [...$('#tSuggest').querySelectorAll('.s-suggest-item:not([disabled])')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); i <= 0 ? $('#tSearch').focus() : items[i - 1].focus(); }
    });
    $('#tPasteToggle').addEventListener('click', () => { ui.showPaste = !ui.showPaste; renderTeams(); });
    $('#tPasteAdd')?.addEventListener('click', () => {
      const parsed = parsePersons($('#tPaste').value);
      const n = addPeople(parsed, team());
      $('#tPasteMsg').textContent = parsed.length ? `${n} added${parsed.length - n ? `, ${parsed.length - n} already in team` : ''}.` : 'No email addresses found.';
      if (n) { $('#tPaste').value = ''; changed({ reload: true }); refreshMembers(); }
    });
    $('#tFilter')?.addEventListener('input', (e) => { ui.memberFilter = e.target.value; refreshMembers(); });
    $('#tMembers').addEventListener('click', (e) => {
      const id = e.target.closest('[data-remove]')?.dataset.remove;
      if (!id) return;
      t.memberIds = t.memberIds.filter((m) => m !== id);
      dropOrphans();
      changed({ reload: true }); refreshMembers();
    });
  }

  // ---- import from Outlook (inside Teams) ------------------------------------
  function importHtml() {
    const s = ui.imp;
    const head = `<div class="s-detail-head"><h3 class="s-h">Import from Outlook</h3>
      <fluent-button size="small" appearance="subtle" id="iBack">Cancel</fluent-button></div>`;
    if (!s || s.loading) return `${head}<div class="s-card"><fluent-spinner size="small"></fluent-spinner> Reading your Outlook calendar list…</div>`;
    if (s.error) return `${head}<div class="s-card"><p class="err">${esc(s.error)}</p><fluent-button id="iRetry">Try again</fluent-button></div>`;
    const q = normName(s.filter);
    const entries = s.entries.filter((e) => !q || normName(`${e.name} ${e.groups.join(' ')}`).includes(q));
    const target = s.target;
    return `${head}
      <div class="s-card">
        <h4><span class="s-step">1</span>Choose Outlook groups</h4>
        <div class="s-chips">${s.groups.map((g) => `<button type="button" class="s-chip" data-g="${esc(g.name)}" aria-pressed="${s.selectedGroups.has(g.name)}">${esc(g.name)} <span class="s-muted">${g.entries.length}</span></button>`).join('')}</div>
        ${s.note ? `<p class="s-hint">${esc(s.note)}</p>` : ''}
      </div>
      ${s.selectedGroups.size ? `<div class="s-card s-card-flush">
        <div class="s-card-head"><h4><span class="s-step">2</span>Choose people <span class="s-badge">${s.selected.size} / ${s.entries.length}</span></h4>
          <input id="iFilter" type="search" class="s-filter" placeholder="Filter…" value="${esc(s.filter)}" aria-label="Filter entries">
          <button type="button" class="s-link" id="iAll">All</button><button type="button" class="s-link" id="iNone">None</button></div>
        <div class="s-members s-scroll">${entries.map((e) => `<label class="s-member s-check">
          <input type="checkbox" data-k="${esc(e.key)}" ${s.selected.has(e.key) ? 'checked' : ''}>
          <span class="s-avatar sm">${esc(initials(e.name))}</span>
          <span class="s-member-text"><span class="s-member-name">${esc(e.name)}</span><span class="s-member-mail">${esc(e.email || e.groups.join(', '))}</span></span></label>`).join('') || '<p class="s-muted s-pad">Nothing matches.</p>'}</div>
      </div>
      <div class="s-card">
        <h4><span class="s-step">3</span>Add to team</h4>
        <div class="s-row">
          <select id="iTarget" aria-label="Target team">
            <option value="__new" ${target === '__new' ? 'selected' : ''}>New team</option>
            ${cfg().groups.map((g) => `<option value="${esc(g.id)}" ${target === g.id ? 'selected' : ''}>${esc(g.name)} (${g.memberIds.length})</option>`).join('')}
          </select>
          ${target === '__new' ? `<input id="iNewName" value="${esc(s.newName)}" placeholder="Team name" aria-label="New team name">` : ''}
          <fluent-button appearance="primary" id="iGo" ${s.busy ? 'disabled' : ''}>${s.busy ? 'Importing…' : `Import ${s.selected.size} ${s.selected.size === 1 ? 'person' : 'people'}`}</fluent-button>
        </div>
        ${s.result || ''}
      </div>` : ''}`;
  }

  async function loadImport() {
    ui.imp = { loading: true };
    try {
      const r = await send({ type: 'owaCalendarGroups' });
      const notes = [];
      if (!r.onCalendarPage) notes.push('Open the calendar in Outlook to also see "Team: …" groups.');
      if (r.collapsed?.length) notes.push(`Collapsed in Outlook (expand them there, then reopen): ${r.collapsed.join(', ')}.`);
      ui.imp = {
        groups: r.groups, selectedGroups: new Set(), entries: [], selected: new Set(), filter: '',
        target: '__new', newName: '', note: notes.join(' '), busy: false, result: '',
      };
    } catch (e) {
      ui.imp = { error: `${e.message}` };
    }
    if (ui.section === 'teams' && ui.teamMode === 'import') renderTeams();
  }

  function rebuildImportEntries() {
    const s = ui.imp;
    const map = new Map();
    for (const g of s.groups) {
      if (!s.selectedGroups.has(g.name)) continue;
      for (const e of g.entries) {
        const k = normName(e.name);
        const cur = map.get(k);
        if (cur) { cur.groups.push(g.name); cur.email = cur.email || e.email; } else map.set(k, { key: k, name: e.name, email: e.email, groups: [g.name] });
      }
    }
    const prev = new Set(s.entries.map((e) => e.key));
    s.entries = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    s.entries.forEach((e) => { if (!prev.has(e.key)) s.selected.add(e.key); });
    for (const k of [...s.selected]) if (!map.has(k)) s.selected.delete(k);
    if (!s.newName && s.selectedGroups.size) s.newName = [...s.selectedGroups][0].replace(/^Team:\s*/i, 'Team ');
  }

  function wireImport() {
    const $ = (s) => root.querySelector(s);
    const s = ui.imp;
    $('#iBack')?.addEventListener('click', () => { ui.teamMode = 'detail'; renderTeams(); });
    $('#iRetry')?.addEventListener('click', () => { renderTeams(); loadImport(); });
    if (!s || s.loading || s.error) return;
    body.querySelectorAll('.s-chip[data-g]').forEach((b) => b.addEventListener('click', () => {
      const n = b.dataset.g;
      s.selectedGroups.has(n) ? s.selectedGroups.delete(n) : s.selectedGroups.add(n);
      rebuildImportEntries(); s.result = ''; renderTeams();
    }));
    $('#iFilter')?.addEventListener('input', (e) => {
      s.filter = e.target.value;
      const pos = e.target.selectionStart;
      renderTeams();
      const f = root.querySelector('#iFilter'); f.focus(); f.setSelectionRange(pos, pos);
    });
    $('#iAll')?.addEventListener('click', () => {
      const q = normName(s.filter);
      s.entries.filter((e) => !q || normName(`${e.name} ${e.groups.join(' ')}`).includes(q)).forEach((e) => s.selected.add(e.key));
      renderTeams();
    });
    $('#iNone')?.addEventListener('click', () => { s.selected.clear(); renderTeams(); });
    body.querySelectorAll('input[data-k]').forEach((c) => c.addEventListener('change', () => {
      c.checked ? s.selected.add(c.dataset.k) : s.selected.delete(c.dataset.k);
      const badge = root.querySelector('.s-card-head .s-badge');
      if (badge) badge.textContent = `${s.selected.size} / ${s.entries.length}`;
      const go = root.querySelector('#iGo');
      if (go) go.textContent = `Import ${s.selected.size} ${s.selected.size === 1 ? 'person' : 'people'}`;
    }));
    $('#iTarget')?.addEventListener('change', (e) => { s.target = e.target.value; renderTeams(); });
    $('#iNewName')?.addEventListener('input', (e) => { s.newName = e.target.value; });
    $('#iGo')?.addEventListener('click', doImport);
  }

  async function doImport() {
    const s = ui.imp;
    const chosen = s.entries.filter((e) => s.selected.has(e.key));
    if (!chosen.length) { s.result = '<p class="err">Nothing selected.</p>'; renderTeams(); return; }
    s.busy = true; renderTeams();
    try {
      const byName = new Map(cfg().persons.map((p) => [normName(p.name), p]));
      const need = chosen.filter((e) => !e.email && !byName.has(e.key));
      const resolved = need.length ? await send({ type: 'owaResolvePeople', names: need.map((e) => e.name) }) : [];
      const resMap = new Map(resolved.map((r) => [normName(r.name), r]));
      let t;
      if (s.target === '__new') {
        const name = (s.newName || 'Imported team').trim();
        t = cfg().groups.find((g) => normName(g.name) === normName(name));
        if (!t) { t = { id: uid('g'), name, memberIds: [], minAvailable: 0 }; cfg().groups.push(t); }
      } else t = cfg().groups.find((g) => g.id === s.target);
      const list = [];
      const unresolved = [];
      for (const e of chosen) {
        const known = byName.get(e.key);
        const email = e.email || known?.email || resMap.get(e.key)?.email;
        if (!email) { unresolved.push(e.name); continue; }
        list.push({ name: e.name, email });
      }
      const n = addPeople(list, t);
      changed({ reload: true });
      ui.teamId = t.id; ui.teamMode = 'detail';
      renderTeams();
      const msg = root.querySelector('.s-detail');
      msg.insertAdjacentHTML('afterbegin', `<div class="s-banner ok">✓ ${n} added to “${esc(t.name)}”.${unresolved.length ? ` <span class="err">Not imported (no email found): ${esc(unresolved.join(', '))}</span>` : ''}</div>`);
    } catch (e) {
      s.busy = false; s.result = `<p class="err">${esc(e.message)}</p>`; renderTeams();
    }
  }

  // =========================================================================
  // VIEWS (filter profiles)
  // =========================================================================
  function view() { return cfg().profiles.find((p) => p.id === ui.viewId) || cfg().profiles[0]; }

  function renderViews() {
    const v = view();
    ui.viewId = v.id;
    const list = `<div class="s-list">
      <div class="s-list-items" role="listbox" aria-label="Views">
        ${cfg().profiles.map((p) => `<button type="button" class="s-item${p.id === v.id ? ' active' : ''}" data-view="${esc(p.id)}" role="option" aria-selected="${p.id === v.id}">
          <span class="s-item-name">${esc(p.name)}</span>${p.id === cfg().activeProfileId ? '<span class="s-badge brand">shown</span>' : ''}</button>`).join('')}
      </div>
      <div class="s-list-actions">
        <fluent-button id="vNew" size="small" appearance="subtle"><span slot="start" class="ic">${icons.add}</span>New view</fluent-button>
      </div></div>`;
    const seg = (name, val, opts) => `<div class="s-seg" data-seg="${name}">${opts.map(([k, l]) => `<button type="button" data-val="${k}" aria-pressed="${String(val) === String(k)}">${l}</button>`).join('')}</div>`;
    const detail = `<div class="s-detail-head">
        <input class="s-title-input" id="vName" value="${esc(v.name)}" aria-label="View name">
        ${v.id !== cfg().activeProfileId ? '<fluent-button size="small" appearance="primary" id="vUse">Show this view</fluent-button>' : ''}
        <fluent-button size="small" appearance="subtle" id="vDup"><span slot="start" class="ic">${icons.copy}</span>Duplicate</fluent-button>
        <fluent-button size="small" appearance="subtle" id="vDel" class="danger" ${cfg().profiles.length < 2 ? 'disabled' : ''}><span slot="start" class="ic">${icons.delete}</span>Delete</fluent-button>
      </div>
      <div class="s-card">
        <h4>What to show</h4>
        <div class="s-field"><span>Teams</span>
          <div class="s-chips">${cfg().groups.map((g) => `<button type="button" class="s-chip" data-vgroup="${esc(g.id)}" aria-pressed="${v.groupIds.includes(g.id)}">${esc(g.name)}</button>`).join('') || '<span class="s-muted">No teams yet.</span>'}</div>
          <span class="s-hint">${v.groupIds.length ? '' : 'None selected = all teams.'}</span></div>
        <div class="s-field"><span>Entry types</span>
          <div class="s-chips">${STATUSES.map((s) => `<button type="button" class="s-chip" data-vstatus="${s}" aria-pressed="${v.statuses.includes(s)}"><span class="dot" style="background:var(--s-${s})"></span>${esc(STATUS_LABELS[s])}</button>`).join('')}</div></div>
      </div>
      <div class="s-card">
        <h4>Entries</h4>
        <div class="s-grid">
          <label class="s-field"><span>Minimum length (hours)</span><input data-f="minHours" type="number" min="0" max="240" step="0.5" value="${v.minHours}" class="s-num"></label>
          <label class="s-field"><span>Subject contains</span><input data-f="includeKeywords" value="${esc(v.includeKeywords)}" placeholder="e.g. Urlaub, vacation"></label>
          <label class="s-field"><span>Subject does not contain</span><input data-f="excludeKeywords" value="${esc(v.excludeKeywords)}" placeholder="e.g. optional"></label>
        </div>
      </div>
      <div class="s-card">
        <h4>Layout</h4>
        <div class="s-grid">
          <div class="s-field"><span>Columns</span>${seg('granularity', v.granularity, [['day', 'Days'], ['week', 'Weeks']])}</div>
          <label class="s-field"><span>Range</span><select data-f="rangeWeeks">${(RANGES.some(([w]) => w === v.rangeWeeks) ? RANGES : [...RANGES, [v.rangeWeeks, `${v.rangeWeeks} weeks`]]).map(([w, l]) => `<option value="${w}" ${w === v.rangeWeeks ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="s-field"><span>Starts (weeks from this week)</span><input data-f="startOffsetWeeks" type="number" min="-52" max="52" value="${v.startOffsetWeeks}" class="s-num"></label>
        </div>
        <div class="s-row s-gap-top">
          <label class="s-toggle"><input type="checkbox" data-f="showWeekends" ${v.showWeekends ? 'checked' : ''}><span class="s-switch"></span>Show non-work days</label>
          <label class="s-toggle"><input type="checkbox" data-f="hideEmpty" ${v.hideEmpty ? 'checked' : ''}><span class="s-switch"></span>Only people with entries</label>
        </div>
      </div>
      <details class="s-card s-adv">
        <summary>Advanced</summary>
        <div class="s-grid s-gap-top">
          <label class="s-field"><span>Working hours (half-day detection)</span>
            <span class="s-row"><input data-f="workdayStart" type="number" min="0" max="23" value="${v.workdayStart}" class="s-num"> – <input data-f="workdayEnd" type="number" min="1" max="24" value="${v.workdayEnd}" class="s-num"> h</span></label>
          <label class="s-field"><span>Entries without visible subject</span>
            <select data-f="unknownSubject">
              <option value="keep" ${v.unknownSubject === 'keep' ? 'selected' : ''}>Keep (subject filters ignored)</option>
              <option value="drop" ${v.unknownSubject === 'drop' ? 'selected' : ''}>Hide when “Subject contains” is set</option>
            </select></label>
        </div>
      </details>`;
    body.innerHTML = `<div class="s-split">${list}<div class="s-detail">${detail}</div></div>`;
    wireViews();
  }

  function wireViews() {
    const v = new Proxy({}, { get: (_, k) => view()[k], set: (_, k, val) => { view()[k] = val; return true; } }); // always the live view
    const $ = (s) => root.querySelector(s);
    body.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => { ui.viewId = b.dataset.view; renderViews(); }));
    $('#vNew').addEventListener('click', () => {
      const p = defaultProfile({ name: 'New view' });
      cfg().profiles.push(p); ui.viewId = p.id; changed(); renderViews(); root.querySelector('#vName').select();
    });
    $('#vName').addEventListener('input', (e) => {
      v.name = e.target.value;
      const n = root.querySelector(`.s-item[data-view="${CSS.escape(v.id)}"] .s-item-name`);
      if (n) n.textContent = v.name;
      changed();
    });
    $('#vUse')?.addEventListener('click', () => { cfg().activeProfileId = v.id; changed({ view: true }); renderViews(); });
    $('#vDup').addEventListener('click', () => {
      const p = { ...structuredClone(view()), id: uid('prof'), name: `${v.name} (copy)` };
      cfg().profiles.push(p); ui.viewId = p.id; changed(); renderViews();
    });
    $('#vDel').addEventListener('click', () => {
      if (cfg().profiles.length < 2 || !confirm(`Delete view "${v.name}"?`)) return;
      cfg().profiles = cfg().profiles.filter((p) => p.id !== v.id);
      if (cfg().activeProfileId === v.id) cfg().activeProfileId = cfg().profiles[0].id;
      ui.viewId = cfg().activeProfileId; changed({ view: true }); renderViews();
    });
    body.querySelectorAll('[data-vgroup]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.vgroup;
      v.groupIds = v.groupIds.includes(id) ? v.groupIds.filter((x) => x !== id) : [...v.groupIds, id];
      changed(); renderViews();
    }));
    body.querySelectorAll('[data-vstatus]').forEach((b) => b.addEventListener('click', () => {
      const set = new Set(v.statuses);
      set.has(b.dataset.vstatus) ? set.delete(b.dataset.vstatus) : set.add(b.dataset.vstatus);
      v.statuses = STATUSES.filter((x) => set.has(x));
      changed(); b.setAttribute('aria-pressed', String(set.has(b.dataset.vstatus)));
    }));
    body.querySelectorAll('.s-seg').forEach((seg) => seg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-val]');
      if (!b) return;
      v[seg.dataset.seg] = b.dataset.val;
      seg.querySelectorAll('[data-val]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      changed();
    }));
    const NUM = new Set(['minHours', 'workdayStart', 'workdayEnd', 'rangeWeeks', 'startOffsetWeeks']);
    body.querySelectorAll('[data-f]').forEach((el) => el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
      const f = el.dataset.f;
      if (el.type === 'checkbox') v[f] = el.checked;
      else if (NUM.has(f)) { if (el.value === '') return; v[f] = Number(el.value); } else v[f] = el.value;
      changed();
    }));
  }

  // =========================================================================
  // GENERAL
  // =========================================================================
  function renderGeneral() {
    const c = cfg();
    const cal = c.calendar;
    const auto = cal.mode === 'outlook';
    body.innerHTML = `<div class="s-single">
      <div class="s-card">
        <h4>Calendar data</h4>
        <div class="s-options">
          <label class="s-option"><input type="radio" name="src" value="owa" ${c.source.type === 'owa' ? 'checked' : ''}>
            <span><b>Outlook on the web</b><span class="s-hint">Uses your signed-in Outlook tab. No app registration needed.</span></span></label>
          <label class="s-option"><input type="radio" name="src" value="demo" ${c.source.type === 'demo' ? 'checked' : ''}>
            <span><b>Demo data</b><span class="s-hint">Generated sample entries to try things out.</span></span></label>
        </div>
        ${c.source.type === 'owa' ? '<div class="s-status" id="gConn"><fluent-spinner size="tiny"></fluent-spinner> Checking connection…</div>' : ''}
      </div>
      <div class="s-card">
        <h4>Calendar weeks</h4>
        <label class="s-toggle"><input type="checkbox" id="gCalAuto" ${auto ? 'checked' : ''}><span class="s-switch"></span>Same as my Outlook calendar</label>
        ${auto ? `<p class="s-summary">${DAY_NAMES[cal.weekStartDay]} start · ${RULES[cal.firstWeekOfYear]} · work days ${workDaysText(cal.workDays)}
            ${c.source.type === 'owa' ? '<button type="button" class="s-link" id="gCalRead">Read again</button>' : ''}</p><span class="s-muted" id="gCalMsg"></span>`
        : `<div class="s-grid s-gap-top">
            <label class="s-field"><span>First day of week</span><select id="gWeekStart">${[1, 0, 6, 2, 3, 4, 5].map((d) => `<option value="${d}" ${d === cal.weekStartDay ? 'selected' : ''}>${DAY_NAMES[d]}</option>`).join('')}</select></label>
            <label class="s-field"><span>Week numbering</span><select id="gRule">${Object.entries(RULES).map(([k, l]) => `<option value="${k}" ${k === cal.firstWeekOfYear ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            <div class="s-field"><span>Work days</span><div class="s-chips">${WEEKDAYS.map(([d, l]) => `<button type="button" class="s-chip" data-wd="${d}" aria-pressed="${!!(cal.workDays & (1 << d))}">${l}</button>`).join('')}</div></div>
          </div>`}
      </div>
      <div class="s-card">
        <h4>Appearance</h4>
        <div class="s-seg" id="gTheme">${[['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button type="button" data-val="${k}" aria-pressed="${c.ui.theme === k}">${l}</button>`).join('')}</div>
      </div>
    </div>`;
    wireGeneral();
    if (c.source.type === 'owa') checkConnection();
  }

  async function checkConnection() {
    const el = root.querySelector('#gConn');
    if (!el) return;
    try {
      const r = await send({ type: 'owaStatus' });
      if (!r.tab) { el.className = 's-status err'; el.innerHTML = `${icons.warning} ${esc(r.error || 'No Outlook tab found.')}`; return; }
      if (!r.hasAuth) { el.className = 's-status err'; el.innerHTML = `${icons.warning} Outlook tab found, but not ready – reload the Outlook tab once.`; return; }
      el.className = 's-status ok'; el.innerHTML = `${icons.check} Connected to your Outlook session.`;
    } catch (e) { el.className = 's-status err'; el.textContent = e.message; }
  }

  async function readOutlookCalendar() {
    const msg = root.querySelector('#gCalMsg');
    try {
      const c = calFromOutlook(await send({ type: 'owaUserOptions' }));
      cfg().calendar = normalizeCalendar({ ...cfg().calendar, mode: 'outlook', weekStartDay: c.weekStartDay, firstWeekOfYear: c.firstWeekOfYear, workDays: c.workDays });
      changed(); renderGeneral();
    } catch (e) { if (msg) { msg.className = 'err'; msg.textContent = e.message; } }
  }

  function wireGeneral() {
    const $ = (s) => root.querySelector(s);
    body.querySelectorAll('input[name=src]').forEach((r) => r.addEventListener('change', () => {
      cfg().source = { ...cfg().source, type: r.value };
      changed({ reload: true }); renderGeneral();
    }));
    $('#gCalAuto').addEventListener('change', (e) => {
      cfg().calendar.mode = e.target.checked ? 'outlook' : 'manual';
      changed(); renderGeneral();
      if (e.target.checked && cfg().source.type === 'owa') readOutlookCalendar();
    });
    $('#gCalRead')?.addEventListener('click', readOutlookCalendar);
    $('#gWeekStart')?.addEventListener('change', (e) => { cfg().calendar.weekStartDay = Number(e.target.value); changed(); });
    $('#gRule')?.addEventListener('change', (e) => { cfg().calendar.firstWeekOfYear = e.target.value; changed(); });
    body.querySelectorAll('[data-wd]').forEach((b) => b.addEventListener('click', () => {
      const d = Number(b.dataset.wd);
      cfg().calendar.workDays ^= (1 << d);
      b.setAttribute('aria-pressed', String(!!(cfg().calendar.workDays & (1 << d))));
      changed();
    }));
    $('#gTheme').addEventListener('click', (e) => {
      const b = e.target.closest('[data-val]');
      if (!b) return;
      cfg().ui.theme = b.dataset.val;
      applyTheme(cfg().ui.theme);
      $('#gTheme').querySelectorAll('[data-val]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      changed();
    });
  }

  // =========================================================================
  // BACKUP
  // =========================================================================
  function renderBackup() {
    const c = cfg();
    body.innerHTML = `<div class="s-single">
      <div class="s-card">
        <h4>Share or back up</h4>
        <p class="s-hint">Exports teams, people and views as a JSON file – colleagues can import it to get the same teams.</p>
        <div class="s-row">
          <fluent-button id="bExport"><span slot="start" class="ic">${icons.download}</span>Export configuration</fluent-button>
          <label class="s-filebtn"><span class="ic">${icons.upload}</span>Import configuration<input id="bImport" type="file" accept="application/json,.json"></label>
        </div>
        <p class="s-muted">${c.groups.length} teams · ${c.persons.length} people · ${c.profiles.length} views</p>
      </div>
      <div class="s-card">
        <h4>Start over</h4>
        <p class="s-hint">Replaces everything with the demo configuration.</p>
        <fluent-button id="bReset" class="danger">Reset to demo</fluent-button>
      </div>
    </div>`;
    root.querySelector('#bExport').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(cfg(), null, 2)], { type: 'application/json' }));
      a.download = 'team-calendar-config.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    root.querySelector('#bImport').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const imported = normalizeConfig(JSON.parse(await f.text()));
        if (!confirm(`Replace the current configuration with ${imported.groups.length} teams, ${imported.persons.length} people and ${imported.profiles.length} views?`)) return;
        setConfig(imported); ui.teamId = null; ui.viewId = null;
        changed({ reload: true, view: true }); renderBackup();
      } catch (err) { alert(`Could not import: ${err.message}`); } finally { e.target.value = ''; }
    });
    root.querySelector('#bReset').addEventListener('click', () => {
      if (!confirm('Replace everything with the demo configuration?')) return;
      setConfig(demoConfig()); ui.teamId = null; ui.viewId = null;
      changed({ reload: true, view: true }); renderBackup();
    });
  }

  return { open, close, isOpen: () => !root.hidden };
}
