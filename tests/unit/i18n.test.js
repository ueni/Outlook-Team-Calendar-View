import { test } from 'node:test';
import assert from 'node:assert/strict';
import { _dictionaries, t, setLang, resolveLang } from '../../src/lib/i18n.js';

const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('en and de have the same keys, placeholders and plural forms', () => {
  const { en, de } = _dictionaries;
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
  for (const k of Object.keys(en)) {
    assert.equal(ph(de[k]), ph(en[k]), `placeholders differ for ${k}`);
    assert.equal(de[k].includes('|'), en[k].includes('|'), `plural form differs for ${k}`);
  }
});

test('t: placeholders, plurals, fallback to key', () => {
  setLang('en');
  assert.equal(t('chart.people', { n: 1 }), '1 person');
  assert.equal(t('chart.people', { n: 3 }), '3 people');
  assert.equal(t('tip.absent', { a: 2, t: 5 }), '2 of 5 absent');
  assert.equal(t('no.such.key'), 'no.such.key');
  setLang('de');
  assert.equal(t('chart.people', { n: 1 }), '1 Person');
  assert.equal(t('status.oof'), 'Abwesend');
  assert.equal(t('week.abbr'), 'KW');
  setLang('en');
});

test('resolveLang: explicit choice wins, unknown falls back', () => {
  assert.equal(resolveLang('de'), 'de');
  assert.equal(resolveLang('en'), 'en');
  assert.ok(['en', 'de'].includes(resolveLang('auto')));
  assert.ok(['en', 'de'].includes(resolveLang('fr')));
});
