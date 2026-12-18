// Settings drawer inside the team view (no separate page / tab).
// Sections: Teams (members, directory search, import from Outlook), Views, General, Backup.
import { applyTheme } from '../lib/theme.js';
import { icons } from '../lib/icons.js';
import { h, fill } from '../lib/dom.js';
import { SPONSOR_URL } from '../lib/links.js';
import { calendarKey, clearedConfig, defaultProfile, demoConfig, normalizeCalendar, normalizeConfig, parsePersons, uid } from '../lib/config.js';
import { STATUSES } from '../lib/engine.js';
import { t, weekdayName, LANGS } from '../lib/i18n.js';
import { calFromOutlook } from '../lib/dates.js';
import { normName } from '../providers/owa.js';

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
const ic = (name, slot) => h('span', { class: 'ic', slot }, icons[name]());
const btn = (attrs, ...children) => h('fluent-button', attrs, ...children);
const avatar = (name, cls = 's-avatar') => h('span', { class: cls, 'aria-hidden': 'true' }, initials(name));
const personText = (name, mail) => h('span', { class: 's-member-text' }, h('span', { class: 's-member-name' }, name), h('span', { class: 's-member-mail' }, mail));
const muted = (text, cls = 's-muted s-pad') => h('p', { class: cls }, text);
const errP = (text) => h('p', { class: 'err' }, text);
const card = (cls, ...children) => h('div', { class: cls ? `s-card ${cls}` : 's-card' }, ...children);
const field = (label, ...children) => h('label', { class: 's-field' }, h('span', null, label), ...children);
const opt = (value, label, selected) => h('option', { value, selected }, label);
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

  function teamList() {
    const groups = cfg().groups;
    return h('div', { class: 's-list' },
      h('div', { class: 's-list-items', role: 'listbox', 'aria-label': t('s.nav.teams') },
        groups.length ? groups.map((g) => h('button', {
          type: 'button', class: `s-item${g.id === ui.teamId && ui.teamMode === 'detail' ? ' active' : ''}`,
          'data-team': g.id, role: 'option', 'aria-selected': String(g.id === ui.teamId),
        }, h('span', { class: 's-item-name' }, g.name), h('span', { class: 's-badge' }, g.memberIds.length)))
          : muted(t('s.t.noTeams'))),
      h('div', { class: 's-list-actions' },
        btn({ id: 'tNew', size: 'small', appearance: 'subtle' }, ic('add', 'start'), t('s.t.new')),
        btn({ id: 'tImport', size: 'small', appearance: 'primary' }, ic('download', 'start'), t('s.t.import'))));
  }

  function renderTeams() {
    const t = team();
    let detail;
    if (ui.teamMode === 'import') detail = importView();
    else if (!t) {
      detail = h('div', { class: 's-empty' },
        h('div', { class: 's-empty-icon' }, icons.people()),
        h('h3', null, tr('s.t.firstTitle')),
        h('p', { class: 's-muted' }, tr('s.t.firstText')),
        h('div', { class: 's-row' }, btn({ appearance: 'primary', 'data-act': 'import' }, tr('s.t.import')), btn({ 'data-act': 'new' }, tr('s.t.newEmpty'))));
    } else detail = teamDetail(t);
    fill(body, h('div', { class: 's-split' }, teamList(), h('div', { class: 's-detail' }, detail)));
    wireTeams();
  }

  function memberRows(t) {
    const q = normName(ui.memberFilter);
    const members = t.memberIds.map(personById).filter(Boolean)
      .filter((p) => !q || normName(`${p.name} ${p.email}`).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!members.length) return muted(tr(t.memberIds.length ? 's.t.noMatch' : 's.t.noMembers'));
    return members.map((p) => h('div', { class: 's-member', 'data-pid': p.id },
      avatar(p.name), personText(p.name, p.email),
      btn({ size: 'small', appearance: 'subtle', 'icon-only': true, 'data-remove': p.id, 'aria-label': tr('s.t.removeLabel', { name: p.name }), title: tr('s.t.remove') }, ic('dismiss'))));
  }

  function teamDetail(t) {
    const owa = cfg().source.type === 'owa';
    return [
      h('div', { class: 's-detail-head' },
        h('input', { class: 's-title-input', id: 'tName', value: t.name, 'aria-label': tr('s.t.name') }),
        btn({ size: 'small', appearance: 'subtle', id: 'tDelete', class: 'danger' }, ic('delete', 'start'), tr('s.t.delete'))),
      card(null, h('div', { class: 's-field-row' },
        field(tr('s.t.min'), h('input', { id: 'tMin', type: 'number', min: 0, max: 999, value: t.minAvailable || 0, class: 's-num' })),
        h('p', { class: 's-hint' }, tr('s.t.minHint')))),
      card(null,
        h('h4', null, tr('s.t.add')),
        h('div', { class: 's-suggest', id: 'tSuggestWrap' },
          h('span', { class: 'ic s-input-ic' }, icons.search()),
          h('input', { id: 'tSearch', type: 'search', autocomplete: 'off', placeholder: tr(owa ? 's.t.searchDir' : 's.t.searchManual'), 'aria-label': tr('s.t.addPerson') }),
          h('div', { class: 's-suggest-list', id: 'tSuggest', role: 'listbox', hidden: true })),
        h('div', { class: 's-row s-gap-top' },
          h('button', { type: 'button', class: 's-link', id: 'tPasteToggle' }, tr(ui.showPaste ? 's.t.pasteHide' : 's.t.pasteShow'))),
        ui.showPaste ? h('div', { class: 's-paste' },
          h('textarea', { id: 'tPaste', rows: 5, placeholder: tr('s.t.pastePh') }),
          h('div', { class: 's-row' }, btn({ size: 'small', appearance: 'primary', id: 'tPasteAdd' }, tr('s.t.addToTeam')), h('span', { class: 's-muted', id: 'tPasteMsg' }))) : null),
      card('s-card-flush',
        h('div', { class: 's-card-head' },
          h('h4', null, `${tr('s.t.members')} `, h('span', { class: 's-badge' }, t.memberIds.length)),
          t.memberIds.length > 6 ? h('input', { id: 'tFilter', type: 'search', class: 's-filter', placeholder: tr('s.t.filterMembers'), value: ui.memberFilter, 'aria-label': tr('s.t.filterMembers') }) : null),
        h('div', { class: 's-members', id: 'tMembers' }, memberRows(t))),
    ];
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
      fill(list, h('div', { class: 's-suggest-msg' }, tr('s.t.searching'))); list.hidden = false; wrap.classList.add('suggest-open');
      try { items = (await send({ type: 'owaFindPeople', query: q.trim() })).map((p) => ({ ...p, source: 'dir' })); } catch (e) {
        if (seq !== searchSeq) return;
        fill(list, h('div', { class: 's-suggest-msg err' }, e.message));
        return;
      }
    }
    if (seq !== searchSeq) return;
    const t = team();
    const inTeam = new Set(t.memberIds.map((id) => personById(id)?.email.toLowerCase()));
    if (!q.trim()) { list.hidden = true; wrap.classList.remove('suggest-open'); return; }
    fill(list, items.length ? items.map((p, i) => {
      const member = inTeam.has(p.email.toLowerCase());
      return h('button', { type: 'button', class: 's-suggest-item', role: 'option', 'data-i': i, disabled: member },
        avatar(p.name, 's-avatar sm'), personText(p.name, p.email),
        member ? h('span', { class: 's-badge' }, tr('s.t.inTeam')) : ic('add'));
    }) : h('div', { class: 's-suggest-msg' }, tr(cfg().source.type === 'owa' ? 's.t.noDir' : 's.t.enterEmail')));
    list._items = items;
    list.hidden = false; wrap.classList.add('suggest-open');
  }

  function refreshMembers() {
    const t = team();
    const m = root.querySelector('#tMembers');
    if (m) fill(m, memberRows(t));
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
  function importView() {
    const s = ui.imp;
    const head = h('div', { class: 's-detail-head' }, h('h3', { class: 's-h' }, t('s.t.import')),
      btn({ size: 'small', appearance: 'subtle', id: 'iBack' }, t('s.i.cancel')));
    if (!s || s.loading) return [head, card(null, h('fluent-spinner', { size: 'small' }), ` ${t('s.i.loading')}`)];
    if (s.error) return [head, card(null, errP(s.error), btn({ id: 'iRetry' }, t('s.i.retry')))];
    const q = normName(s.filter);
    const entries = s.entries.filter((e) => !q || normName(`${e.name} ${e.groups.join(' ')}`).includes(q));
    const target = s.target;
    const step = (n, label, ...rest) => h('h4', null, h('span', { class: 's-step' }, n), label, ...rest);
    return [head,
      card(null,
        step(1, t('s.i.step1')),
        h('div', { class: 's-chips' }, s.groups.map((g) => h('button', { type: 'button', class: 's-chip', 'data-g': g.name, 'aria-pressed': String(s.selectedGroups.has(g.name)) },
          `${g.name} `, h('span', { class: 's-muted' }, g.entries.length)))),
        s.note ? h('p', { class: 's-hint' }, s.note) : null),
      s.selectedGroups.size ? [
        card('s-card-flush',
          h('div', { class: 's-card-head' },
            step(2, `${t('s.i.step2')} `, h('span', { class: 's-badge' }, `${s.selected.size} / ${s.entries.length}`)),
            h('input', { id: 'iFilter', type: 'search', class: 's-filter', placeholder: t('s.i.filter'), value: s.filter, 'aria-label': t('s.i.filterLabel') }),
            h('button', { type: 'button', class: 's-link', id: 'iAll' }, t('s.i.all')),
            h('button', { type: 'button', class: 's-link', id: 'iNone' }, t('s.i.none'))),
          h('div', { class: 's-members s-scroll' }, entries.length ? entries.map((e) => h('label', { class: 's-member s-check' },
            h('input', { type: 'checkbox', 'data-k': e.key, checked: s.selected.has(e.key) }),
            avatar(e.name, 's-avatar sm'), personText(e.name, e.email || e.groups.join(', '))))
            : muted(t('s.i.nothing')))),
        card(null,
          step(3, t('s.i.step3')),
          h('div', { class: 's-row' },
            h('select', { id: 'iTarget', 'aria-label': t('s.i.target') },
              opt('__new', t('s.i.newTeam'), target === '__new'),
              cfg().groups.map((g) => opt(g.id, `${g.name} (${g.memberIds.length})`, target === g.id))),
            target === '__new' ? h('input', { id: 'iNewName', value: s.newName, placeholder: t('s.t.name'), 'aria-label': t('s.i.newTeamName') }) : null,
            btn({ appearance: 'primary', id: 'iGo', disabled: s.busy }, s.busy ? t('s.i.importing') : t('s.i.go', { n: s.selected.size }))),
          s.result ? errP(s.result) : null),
      ] : null];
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
    if (!chosen.length) { s.result = t('s.i.nothingSelected'); renderTeams(); return; }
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
      msg.prepend(h('div', { class: 's-banner ok' }, t('s.i.done', { n, team: tm.name }),
        unresolved.length ? [' ', h('span', { class: 'err' }, t('s.i.unresolved', { list: unresolved.join(', ') }))] : null));
    } catch (e) {
      s.busy = false; s.result = e.message; renderTeams();
    }
  }

  // =========================================================================
  // VIEWS (filter profiles)
  // =========================================================================
  function view() { return cfg().profiles.find((p) => p.id === ui.viewId) || cfg().profiles[0]; }

  function renderViews() {
    const v = view();
    ui.viewId = v.id;
    const list = h('div', { class: 's-list' },
      h('div', { class: 's-list-items', role: 'listbox', 'aria-label': t('s.v.list') },
        cfg().profiles.map((p) => h('button', { type: 'button', class: `s-item${p.id === v.id ? ' active' : ''}`, 'data-view': p.id, role: 'option', 'aria-selected': String(p.id === v.id) },
          h('span', { class: 's-item-name' }, p.name), p.id === cfg().activeProfileId ? h('span', { class: 's-badge brand' }, t('s.v.shown')) : null))),
      h('div', { class: 's-list-actions' }, btn({ id: 'vNew', size: 'small', appearance: 'subtle' }, ic('add', 'start'), t('s.v.new'))));
    const seg = (name, val, opts) => h('div', { class: 's-seg', 'data-seg': name },
      opts.map(([k, l]) => h('button', { type: 'button', 'data-val': k, 'aria-pressed': String(String(val) === String(k)) }, l)));
    const num = (f, min, max, extra) => h('input', { 'data-f': f, type: 'number', min, max, ...extra, value: v[f], class: 's-num' });
    const toggle = (f, label) => h('label', { class: 's-toggle' }, h('input', { type: 'checkbox', 'data-f': f, checked: !!v[f] }), h('span', { class: 's-switch' }), label);
    const chips = (items) => h('div', { class: 's-chips' }, items);
    const detail = [
      h('div', { class: 's-detail-head' },
        h('input', { class: 's-title-input', id: 'vName', value: v.name, 'aria-label': t('s.v.name') }),
        v.id !== cfg().activeProfileId ? btn({ size: 'small', appearance: 'primary', id: 'vUse' }, t('s.v.use')) : null,
        btn({ size: 'small', appearance: 'subtle', id: 'vDup' }, ic('copy', 'start'), t('s.v.dup')),
        btn({ size: 'small', appearance: 'subtle', id: 'vDel', class: 'danger', disabled: cfg().profiles.length < 2 }, ic('delete', 'start'), t('s.v.del'))),
      card(null,
        h('h4', null, t('s.v.what')),
        h('div', { class: 's-field' }, h('span', null, t('s.v.teams')),
          chips(cfg().groups.length ? cfg().groups.map((g) => h('button', { type: 'button', class: 's-chip', 'data-vgroup': g.id, 'aria-pressed': String(v.groupIds.includes(g.id)) }, g.name))
            : h('span', { class: 's-muted' }, t('s.t.noTeams'))),
          h('span', { class: 's-hint' }, v.groupIds.length ? '' : t('s.v.allTeams'))),
        h('div', { class: 's-field' }, h('span', null, t('s.v.types')),
          chips(STATUSES.map((st) => h('button', { type: 'button', class: 's-chip', 'data-vstatus': st, 'aria-pressed': String(v.statuses.includes(st)) },
            h('span', { class: 'dot', style: `background:var(--s-${st})` }), statusLabel(st)))))),
      card(null,
        h('h4', null, t('s.v.entries')),
        h('div', { class: 's-grid' },
          field(t('s.v.minHours'), num('minHours', 0, 240, { step: 0.5 })),
          field(t('s.v.inc'), h('input', { 'data-f': 'includeKeywords', value: v.includeKeywords, placeholder: t('s.v.incPh') })),
          field(t('s.v.exc'), h('input', { 'data-f': 'excludeKeywords', value: v.excludeKeywords, placeholder: t('s.v.excPh') })))),
      card(null,
        h('h4', null, t('s.v.layout')),
        h('div', { class: 's-grid' },
          h('div', { class: 's-field' }, h('span', null, t('s.v.columns')), seg('granularity', v.granularity, [['day', t('cols.day')], ['week', t('cols.week')]])),
          field(t('s.v.range'), h('select', { 'data-f': 'rangeWeeks' },
            (RANGE_WEEKS.includes(v.rangeWeeks) ? RANGE_WEEKS : [...RANGE_WEEKS, v.rangeWeeks]).map((w) => opt(w, rangeLabel(w), w === v.rangeWeeks)))),
          field(t('s.v.start'), num('startOffsetWeeks', -52, 52))),
        h('div', { class: 's-row s-gap-top' }, toggle('showWeekends', t('s.v.nonwork')), toggle('hideEmpty', t('s.v.onlyEntries')))),
      h('details', { class: 's-card s-adv' },
        h('summary', null, t('s.v.adv')),
        h('div', { class: 's-grid s-gap-top' },
          field(t('s.v.hours'), h('span', { class: 's-row' }, num('workdayStart', 0, 23), ' – ', num('workdayEnd', 1, 24), ' h')),
          field(t('s.v.unknown'), h('select', { 'data-f': 'unknownSubject' },
            opt('keep', t('s.v.keep'), v.unknownSubject === 'keep'), opt('drop', t('s.v.drop'), v.unknownSubject === 'drop'))))),
    ];
    fill(body, h('div', { class: 's-split' }, list, h('div', { class: 's-detail' }, detail)));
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
    const src = (val, title, hint) => h('label', { class: 's-option' }, h('input', { type: 'radio', name: 'src', value: val, checked: c.source.type === val }),
      h('span', null, h('b', null, title), h('span', { class: 's-hint' }, hint)));
    const segBtn = (k, label, pressed, attrs) => h('button', { type: 'button', 'data-val': k, 'aria-pressed': String(pressed), ...attrs }, label);
    fill(body, h('div', { class: 's-single' },
      card(null,
        h('h4', null, t('s.g.data')),
        h('div', { class: 's-options' }, src('owa', t('s.g.owa'), t('s.g.owaHint')), src('demo', t('s.g.demo'), t('s.g.demoHint'))),
        c.source.type === 'owa' ? h('div', { class: 's-status', id: 'gConn' }, h('fluent-spinner', { size: 'tiny' }), ` ${t('s.g.checking')}`) : null),
      card(null,
        h('h4', null, t('s.g.weeks')),
        h('label', { class: 's-toggle' }, h('input', { type: 'checkbox', id: 'gCalAuto', checked: auto }), h('span', { class: 's-switch' }), t('s.g.same')),
        auto ? [
          h('p', { class: 's-summary' }, `${t('s.g.summary', { day: weekdayName(cal.weekStartDay), rule: t(`s.rule.${cal.firstWeekOfYear}`), days: workDaysText(cal.workDays) })} `,
            c.source.type === 'owa' ? h('button', { type: 'button', class: 's-link', id: 'gCalRead' }, t('s.g.read')) : null),
          h('span', { class: 's-muted', id: 'gCalMsg' }),
        ] : h('div', { class: 's-grid s-gap-top' },
          field(t('s.g.firstDay'), h('select', { id: 'gWeekStart' }, [1, 0, 6, 2, 3, 4, 5].map((d) => opt(d, weekdayName(d), d === cal.weekStartDay)))),
          field(t('s.g.numbering'), h('select', { id: 'gRule' }, RULE_KEYS.map((k) => opt(k, t(`s.rule.${k}`), k === cal.firstWeekOfYear)))),
          h('div', { class: 's-field' }, h('span', null, t('s.g.workDays')), h('div', { class: 's-chips' }, WEEK_ORDER.map((d) => h('button', {
            type: 'button', class: 's-chip', 'data-wd': d, 'aria-pressed': String(!!(cal.workDays & (1 << d))),
          }, weekdayName(d, 'short'))))))),
      card(null,
        h('h4', null, t('s.g.appearance')),
        h('div', { class: 's-grid' },
          h('div', { class: 's-field' }, h('span', null, t('s.g.language')),
            h('div', { class: 's-seg', id: 'gLang' }, [['auto', t('s.g.langAuto')], ...LANGS.map((k) => [k, LANG_NAMES[k]])]
              .map(([k, l]) => segBtn(k, l, c.ui.lang === k, { lang: k !== 'auto' ? k : null })))),
          h('div', { class: 's-field' }, h('span', null, t('s.g.theme')),
            h('div', { class: 's-seg', id: 'gTheme' }, ['auto', 'light', 'dark'].map((k) => segBtn(k, t(`theme.${k}`), c.ui.theme === k)))))),
      card(null,
        h('h4', null, t('s.g.support')),
        h('p', { class: 's-hint' }, t('s.g.supportHint')),
        h('a', { id: 'gSponsor', class: 's-sponsor', href: SPONSOR_URL, target: '_blank', rel: 'noopener' }, h('span', { class: 'heart' }, '♥'), ` ${t('s.g.sponsor')}`))));
    wireGeneral();
    if (c.source.type === 'owa') checkConnection();
  }

  async function checkConnection() {
    const el = root.querySelector('#gConn');
    if (!el) return;
    try {
      const r = await send({ type: 'owaStatus' });
      if (!r.tab) { el.className = 's-status err'; fill(el, icons.warning(), ` ${r.error || t('s.g.noTab')}`); return; }
      if (!r.hasAuth) { el.className = 's-status err'; fill(el, icons.warning(), ` ${t('s.g.notReady')}`); return; }
      el.className = 's-status ok'; fill(el, icons.check(), ` ${t('s.g.connected')}`);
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
    const section = (title, hint, ...rest) => card(null, h('h4', null, title), h('p', { class: 's-hint' }, hint), ...rest);
    fill(body, h('div', { class: 's-single' },
      section(t('s.b.share'), t('s.b.hint'),
        h('div', { class: 's-row' },
          btn({ id: 'bExport' }, ic('download', 'start'), t('s.b.export')),
          h('label', { class: 's-filebtn' }, ic('upload'), t('s.b.import'), h('input', { id: 'bImport', type: 'file', accept: 'application/json,.json' }))),
        h('p', { class: 's-muted' }, t('s.b.counts', { t: c.groups.length, p: c.persons.length, v: c.profiles.length }))),
      section(t('s.b.clearTitle'), t('s.b.clearHint'), btn({ id: 'bClear', class: 'danger' }, t('s.b.clear'))),
      section(t('s.b.over'), t('s.b.overHint'), btn({ id: 'bReset', class: 'danger' }, t('s.b.reset')))));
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
