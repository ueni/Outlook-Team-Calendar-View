// Tiny DOM builder: pages build their markup from elements and text nodes, never from HTML strings,
// so names, subjects and automatic-reply texts from Outlook can never turn into markup.
const SVG_NS = 'http://www.w3.org/2000/svg';

function build(el, attrs, children) {
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue; // pass String(bool) for aria-* values
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

/** Append children: strings and numbers become text nodes, arrays are flattened, null/false/'' are skipped. */
export function append(parent, children) {
  for (const c of children) {
    if (c == null || c === false || c === '') continue;
    if (Array.isArray(c)) append(parent, c);
    else parent.append(typeof c === 'object' ? c : String(c));
  }
  return parent;
}

/** Element: h('button', { class: 'chip', 'aria-pressed': 'true' }, 'Label', h('span', null, 3)). */
export const h = (tag, attrs, ...children) => build(document.createElement(tag), attrs, children);

/** SVG element (icons). */
export const s = (tag, attrs, ...children) => build(document.createElementNS(SVG_NS, tag), attrs, children);

/** Replace an element's content with nodes / text. */
export const fill = (el, ...children) => { el.replaceChildren(); return append(el, children); };
