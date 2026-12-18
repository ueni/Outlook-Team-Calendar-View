// Small inline icon set in the spirit of Fluent System Icons (20px, 1.5 stroke).
// Kept as data and built with DOM calls (no HTML strings).
import { s } from './dom.js';

const BASE = {
  viewBox: '0 0 20 20', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5,
  'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
};

const ICONS = {
  chevronLeft: [[['path', {d: 'M12.5 4.5 7 10l5.5 5.5'}]]],
  chevronRight: [[['path', {d: 'M7.5 4.5 13 10l-5.5 5.5'}]]],
  calendar: [[['rect', {x: '3', y: '4', width: '14', height: '13', rx: '2'}], ['path', {d: 'M3 8h14M7 2.5v3M13 2.5v3'}]]],
  refresh: [[['path', {d: 'M16 10a6 6 0 1 1-1.8-4.3M16 3.5V7h-3.5'}]]],
  download: [[['path', {d: 'M10 3v9M6 8.5 10 12.5l4-4M4 16h12'}]]],
  settings: [[['circle', {cx: '10', cy: '10', r: '2.5'}], ['path', {d: 'M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4'}]]],
  search: [[['circle', {cx: '8.5', cy: '8.5', r: '5'}], ['path', {d: 'm12.5 12.5 4 4'}]]],
  sun: [[['circle', {cx: '10', cy: '10', r: '3.5'}], ['path', {d: 'M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1 1M14.7 14.7l1 1M4.3 15.7l1-1M14.7 5.3l1-1'}]]],
  moon: [[['path', {d: 'M15.5 12.5A6.5 6.5 0 0 1 7.5 4.5a6.5 6.5 0 1 0 8 8Z'}]]],
  auto: [[['circle', {cx: '10', cy: '10', r: '6.5'}], ['path', {d: 'M10 3.5v13A6.5 6.5 0 0 0 10 3.5Z', fill: 'currentColor'}]]],
  chart: [[['path', {d: 'M3 5h8M6 10h9M3 15h5'}]], { 'stroke-width': 2.5 }],
  table: [[['rect', {x: '3', y: '4', width: '14', height: '12', rx: '1.5'}], ['path', {d: 'M3 8h14M3 12h14M8 4v12'}]]],
  dismiss: [[['path', {d: 'm5 5 10 10M15 5 5 15'}]]],
  add: [[['path', {d: 'M10 4v12M4 10h12'}]]],
  delete: [[['path', {d: 'M4 6h12M8 6V4.5h4V6M6 6l.7 10h6.6L14 6'}]]],
  copy: [[['rect', {x: '7', y: '7', width: '9', height: '9', rx: '1.5'}], ['path', {d: 'M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7'}]]],
  upload: [[['path', {d: 'M10 13V4M6 7.5 10 3.5l4 4M4 16h12'}]]],
  warning: [[['path', {d: 'M10 3 2.5 16h15L10 3Z'}], ['path', {d: 'M10 8v3.5M10 14h0'}]]],
  autoReply: [[['rect', {x: '2.5', y: '3.5', width: '12', height: '9', rx: '1.5'}], ['path', {d: 'm3 4.5 5.5 4 5.5-4'}], ['path', {d: 'M10.5 16.5h7m-2.2-2.2 2.2 2.2-2.2 2.2'}]]],
  check: [[['path', {d: 'm4.5 10.5 3.5 3.5 7.5-8'}]]],
  team: [[['circle', {cx: '7.5', cy: '7', r: '2.5'}], ['circle', {cx: '13.5', cy: '8', r: '2'}], ['path', {d: 'M3 16c.5-2.5 2.3-4 4.5-4s4 1.5 4.5 4M12.5 12.3c2 0 3.6 1.2 4 3.2'}]]],
  views: [[['path', {d: 'M3 5h14M3 10h14M3 15h8'}], ['circle', {cx: '15', cy: '15', r: '2'}]]],
  backup: [[['path', {d: 'M4 6.5C4 5 6.7 4 10 4s6 1 6 2.5S13.3 9 10 9 4 8 4 6.5Z'}], ['path', {d: 'M4 6.5v7C4 15 6.7 16 10 16s6-1 6-2.5v-7M4 10c0 1.5 2.7 2.5 6 2.5s6-1 6-2.5'}]]],
  people: [[['circle', {cx: '7.5', cy: '7', r: '2.5'}], ['circle', {cx: '13.5', cy: '8', r: '2'}], ['path', {d: 'M3 16c.5-2.5 2.3-4 4.5-4s4 1.5 4.5 4M12.5 12.3c2 0 3.6 1.2 4 3.2'}]]],};

export const hasIcon = (name) => Object.hasOwn(ICONS, name);

/** A new <svg> element for the icon (empty <svg> for an unknown name). */
export function icon(name) {
  const [shapes = [], extra] = ICONS[name] || [];
  return s('svg', { ...BASE, ...extra }, shapes.map(([tag, attrs]) => s(tag, attrs)));
}
