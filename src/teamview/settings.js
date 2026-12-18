// Settings drawer inside the team view (no separate page / tab).
// Sections: Teams (members, directory search, import from Outlook), Views, General, Backup.
import { applyTheme } from '../lib/theme.js';
import { icons } from '../lib/icons.js';
import { SPONSOR_URL } from '../lib/links.js';
import { calendarKey, clearedConfig, defaultProfile, demoConfig, normalizeCalendar, normalizeConfig, parsePersons, uid } from '../lib/config.js';
import { STATUSES } from '../lib/engine.js';
import { t, weekdayName, LANGS } from '../lib/i18n.js';
import { calFromOutlook } from '../lib/dates.js';
import { normName } from '../providers/owa.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const RULE_KEYS = ['firstDay', 'firstFourDayWeek', 'firstFullWeek'];
const RANGE_WEEKS = [2, 4, 8, 12, 26, 52];
const rangeLabel = (w) => ([12, 26, 52].includes(w) ? t('range.months', { n: Math.round(w / 4.33) }) : t('range.weeks', { n: w }));
const statusLabel = (s) => t(`status.${s}`);
const LANG_NAMES = { en: 'English', de: 'Deutsch' }; // always in their own language
const tr = (key, vars) => t(key, vars); // for functions where `t` is a team

