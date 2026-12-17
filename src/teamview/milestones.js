// Team milestones / deliveries in the chart.
//   double-click on a team row  → new milestone on the day under the pointer (opens the editor)
//   click a milestone           → edit title / date, delete
//   drag a milestone            → move it to another day, or onto another team's row; Esc cancels
//   keyboard on a milestone     → ←/→ one day, Shift+←/→ one week, Delete removes, Enter edits
import { t, locale } from '../lib/i18n.js';
import { parseDayKey } from '../lib/dates.js';
import { dayToX, xToDay, stepDay, MAX_TITLE, MS_COLORS } from '../lib/milestones.js';
import { uid } from '../lib/config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDay = (key, opts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) => parseDayKey(key).toLocaleDateString(locale(), opts);
const titleOf = (m) => m.title || t('ms.default');
const colorOf = (m) => (MS_COLORS.includes(m.color) ? m.color : MS_COLORS[0]);

/**
 * Diamonds for a team row (drawn in their own lane above the absence counts).
 * A label gets the room up to the next milestone; too little room → no label (title in tooltip / aria).
 */
export function milestoneMarks(group, model) {
  const width = model.columns.length * model.colW;
  const shown = (group.milestones || [])
    .map((m) => ({ m, x: dayToX(model.columns, model.colW, m.date) }))
    .filter((v) => v.x != null)
    .sort((a, b) => a.x - b.x);
  return shown.map(({ m, x }, i) => {
    const room = Math.min(LABEL_MAX, (shown[i + 1]?.x ?? width + 7) - x - 14);
    const label = room >= LABEL_MIN ? `<span class="l" style="max-width:${room - 14}px">${esc(titleOf(m))}</span>` : '';
    return `<button type="button" class="tv-ms" data-ms="${esc(m.id)}" data-c="${colorOf(m)}" style="left:${x}px"
      aria-label="${esc(t('ms.aria', { title: titleOf(m), date: fmtDay(m.date) }))}"><span class="d"></span>${label}</button>`;
  }).join('');
}
const LABEL_MIN = 54; // below this a label would show only one or two letters
const LABEL_MAX = 170;

/** Thin vertical lines through the team's person rows. */
export function milestoneLines(group, model) {
  return (group.milestones || []).map((m) => {
    const x = dayToX(model.columns, model.colW, m.date);
    return x == null ? '' : `<div class="tv-ms-line" data-ms="${esc(m.id)}" data-c="${colorOf(m)}" style="left:${x}px"></div>`;
  }).join('');
}

