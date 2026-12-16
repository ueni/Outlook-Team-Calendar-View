// "Import from Outlook" tab: Outlook calendar groups -> pick entries -> assign to a team.
import { uid } from '../lib/config.js';
import { normName } from '../providers/owa.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) throw new Error(res?.error || 'Extension error');
  return res.result;
}

/**
 * @param {() => object} getCfg  returns the live config object
 * @param {(rerender:boolean) => void} save
 */
export function initImport(getCfg, save) {
  const st = { groups: [], selectedGroups: new Set(), entries: [], selected: new Set() };

  const known = () => {
    const cfg = getCfg();
    return {
      emails: new Set(cfg.persons.map((p) => p.email.toLowerCase())),
      names: new Set(cfg.persons.map((p) => normName(p.name))),
    };
  };

  function rebuildEntries() {
    const map = new Map();
    for (const g of st.groups) {
      if (!st.selectedGroups.has(g.name)) continue;
      for (const e of g.entries) {
        const k = normName(e.name);
        const cur = map.get(k);
        if (cur) { cur.groups.push(g.name); cur.email = cur.email || e.email; } else map.set(k, { key: k, name: e.name, email: e.email, groups: [g.name] });
      }
    }
    const prev = new Set(st.entries.map((e) => e.key));
    st.entries = [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
    // newly appearing entries are selected by default
    st.entries.forEach((e) => { if (!prev.has(e.key)) st.selected.add(e.key); });
    for (const k of [...st.selected]) if (!map.has(k)) st.selected.delete(k);
  }

  function visibleEntries() {
    const q = normName($('#impFilter').value);
    const k = known();
    return st.entries.filter((e) => (!q || normName(`${e.name} ${e.email || ''} ${e.groups.join(' ')}`).includes(q))
      && !($('#impHideKnown').checked && ((e.email && k.emails.has(e.email.toLowerCase())) || k.names.has(e.key))));
  }

  function renderGroups() {
    $('#impGroups').innerHTML = st.groups.map((g) => `<label><input type="checkbox" data-g="${esc(g.name)}" ${st.selectedGroups.has(g.name) ? 'checked' : ''}>
      ${esc(g.name)} <span class="n">(${g.entries.length})</span></label>`).join('');
  }

  function renderEntries() {
    const k = known();
    const vis = visibleEntries();
    $('#impCount').textContent = `(${st.selected.size} of ${st.entries.length} selected${vis.length !== st.entries.length ? `, ${vis.length} shown` : ''})`;
    $('#impList tbody').innerHTML = vis.map((e) => {
      const isKnown = (e.email && k.emails.has(e.email.toLowerCase())) || k.names.has(e.key);
      return `<tr><td><input type="checkbox" data-k="${esc(e.key)}" ${st.selected.has(e.key) ? 'checked' : ''} aria-label="Select ${esc(e.name)}"></td>
        <td>${esc(e.name)}</td><td class="g">${esc(e.groups.join(', '))}</td>
        <td class="e">${e.email ? esc(e.email) : '<i>resolved on import</i>'}</td>
        <td>${isKnown ? '<span class="badge">already configured</span>' : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="5" class="muted">Select at least one group above.</td></tr>';
    $('#impStep2').hidden = !st.selectedGroups.size;
    $('#impStep3').hidden = !st.selectedGroups.size;
  }

  function renderTarget() {
    const cfg = getCfg();
    const cur = $('#impTarget').value;
    $('#impTarget').innerHTML = '<option value="__new">+ New team…</option>'
      + cfg.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)} (${g.memberIds.length})</option>`).join('');
    $('#impTarget').value = [...$('#impTarget').options].some((o) => o.value === cur) ? cur : '__new';
    $('#impNewName').hidden = $('#impTarget').value !== '__new';
    if (!$('#impNewName').value && st.selectedGroups.size) $('#impNewName').value = [...st.selectedGroups][0].replace(/^Team:\s*/i, 'Team ');
  }

  async function load() {
    $('#impStatus').className = 'muted';
    $('#impStatus').textContent = 'Reading calendars from Outlook…';
    try {
      const r = await send({ type: 'owaCalendarGroups' });
      st.groups = r.groups;
      st.selectedGroups = new Set([...st.selectedGroups].filter((n) => r.groups.some((g) => g.name === n)));
      const notes = [];
      notes.push(`${r.groups.length} groups found.`);
      if (!r.onCalendarPage) notes.push('Tip: open the Outlook calendar view to also see "Team: …" groups.');
      if (r.collapsed?.length) notes.push(`Collapsed in Outlook (expand them there, then reload): ${r.collapsed.join(', ')}.`);
      $('#impStatus').textContent = notes.join(' ');
      $('#impStep1').hidden = false;
      renderGroups(); rebuildEntries(); renderEntries(); renderTarget();
    } catch (e) {
      $('#impStatus').className = 'err';
      $('#impStatus').textContent = e.message;
    }
  }

  async function doImport() {
    const cfg = getCfg();
    const chosen = st.entries.filter((e) => st.selected.has(e.key));
    if (!chosen.length) { $('#impResult').innerHTML = '<span class="err">Nothing selected.</span>'; return; }
    let group;
    if ($('#impTarget').value === '__new') {
      const name = $('#impNewName').value.trim() || 'Imported team';
      group = cfg.groups.find((g) => normName(g.name) === normName(name));
      if (!group) { group = { id: uid('g'), name, memberIds: [], minAvailable: 0 }; cfg.groups.push(group); }
    } else group = cfg.groups.find((g) => g.id === $('#impTarget').value);

    $('#impGo').disabled = true;
    try {
      // Resolve missing emails: configured people by name first, then Outlook directory lookup.
      const byName = new Map(cfg.persons.map((p) => [normName(p.name), p]));
      const need = chosen.filter((e) => !e.email && !byName.has(e.key));
      $('#impResult').innerHTML = need.length ? `<span class="muted">Looking up ${need.length} email address(es) in Outlook…</span>` : '';
      const resolved = need.length ? await send({ type: 'owaResolvePeople', names: need.map((e) => e.name) }) : [];
      const resMap = new Map(resolved.map((r) => [normName(r.name), r]));

      let added = 0; let existed = 0; let joined = 0;
      const unresolved = []; const uncertain = [];
      for (const e of chosen) {
        let person = (e.email && cfg.persons.find((p) => p.email.toLowerCase() === e.email.toLowerCase())) || byName.get(e.key);
        if (!person) {
          const r = resMap.get(e.key);
          const email = e.email || r?.email;
          if (!email) { unresolved.push(e.name); continue; }
          if (r?.uncertain) uncertain.push(`${e.name} → ${email}`);
          person = cfg.persons.find((p) => p.email.toLowerCase() === email.toLowerCase());
          if (!person) { person = { id: uid('p'), name: e.name, email }; cfg.persons.push(person); added++; } else existed++;
        } else existed++;
        e.email = person.email;
        if (!group.memberIds.includes(person.id)) { group.memberIds.push(person.id); joined++; }
      }
      save(true);
      renderTarget(); renderEntries();
      $('#impResult').innerHTML = `<span class="ok">✓ ${joined} assigned to "${esc(group.name)}" (${added} new people, ${existed} already known).</span>`
        + (uncertain.length ? `<div class="muted">Please check (several directory matches, first one taken):<ul>${uncertain.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '')
        + (unresolved.length ? `<div class="err">No email found (not imported) – e.g. holiday/birthday calendars:<ul>${unresolved.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
    } catch (e) {
      $('#impResult').innerHTML = `<span class="err">${esc(e.message)}</span>`;
    } finally {
      $('#impGo').disabled = false;
    }
  }

  $('#impLoad').addEventListener('click', load);
  $('#impGroups').addEventListener('change', (e) => {
    const n = e.target.dataset.g;
    if (n == null) return;
    e.target.checked ? st.selectedGroups.add(n) : st.selectedGroups.delete(n);
    rebuildEntries(); renderEntries(); renderTarget();
  });
  $('#impList').addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    if (k == null) return;
    e.target.checked ? st.selected.add(k) : st.selected.delete(k);
    renderEntries();
  });
  let t;
  $('#impFilter').addEventListener('input', () => { clearTimeout(t); t = setTimeout(renderEntries, 120); });
  $('#impHideKnown').addEventListener('change', renderEntries);
  $('#impAll').addEventListener('click', () => { visibleEntries().forEach((e) => st.selected.add(e.key)); renderEntries(); });
  $('#impNone').addEventListener('click', () => { st.selected.clear(); renderEntries(); });
  $('#impTarget').addEventListener('change', () => { $('#impNewName').hidden = $('#impTarget').value !== '__new'; });
  $('#impGo').addEventListener('click', doImport);

  return { refresh: () => { if (st.groups.length) { renderTarget(); renderEntries(); } } };
}