function initials(name) {
  const parts = String(name).replace(/[^\p{L}\s-]/gu, ' ').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
}
function workDaysText(mask) {
  const on = WEEK_ORDER.filter((d) => mask & (1 << d)).map((d) => weekdayName(d, 'short'));
  return on.join(', ') || t('s.none');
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
    el.textContent = t('s.saved');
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
  // On the document: re-rendered sections can drop the focus to <body>.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !root.hidden && !e.defaultPrevented && !e.target.closest?.('.suggest-open')) close();
  });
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
      // one person (= one calendar) per mailbox; teams only reference it
      let p = cfg().persons.find((x) => calendarKey(x.email) === calendarKey(n.email));
      if (!p) { p = { id: uid('p'), name: n.name || n.email.trim(), email: n.email.trim() }; cfg().persons.push(p); }
      if (!t.memberIds.includes(p.id)) { t.memberIds.push(p.id); added++; }
    }
    return added;
  }

  function teamListHtml() {
    const groups = cfg().groups;
    return `<div class="s-list">
      <div class="s-list-items" role="listbox" aria-label="${esc(t('s.nav.teams'))}">
        ${groups.map((g) => `<button type="button" class="s-item${g.id === ui.teamId && ui.teamMode === 'detail' ? ' active' : ''}" data-team="${esc(g.id)}" role="option" aria-selected="${g.id === ui.teamId}">
          <span class="s-item-name">${esc(g.name)}</span><span class="s-badge">${g.memberIds.length}</span></button>`).join('')
          || `<p class="s-muted s-pad">${esc(t('s.t.noTeams'))}</p>`}
      </div>
      <div class="s-list-actions">
        <fluent-button id="tNew" size="small" appearance="subtle"><span slot="start" class="ic">${icons.add}</span>${esc(t('s.t.new'))}</fluent-button>
        <fluent-button id="tImport" size="small" appearance="primary"><span slot="start" class="ic">${icons.download}</span>${esc(t('s.t.import'))}</fluent-button>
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
        <h3>${esc(tr('s.t.firstTitle'))}</h3>
        <p class="s-muted">${esc(tr('s.t.firstText'))}</p>
        <div class="s-row"><fluent-button appearance="primary" data-act="import">${esc(tr('s.t.import'))}</fluent-button>
        <fluent-button data-act="new">${esc(tr('s.t.newEmpty'))}</fluent-button></div></div>`;
    } else detail = teamDetailHtml(t);
    body.innerHTML = `<div class="s-split">${teamListHtml()}<div class="s-detail">${detail}</div></div>`;
    wireTeams();
  }

  function memberRows(t) {
    const q = normName(ui.memberFilter);
    const members = t.memberIds.map(personById).filter(Boolean)
      .filter((p) => !q || normName(`${p.name} ${p.email}`).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!members.length) return `<p class="s-muted s-pad">${esc(tr(t.memberIds.length ? 's.t.noMatch' : 's.t.noMembers'))}</p>`;
    return members.map((p) => `<div class="s-member" data-pid="${esc(p.id)}">
      <span class="s-avatar" aria-hidden="true">${esc(initials(p.name))}</span>
      <span class="s-member-text"><span class="s-member-name">${esc(p.name)}</span><span class="s-member-mail">${esc(p.email)}</span></span>
      <fluent-button size="small" appearance="subtle" icon-only data-remove="${esc(p.id)}" aria-label="${esc(tr('s.t.removeLabel', { name: p.name }))}" title="${esc(tr('s.t.remove'))}"><span class="ic">${icons.dismiss}</span></fluent-button>
    </div>`).join('');
  }

  function teamDetailHtml(t) {
    const owa = cfg().source.type === 'owa';
    return `<div class="s-detail-head">
        <input class="s-title-input" id="tName" value="${esc(t.name)}" aria-label="${esc(tr('s.t.name'))}">
        <fluent-button size="small" appearance="subtle" id="tDelete" class="danger"><span slot="start" class="ic">${icons.delete}</span>${esc(tr('s.t.delete'))}</fluent-button>
      </div>
      <div class="s-card">
        <div class="s-field-row">
          <label class="s-field"><span>${esc(tr('s.t.min'))}</span>
            <input id="tMin" type="number" min="0" max="999" value="${t.minAvailable || 0}" class="s-num"></label>
          <p class="s-hint">${esc(tr('s.t.minHint'))}</p>
        </div>
      </div>
      <div class="s-card">
        <h4>${esc(tr('s.t.add'))}</h4>
        <div class="s-suggest" id="tSuggestWrap">
          <span class="ic s-input-ic">${icons.search}</span>
          <input id="tSearch" type="search" autocomplete="off" placeholder="${esc(tr(owa ? 's.t.searchDir' : 's.t.searchManual'))}" aria-label="${esc(tr('s.t.addPerson'))}">
          <div class="s-suggest-list" id="tSuggest" role="listbox" hidden></div>
        </div>
        <div class="s-row s-gap-top">
          <button type="button" class="s-link" id="tPasteToggle">${esc(tr(ui.showPaste ? 's.t.pasteHide' : 's.t.pasteShow'))}</button>
        </div>
        ${ui.showPaste ? `<div class="s-paste">
          <textarea id="tPaste" rows="5" placeholder="${esc(tr('s.t.pastePh')).replace(/\n/g, '&#10;')}"></textarea>
          <div class="s-row"><fluent-button size="small" appearance="primary" id="tPasteAdd">${esc(tr('s.t.addToTeam'))}</fluent-button><span class="s-muted" id="tPasteMsg"></span></div>
        </div>` : ''}
      </div>
      <div class="s-card s-card-flush">
        <div class="s-card-head">
          <h4>${esc(tr('s.t.members'))} <span class="s-badge">${t.memberIds.length}</span></h4>
          ${t.memberIds.length > 6 ? `<input id="tFilter" type="search" class="s-filter" placeholder="${esc(tr('s.t.filterMembers'))}" value="${esc(ui.memberFilter)}" aria-label="${esc(tr('s.t.filterMembers'))}">` : ''}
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
      list.innerHTML = `<div class="s-suggest-msg">${esc(tr('s.t.searching'))}</div>`; list.hidden = false; wrap.classList.add('suggest-open');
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
        ${inTeam.has(p.email.toLowerCase()) ? `<span class="s-badge">${esc(tr('s.t.inTeam'))}</span>` : `<span class="ic">${icons.add}</span>`}</button>`).join('')
      : `<div class="s-suggest-msg">${esc(tr(cfg().source.type === 'owa' ? 's.t.noDir' : 's.t.enterEmail'))}</div>`;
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
      const g = { id: uid('g'), name: tr('s.t.new'), memberIds: [], minAvailable: 0 };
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
      if (!confirm(tr('s.t.confirmDelete', { name: t.name }))) return;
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
      $('#tPasteMsg').textContent = parsed.length ? `${tr('s.t.pasteAdded', { n })}${parsed.length - n ? tr('s.t.pasteDup', { n: parsed.length - n }) : ''}.` : tr('s.t.pasteNone');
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
    const head = `<div class="s-detail-head"><h3 class="s-h">${esc(t('s.t.import'))}</h3>
      <fluent-button size="small" appearance="subtle" id="iBack">${esc(t('s.i.cancel'))}</fluent-button></div>`;
    if (!s || s.loading) return `${head}<div class="s-card"><fluent-spinner size="small"></fluent-spinner> ${esc(t('s.i.loading'))}</div>`;
    if (s.error) return `${head}<div class="s-card"><p class="err">${esc(s.error)}</p><fluent-button id="iRetry">${esc(t('s.i.retry'))}</fluent-button></div>`;
    const q = normName(s.filter);
    const entries = s.entries.filter((e) => !q || normName(`${e.name} ${e.groups.join(' ')}`).includes(q));
    const target = s.target;
    return `${head}
      <div class="s-card">
        <h4><span class="s-step">1</span>${esc(t('s.i.step1'))}</h4>
        <div class="s-chips">${s.groups.map((g) => `<button type="button" class="s-chip" data-g="${esc(g.name)}" aria-pressed="${s.selectedGroups.has(g.name)}">${esc(g.name)} <span class="s-muted">${g.entries.length}</span></button>`).join('')}</div>
        ${s.note ? `<p class="s-hint">${esc(s.note)}</p>` : ''}
      </div>
      ${s.selectedGroups.size ? `<div class="s-card s-card-flush">
        <div class="s-card-head"><h4><span class="s-step">2</span>${esc(t('s.i.step2'))} <span class="s-badge">${s.selected.size} / ${s.entries.length}</span></h4>
          <input id="iFilter" type="search" class="s-filter" placeholder="${esc(t('s.i.filter'))}" value="${esc(s.filter)}" aria-label="${esc(t('s.i.filterLabel'))}">
          <button type="button" class="s-link" id="iAll">${esc(t('s.i.all'))}</button><button type="button" class="s-link" id="iNone">${esc(t('s.i.none'))}</button></div>
        <div class="s-members s-scroll">${entries.map((e) => `<label class="s-member s-check">
          <input type="checkbox" data-k="${esc(e.key)}" ${s.selected.has(e.key) ? 'checked' : ''}>
          <span class="s-avatar sm">${esc(initials(e.name))}</span>
          <span class="s-member-text"><span class="s-member-name">${esc(e.name)}</span><span class="s-member-mail">${esc(e.email || e.groups.join(', '))}</span></span></label>`).join('') || `<p class="s-muted s-pad">${esc(t('s.i.nothing'))}</p>`}</div>
      </div>
      <div class="s-card">
        <h4><span class="s-step">3</span>${esc(t('s.i.step3'))}</h4>
        <div class="s-row">
          <select id="iTarget" aria-label="${esc(t('s.i.target'))}">
            <option value="__new" ${target === '__new' ? 'selected' : ''}>${esc(t('s.i.newTeam'))}</option>
            ${cfg().groups.map((g) => `<option value="${esc(g.id)}" ${target === g.id ? 'selected' : ''}>${esc(g.name)} (${g.memberIds.length})</option>`).join('')}
          </select>
          ${target === '__new' ? `<input id="iNewName" value="${esc(s.newName)}" placeholder="${esc(t('s.t.name'))}" aria-label="${esc(t('s.i.newTeamName'))}">` : ''}
          <fluent-button appearance="primary" id="iGo" ${s.busy ? 'disabled' : ''}>${esc(s.busy ? t('s.i.importing') : t('s.i.go', { n: s.selected.size }))}</fluent-button>
        </div>
        ${s.result || ''}
      </div>` : ''}`;
  }

  async function loadImport() {
    ui.imp = { loading: true };
    try {
      const r = await send({ type: 'owaCalendarGroups' });
      const notes = [];
      if (!r.onCalendarPage) notes.push(t('s.i.noteCalendar'));
      if (r.collapsed?.length) notes.push(t('s.i.noteCollapsed', { list: r.collapsed.join(', ') }));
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
    if (!s.newName && s.selectedGroups.size) s.newName = [...s.selectedGroups][0].replace(/^Team:\s*/i, `${t('demo.team')} `);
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
      if (go) go.textContent = t('s.i.go', { n: s.selected.size });
    }));
    $('#iTarget')?.addEventListener('change', (e) => { s.target = e.target.value; renderTeams(); });
    $('#iNewName')?.addEventListener('input', (e) => { s.newName = e.target.value; });
    $('#iGo')?.addEventListener('click', doImport);
  }

  async function doImport() {
    const s = ui.imp;
    const chosen = s.entries.filter((e) => s.selected.has(e.key));
    if (!chosen.length) { s.result = `<p class="err">${esc(t('s.i.nothingSelected'))}</p>`; renderTeams(); return; }
    s.busy = true; renderTeams();
    try {
      const byName = new Map(cfg().persons.map((p) => [normName(p.name), p]));
      const need = chosen.filter((e) => !e.email && !byName.has(e.key));
      const resolved = need.length ? await send({ type: 'owaResolvePeople', names: need.map((e) => e.name) }) : [];
      const resMap = new Map(resolved.map((r) => [normName(r.name), r]));
      let tm;
      if (s.target === '__new') {
        const name = (s.newName || t('s.i.defaultName')).trim();
        tm = cfg().groups.find((g) => normName(g.name) === normName(name));
        if (!tm) { tm = { id: uid('g'), name, memberIds: [], minAvailable: 0 }; cfg().groups.push(tm); }
      } else tm = cfg().groups.find((g) => g.id === s.target);
      const list = [];
      const unresolved = [];
      for (const e of chosen) {
        const known = byName.get(e.key);
        const email = e.email || known?.email || resMap.get(e.key)?.email;
        if (!email) { unresolved.push(e.name); continue; }
        list.push({ name: e.name, email });
      }
      const n = addPeople(list, tm);
      changed({ reload: true });
      ui.teamId = tm.id; ui.teamMode = 'detail';
      renderTeams();
      const msg = root.querySelector('.s-detail');
      msg.insertAdjacentHTML('afterbegin', `<div class="s-banner ok">${esc(t('s.i.done', { n, team: tm.name }))}${unresolved.length ? ` <span class="err">${esc(t('s.i.unresolved', { list: unresolved.join(', ') }))}</span>` : ''}</div>`);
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
      <div class="s-list-items" role="listbox" aria-label="${esc(t('s.v.list'))}">
        ${cfg().profiles.map((p) => `<button type="button" class="s-item${p.id === v.id ? ' active' : ''}" data-view="${esc(p.id)}" role="option" aria-selected="${p.id === v.id}">
          <span class="s-item-name">${esc(p.name)}</span>${p.id === cfg().activeProfileId ? `<span class="s-badge brand">${esc(t('s.v.shown'))}</span>` : ''}</button>`).join('')}
      </div>
      <div class="s-list-actions">
        <fluent-button id="vNew" size="small" appearance="subtle"><span slot="start" class="ic">${icons.add}</span>${esc(t('s.v.new'))}</fluent-button>
      </div></div>`;
    const seg = (name, val, opts) => `<div class="s-seg" data-seg="${name}">${opts.map(([k, l]) => `<button type="button" data-val="${k}" aria-pressed="${String(val) === String(k)}">${l}</button>`).join('')}</div>`;
    const detail = `<div class="s-detail-head">
        <input class="s-title-input" id="vName" value="${esc(v.name)}" aria-label="${esc(t('s.v.name'))}">
        ${v.id !== cfg().activeProfileId ? `<fluent-button size="small" appearance="primary" id="vUse">${esc(t('s.v.use'))}</fluent-button>` : ''}
        <fluent-button size="small" appearance="subtle" id="vDup"><span slot="start" class="ic">${icons.copy}</span>${esc(t('s.v.dup'))}</fluent-button>
        <fluent-button size="small" appearance="subtle" id="vDel" class="danger" ${cfg().profiles.length < 2 ? 'disabled' : ''}><span slot="start" class="ic">${icons.delete}</span>${esc(t('s.v.del'))}</fluent-button>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.v.what'))}</h4>
        <div class="s-field"><span>${esc(t('s.v.teams'))}</span>
          <div class="s-chips">${cfg().groups.map((g) => `<button type="button" class="s-chip" data-vgroup="${esc(g.id)}" aria-pressed="${v.groupIds.includes(g.id)}">${esc(g.name)}</button>`).join('') || `<span class="s-muted">${esc(t('s.t.noTeams'))}</span>`}</div>
          <span class="s-hint">${v.groupIds.length ? '' : esc(t('s.v.allTeams'))}</span></div>
        <div class="s-field"><span>${esc(t('s.v.types'))}</span>
          <div class="s-chips">${STATUSES.map((s) => `<button type="button" class="s-chip" data-vstatus="${s}" aria-pressed="${v.statuses.includes(s)}"><span class="dot" style="background:var(--s-${s})"></span>${esc(statusLabel(s))}</button>`).join('')}</div></div>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.v.entries'))}</h4>
        <div class="s-grid">
          <label class="s-field"><span>${esc(t('s.v.minHours'))}</span><input data-f="minHours" type="number" min="0" max="240" step="0.5" value="${v.minHours}" class="s-num"></label>
          <label class="s-field"><span>${esc(t('s.v.inc'))}</span><input data-f="includeKeywords" value="${esc(v.includeKeywords)}" placeholder="${esc(t('s.v.incPh'))}"></label>
          <label class="s-field"><span>${esc(t('s.v.exc'))}</span><input data-f="excludeKeywords" value="${esc(v.excludeKeywords)}" placeholder="${esc(t('s.v.excPh'))}"></label>
        </div>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.v.layout'))}</h4>
        <div class="s-grid">
          <div class="s-field"><span>${esc(t('s.v.columns'))}</span>${seg('granularity', v.granularity, [['day', esc(t('cols.day'))], ['week', esc(t('cols.week'))]])}</div>
          <label class="s-field"><span>${esc(t('s.v.range'))}</span><select data-f="rangeWeeks">${(RANGE_WEEKS.includes(v.rangeWeeks) ? RANGE_WEEKS : [...RANGE_WEEKS, v.rangeWeeks]).map((w) => `<option value="${w}" ${w === v.rangeWeeks ? 'selected' : ''}>${esc(rangeLabel(w))}</option>`).join('')}</select></label>
          <label class="s-field"><span>${esc(t('s.v.start'))}</span><input data-f="startOffsetWeeks" type="number" min="-52" max="52" value="${v.startOffsetWeeks}" class="s-num"></label>
        </div>
        <div class="s-row s-gap-top">
          <label class="s-toggle"><input type="checkbox" data-f="showWeekends" ${v.showWeekends ? 'checked' : ''}><span class="s-switch"></span>${esc(t('s.v.nonwork'))}</label>
          <label class="s-toggle"><input type="checkbox" data-f="hideEmpty" ${v.hideEmpty ? 'checked' : ''}><span class="s-switch"></span>${esc(t('s.v.onlyEntries'))}</label>
        </div>
      </div>
      <details class="s-card s-adv">
        <summary>${esc(t('s.v.adv'))}</summary>
        <div class="s-grid s-gap-top">
          <label class="s-field"><span>${esc(t('s.v.hours'))}</span>
            <span class="s-row"><input data-f="workdayStart" type="number" min="0" max="23" value="${v.workdayStart}" class="s-num"> – <input data-f="workdayEnd" type="number" min="1" max="24" value="${v.workdayEnd}" class="s-num"> h</span></label>
          <label class="s-field"><span>${esc(t('s.v.unknown'))}</span>
            <select data-f="unknownSubject">
              <option value="keep" ${v.unknownSubject === 'keep' ? 'selected' : ''}>${esc(t('s.v.keep'))}</option>
              <option value="drop" ${v.unknownSubject === 'drop' ? 'selected' : ''}>${esc(t('s.v.drop'))}</option>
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
      const p = defaultProfile({ name: t('s.v.new') });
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
      const p = { ...structuredClone(view()), id: uid('prof'), name: t('s.v.copy', { name: v.name }) };
      cfg().profiles.push(p); ui.viewId = p.id; changed(); renderViews();
    });
    $('#vDel').addEventListener('click', () => {
      if (cfg().profiles.length < 2 || !confirm(t('s.v.confirmDel', { name: v.name }))) return;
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
        <h4>${esc(t('s.g.data'))}</h4>
        <div class="s-options">
          <label class="s-option"><input type="radio" name="src" value="owa" ${c.source.type === 'owa' ? 'checked' : ''}>
            <span><b>${esc(t('s.g.owa'))}</b><span class="s-hint">${esc(t('s.g.owaHint'))}</span></span></label>
          <label class="s-option"><input type="radio" name="src" value="demo" ${c.source.type === 'demo' ? 'checked' : ''}>
            <span><b>${esc(t('s.g.demo'))}</b><span class="s-hint">${esc(t('s.g.demoHint'))}</span></span></label>
        </div>
        ${c.source.type === 'owa' ? `<div class="s-status" id="gConn"><fluent-spinner size="tiny"></fluent-spinner> ${esc(t('s.g.checking'))}</div>` : ''}
      </div>
      <div class="s-card">
        <h4>${esc(t('s.g.weeks'))}</h4>
        <label class="s-toggle"><input type="checkbox" id="gCalAuto" ${auto ? 'checked' : ''}><span class="s-switch"></span>${esc(t('s.g.same'))}</label>
        ${auto ? `<p class="s-summary">${esc(t('s.g.summary', { day: weekdayName(cal.weekStartDay), rule: t(`s.rule.${cal.firstWeekOfYear}`), days: workDaysText(cal.workDays) }))}
            ${c.source.type === 'owa' ? `<button type="button" class="s-link" id="gCalRead">${esc(t('s.g.read'))}</button>` : ''}</p><span class="s-muted" id="gCalMsg"></span>`
        : `<div class="s-grid s-gap-top">
            <label class="s-field"><span>${esc(t('s.g.firstDay'))}</span><select id="gWeekStart">${[1, 0, 6, 2, 3, 4, 5].map((d) => `<option value="${d}" ${d === cal.weekStartDay ? 'selected' : ''}>${esc(weekdayName(d))}</option>`).join('')}</select></label>
            <label class="s-field"><span>${esc(t('s.g.numbering'))}</span><select id="gRule">${RULE_KEYS.map((k) => `<option value="${k}" ${k === cal.firstWeekOfYear ? 'selected' : ''}>${esc(t(`s.rule.${k}`))}</option>`).join('')}</select></label>
            <div class="s-field"><span>${esc(t('s.g.workDays'))}</span><div class="s-chips">${WEEK_ORDER.map((d) => `<button type="button" class="s-chip" data-wd="${d}" aria-pressed="${!!(cal.workDays & (1 << d))}">${esc(weekdayName(d, 'short'))}</button>`).join('')}</div></div>
          </div>`}
      </div>
      <div class="s-card">
        <h4>${esc(t('s.g.appearance'))}</h4>
        <div class="s-grid">
          <div class="s-field"><span>${esc(t('s.g.language'))}</span>
            <div class="s-seg" id="gLang">${[['auto', t('s.g.langAuto')], ...LANGS.map((k) => [k, LANG_NAMES[k]])].map(([k, l]) => `<button type="button" data-val="${k}" aria-pressed="${c.ui.lang === k}" ${k !== 'auto' ? `lang="${k}"` : ''}>${esc(l)}</button>`).join('')}</div></div>
          <div class="s-field"><span>${esc(t('s.g.theme'))}</span>
            <div class="s-seg" id="gTheme">${['auto', 'light', 'dark'].map((k) => `<button type="button" data-val="${k}" aria-pressed="${c.ui.theme === k}">${esc(t(`theme.${k}`))}</button>`).join('')}</div></div>
        </div>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.g.support'))}</h4>
        <p class="s-hint">${esc(t('s.g.supportHint'))}</p>
        <a id="gSponsor" class="s-sponsor" href="${SPONSOR_URL}" target="_blank" rel="noopener"><span class="heart">♥</span> ${esc(t('s.g.sponsor'))}</a>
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
      if (!r.tab) { el.className = 's-status err'; el.innerHTML = `${icons.warning} ${esc(r.error || t('s.g.noTab'))}`; return; }
      if (!r.hasAuth) { el.className = 's-status err'; el.innerHTML = `${icons.warning} ${esc(t('s.g.notReady'))}`; return; }
      el.className = 's-status ok'; el.innerHTML = `${icons.check} ${esc(t('s.g.connected'))}`;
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
    $('#gLang').addEventListener('click', (e) => {
      const b = e.target.closest('[data-val]');
      if (!b || cfg().ui.lang === b.dataset.val) return;
      cfg().ui.lang = b.dataset.val;
      changed({ lang: true }); // main view re-applies the language right away
      render();
    });
  }

  // =========================================================================
  // BACKUP
  // =========================================================================
  function renderBackup() {
    const c = cfg();
    body.innerHTML = `<div class="s-single">
      <div class="s-card">
        <h4>${esc(t('s.b.share'))}</h4>
        <p class="s-hint">${esc(t('s.b.hint'))}</p>
        <div class="s-row">
          <fluent-button id="bExport"><span slot="start" class="ic">${icons.download}</span>${esc(t('s.b.export'))}</fluent-button>
          <label class="s-filebtn"><span class="ic">${icons.upload}</span>${esc(t('s.b.import'))}<input id="bImport" type="file" accept="application/json,.json"></label>
        </div>
        <p class="s-muted">${esc(t('s.b.counts', { t: c.groups.length, p: c.persons.length, v: c.profiles.length }))}</p>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.b.clearTitle'))}</h4>
        <p class="s-hint">${esc(t('s.b.clearHint'))}</p>
        <fluent-button id="bClear" class="danger">${esc(t('s.b.clear'))}</fluent-button>
      </div>
      <div class="s-card">
        <h4>${esc(t('s.b.over'))}</h4>
        <p class="s-hint">${esc(t('s.b.overHint'))}</p>
        <fluent-button id="bReset" class="danger">${esc(t('s.b.reset'))}</fluent-button>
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
        if (!confirm(t('s.b.confirmImport', { t: imported.groups.length, p: imported.persons.length, v: imported.profiles.length }))) return;
        setConfig(imported); ui.teamId = null; ui.viewId = null;
        changed({ reload: true, view: true }); renderBackup();
      } catch (err) { alert(t('s.b.importFail', { msg: err.message })); } finally { e.target.value = ''; }
    });
    root.querySelector('#bClear').addEventListener('click', () => {
      if (!confirm(t('s.b.confirmClear', { t: c.groups.length, p: c.persons.length }))) return;
      setConfig(clearedConfig(cfg())); ui.teamId = null; ui.viewId = null;
      changed({ reload: true, view: true }); renderBackup();
    });
    root.querySelector('#bReset').addEventListener('click', () => {
      if (!confirm(t('s.b.confirmReset'))) return;
      setConfig(demoConfig()); ui.teamId = null; ui.viewId = null;
      changed({ reload: true, view: true }); renderBackup();
    });
  }

  return { open, close, isOpen: () => !root.hidden };
}