/** Tooltip for a hovered milestone. */
export function milestoneTip(group, m) {
  return `<h4><span class="ms-sym" data-c="${colorOf(m)}"></span> ${esc(titleOf(m))}</h4><div class="sub">${esc(fmtDay(m.date))} · ${esc(group.name)}</div>
    <div class="sub">${esc(t('ms.tipHint'))}</div>`;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.chart  the scrolling chart container
 * @param {() => object} o.model current chart model ({ columns, colW })
 * @param {() => object[]} o.groups configured teams
 * @param {() => Promise<void>} o.save persists the config and re-renders
 * @param {() => void} o.hideTip
 */
export function initMilestones({ chart, model, groups, save, hideTip }) {
  const groupById = (id) => groups().find((g) => g.id === id);
  const find = (id) => {
    for (const g of groups()) { const m = (g.milestones || []).find((x) => x.id === id); if (m) return { g, m }; }
    return null;
  };
  const trackX = (track, clientX) => clientX - track.getBoundingClientRect().left;
  const focusMs = (id) => requestAnimationFrame(() => chart.querySelector(`.tv-ms[data-ms="${CSS.escape(id)}"]`)?.focus());

  async function commit(focusId) {
    await save();
    if (focusId) focusMs(focusId);
  }

  // ---- create: double-click on a team row ----
  chart.addEventListener('dblclick', async (e) => {
    const track = e.target.closest('.tv-row.group .tv-track');
    if (!track || e.target.closest('.tv-ms')) return;
    const g = groupById(track.closest('.tv-row').dataset.group);
    const date = xToDay(model().columns, model().colW, trackX(track, e.clientX));
    if (!g || !date) return;
    const m = { id: uid('m'), date, title: '' };
    (g.milestones ||= []).push(m);
    g.milestones.sort((a, b) => a.date.localeCompare(b.date));
    await save();
    openEditor(m.id, true);
  });

  // ---- drag & drop (pointer events: mouse, pen, touch) ----
  let drag = null;
  let suppressClick = false;
  chart.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.tv-ms');
    if (!btn || e.button !== 0) return;
    const hit = find(btn.dataset.ms);
    if (!hit) return;
    drag = { btn, id: hit.m.id, from: hit.g.id, date: hit.m.date, to: hit.g.id, x0: e.clientX, y0: e.clientY, active: false, ghost: null };
    btn.setPointerCapture(e.pointerId);
  });
  chart.addEventListener('pointermove', (e) => {
    if (!drag || drag.cancelled) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      drag.active = true;
      drag.btn.classList.add('dragging');
      document.body.classList.add('ms-dragging');
      hideTip();
      closeEditor(false);
    }
    // team row under the pointer (vertical move hands the milestone to another team)
    const row = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest?.('.tv-row.group')).find(Boolean);
    if (row && groupById(row.dataset.group)) drag.to = row.dataset.group;
    const track = chart.querySelector(`.tv-row.group[data-group="${CSS.escape(drag.to)}"] .tv-track`);
    const { columns, colW } = model();
    drag.date = xToDay(columns, colW, trackX(track, e.clientX));
    if (!drag.ghost) { drag.ghost = document.createElement('div'); drag.ghost.className = 'tv-ms ghost'; drag.ghost.dataset.c = drag.btn.dataset.c; }
    if (drag.ghost.parentElement !== track) track.append(drag.ghost);
    const other = drag.to !== drag.from ? ` → ${esc(groupById(drag.to).name)}` : '';
    drag.ghost.innerHTML = `<span class="d"></span><span class="l">${esc(fmtDay(drag.date, { weekday: 'short', day: 'numeric', month: 'short' }))}${other}</span>`;
    drag.ghost.style.left = `${dayToX(columns, colW, drag.date)}px`;
    // keep the pointer in view: scroll the chart near its edges
    const r = chart.getBoundingClientRect();
    if (e.clientX > r.right - 40) chart.scrollLeft += 16;
    else if (e.clientX < r.left + 40 + parseFloat(getComputedStyle(chart).getPropertyValue('--name-w') || 0)) chart.scrollLeft -= 16;
  });
  const stopDragUi = (d) => {
    document.body.classList.remove('ms-dragging');
    d.ghost?.remove();
    d.ghost = null;
    d.btn.classList.remove('dragging');
  };
  const endDrag = async (apply) => {
    const d = drag;
    drag = null;
    if (!d) return;
    stopDragUi(d);
    if (!d.active) return;
    suppressClick = true; // the click that follows the release belongs to the drag
    setTimeout(() => { suppressClick = false; }, 0);
    if (!apply || d.cancelled) return;
    const hit = find(d.id);
    if (!hit || (hit.m.date === d.date && hit.g.id === d.to)) return;
    hit.m.date = d.date;
    if (d.to !== hit.g.id) {
      hit.g.milestones = hit.g.milestones.filter((x) => x !== hit.m);
      (groupById(d.to).milestones ||= []).push(hit.m);
    }
    groupById(d.to).milestones.sort((a, b) => a.date.localeCompare(b.date));
    await commit(d.id);
  };
  chart.addEventListener('pointerup', () => endDrag(true));
  chart.addEventListener('pointercancel', () => endDrag(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag?.active && !drag.cancelled) { e.preventDefault(); e.stopPropagation(); drag.cancelled = true; stopDragUi(drag); }
  }, true);

  // ---- click: edit ----
  chart.addEventListener('click', (e) => {
    const btn = e.target.closest('.tv-ms');
    if (!btn) return;
    e.stopPropagation();
    if (suppressClick) return;
    openEditor(btn.dataset.ms);
  });

  // ---- keyboard on a focused milestone ----
  chart.addEventListener('keydown', async (e) => {
    const btn = e.target.closest('.tv-ms');
    if (!btn) return;
    const hit = find(btn.dataset.ms);
    if (!hit) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const cols = model().columns;
      const perWeek = model().isWeek ? cols[0].days.length : cols.filter((c) => c.weekIndex === cols[0].weekIndex).length;
      const n = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? perWeek : 1);
      const next = stepDay(cols, hit.m.date, n);
      if (next === hit.m.date) return;
      hit.m.date = next;
      hit.g.milestones.sort((a, b) => a.date.localeCompare(b.date));
      await commit(hit.m.id);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      hit.g.milestones = hit.g.milestones.filter((x) => x !== hit.m);
      await commit();
    }
  });

  // ---- editor popover ----
  const ed = document.createElement('div');
  ed.className = 'tv-ms-editor';
  ed.hidden = true;
  ed.setAttribute('role', 'dialog');
  document.body.append(ed);
  let editing = null;

  function openEditor(id, isNew = false) {
    const hit = find(id);
    const btn = chart.querySelector(`.tv-ms[data-ms="${CSS.escape(id)}"]`);
    if (!hit || !btn) return;
    hideTip();
    editing = { id, isNew, color: colorOf(hit.m), was: colorOf(hit.m) };
    ed.setAttribute('aria-label', t('ms.editTitle', { team: hit.g.name }));
    ed.innerHTML = `<div class="hd"><span class="ms-sym" data-c="${editing.color}"></span>${esc(t('ms.editTitle', { team: hit.g.name }))}</div>
      <label>${esc(t('ms.title'))}<input id="msTitle" type="text" maxlength="${MAX_TITLE}" value="${esc(hit.m.title)}" placeholder="${esc(t('ms.default'))}"></label>
      <div class="fld"><span id="msColorLbl">${esc(t('ms.color'))}</span><div class="swatches" role="radiogroup" aria-labelledby="msColorLbl">${MS_COLORS.map((c) => `<button type="button" role="radio" class="sw" data-c="${c}"
        aria-checked="${c === editing.color}" tabindex="${c === editing.color ? 0 : -1}" aria-label="${esc(t(`ms.c.${c}`))}" title="${esc(t(`ms.c.${c}`))}"></button>`).join('')}</div></div>
      <label>${esc(t('ms.date'))}<input id="msDate" type="date" value="${esc(hit.m.date)}" required></label>
      <div class="ft"><button type="button" class="del" id="msDel">${esc(t('ms.delete'))}</button><button type="button" class="ok" id="msOk">${esc(t('ms.done'))}</button></div>`;
    ed.hidden = false;
    const b = btn.getBoundingClientRect();
    const r = ed.getBoundingClientRect();
    ed.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, b.left + b.width / 2 - 14))}px`;
    ed.style.top = `${b.bottom + r.height + 8 > innerHeight ? Math.max(8, b.top - r.height - 6) : b.bottom + 6}px`;
    const title = ed.querySelector('#msTitle');
    title.focus();
    title.select();
    ed.querySelector('#msOk').onclick = () => closeEditor(true);
    const swatches = [...ed.querySelectorAll('.sw')];
    const pick = (c, focus) => {
      editing.color = c;
      swatches.forEach((s) => { const on = s.dataset.c === c; s.setAttribute('aria-checked', on); s.tabIndex = on ? 0 : -1; if (on && focus) s.focus(); });
      paint(id, c); // live preview in the chart
    };
    swatches.forEach((s) => s.addEventListener('click', () => pick(s.dataset.c)));
    ed.querySelector('.swatches').addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      pick(MS_COLORS[(MS_COLORS.indexOf(editing.color) + d + MS_COLORS.length) % MS_COLORS.length], true);
    });
    ed.querySelector('#msDel').onclick = async () => {
      const h = find(id);
      editing = null;
      ed.hidden = true;
      if (h) { h.g.milestones = h.g.milestones.filter((x) => x !== h.m); await commit(); }
    };
  }

  /** Colour of a milestone's marks in the chart (and the editor's header symbol). */
  function paint(id, c) {
    chart.querySelectorAll(`[data-ms="${CSS.escape(id)}"]`).forEach((el) => { el.dataset.c = c; });
    ed.querySelector('.hd .ms-sym')?.setAttribute('data-c', c);
  }

  async function closeEditor(apply) {
    if (!editing) return;
    const { id, color, was } = editing;
    editing = null;
    ed.hidden = true;
    const hit = find(id);
    if (!hit) return;
    if (!apply) { paint(id, was); return; }
    hit.m.color = color;
    hit.m.title = ed.querySelector('#msTitle').value.trim().slice(0, MAX_TITLE);
    const date = ed.querySelector('#msDate').value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) hit.m.date = date;
    hit.g.milestones.sort((a, b) => a.date.localeCompare(b.date));
    await commit(id);
  }

  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); closeEditor(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const id = editing?.id; closeEditor(false); if (id) focusMs(id); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (editing && !ed.contains(e.target) && !e.target.closest?.('.tv-ms')) closeEditor(true);
  }, true);

  return { closeEditor, isBusy: () => Boolean(drag?.active || editing) };
}
