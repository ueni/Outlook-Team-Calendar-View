// Light / dark / auto theme: Fluent 2 tokens (setTheme) + data-theme for our own chart palette.
import { setTheme, webLightTheme, webDarkTheme } from '../vendor/fluent.js';

const mq = window.matchMedia('(prefers-color-scheme: dark)');
let pref = 'auto';

function apply() {
  const dark = pref === 'dark' || (pref === 'auto' && mq.matches);
  setTheme(dark ? webDarkTheme : webLightTheme);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

mq.addEventListener('change', () => { if (pref === 'auto') apply(); });

export function applyTheme(p = 'auto') {
  pref = ['light', 'dark'].includes(p) ? p : 'auto';
  apply();
}

export function currentTheme() { return pref; }
