// Benchmark of the calendar loading layer: loadData() on main vs. on this branch.
// Runs in the browser (served from the repository root over localhost); no extension APIs needed.
import { calendarKey, normalizeConfig, defaultProfile } from '../../src/lib/config.js';
import { tableRows } from '../../src/lib/engine.js';
import { planJobs, dedupe } from '../../src/providers/owa.js';
import { demoEntries } from '../../src/providers/demo.js';

const LATENCY = { base: 180, perMailbox: 6 }; // ms per availability request
document.querySelector('#lat').textContent = `${LATENCY.base} ms + ${LATENCY.perMailbox} ms × mailboxes`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- scenario data (fictional) ----------------------------------------------------
const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Eva', 'Felix', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Klara', 'Lukas', 'Mia', 'Noah', 'Olga', 'Paul', 'Rosa', 'Sven', 'Tina', 'Uwe'];
const LAST = ['Becker', 'Schulz', 'Wagner', 'Koch'];
function scenarioConfig() {
  const people = [];
  for (const l of LAST) for (const f of FIRST) people.push({ id: `p${people.length}`, name: `${f} ${l}`, email: `${f}.${l}@example.com`.toLowerCase() });
  // 80 people. Teams overlap like a matrix organisation: department teams + project teams + leads.
  const ids = people.map((p) => p.id);
  const groups = [
    { id: 'dev', name: 'Development', memberIds: ids.slice(0, 30) },
    { id: 'qa', name: 'Quality Assurance', memberIds: ids.slice(25, 45) },
    { id: 'ops', name: 'Operations', memberIds: ids.slice(40, 60) },
    { id: 'pm', name: 'Project Management', memberIds: ids.slice(55, 80) },
    { id: 'alpha', name: 'Project Alpha', memberIds: [...ids.slice(0, 8), ...ids.slice(30, 36), ...ids.slice(60, 64)] },
    { id: 'beta', name: 'Project Beta', memberIds: [...ids.slice(8, 16), ...ids.slice(45, 50), ...ids.slice(70, 74)] },
    { id: 'leads', name: 'Team leads', memberIds: ['p0', 'p25', 'p40', 'p55', 'p30', 'p60'] },
  ];
  // Same mailbox stored twice (older version / imported config / other spelling): 10 records.
  const dups = [0, 3, 26, 33, 41, 47, 58, 62, 71, 77].map((i, k) => ({ id: `d${k}`, name: people[i].name, email: ` ${people[i].email.toUpperCase()}` }));
  dups.forEach((d, k) => groups[(k + 1) % groups.length].memberIds.push(d.id));
  return { source: { type: 'owa' }, persons: [...people, ...dups], groups, profiles: [defaultProfile({ statuses: ['oof', 'workingElsewhere'] })] };
}

// old normalizeConfig (main): no merging of people with the same mailbox
function oldNormalize(cfg) {
  const persons = cfg.persons.filter((p) => p && p.email).map((p) => ({ id: p.id, name: p.name || p.email, email: String(p.email).trim() }));
  const ids = new Set(persons.map((p) => p.id));
  const groups = cfg.groups.map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => ids.has(id)) }));
  return { ...cfg, persons, groups };
}

// ---- simulated background "fetchSchedule" (like src/background.js fetchOwa) -------------
function makeBackend() {
  const stats = { requests: 0, mailboxWindows: 0, mailboxes: new Map() };
  async function fetchSchedule(persons, start, end) {
    const entries = [];
    for (const job of planJobs(persons, start, end)) {
      stats.requests++;
      stats.mailboxWindows += job.persons.length;
      for (const p of job.persons) { const k = p.email.trim().toLowerCase(); stats.mailboxes.set(k, (stats.mailboxes.get(k) || 0) + 1); }
      await sleep(LATENCY.base + LATENCY.perMailbox * job.persons.length);
      entries.push(...demoEntries(job.persons.map((p) => ({ ...p, email: p.email.trim().toLowerCase() })), new Date(job.start), new Date(job.end))
        .filter((e) => e.end > job.start && e.start < job.end));
    }
    return { entries: dedupe(entries), errors: [] };
  }
  return { stats, fetchSchedule };
}

// ---- the two loaders, with the view's surrounding logic -------------------------------------
function visiblePersons(config, groupIds) {
  const shown = config.groups.filter((g) => groupIds.includes(g.id));
  const ids = new Set((shown.length ? shown : config.groups).flatMap((g) => g.memberIds));
  return config.persons.filter((p) => ids.has(p.id));
}

function oldLoader(config, backend) {
  // verbatim logic of loadData() on main
  const state = { config, cache: { base: null, loaded: new Set(), entries: [], errors: [] } };
  const personKey = (p) => `${p.id}|${p.email.toLowerCase()}`;
  return {
    async load(groupIds, start, end, force = false) {
      const persons = visiblePersons(state.config, groupIds);
      const base = `${state.config.source.type}|${start}|${end}`;
      if (force || state.cache.base !== base || state.cache.fatal) state.cache = { base, loaded: new Set(), entries: [], errors: [] };
      const missing = persons.filter((p) => !state.cache.loaded.has(personKey(p)));
      if (!missing.length) return;
      const cache = state.cache;
      const r = await backend.fetchSchedule(missing.map(({ id, name, email }) => ({ id, name, email })), start, end);
      if (state.cache !== cache) return;
      missing.forEach((p) => cache.loaded.add(personKey(p)));
      cache.entries = cache.entries.concat(r.entries);
    },
    entries: () => state.cache.entries,
    config: state.config,
  };
}

function newLoader(config, backend) {
  // verbatim logic of loadData() on this branch
  const state = { config, cache: { base: null, loaded: new Set(), pending: new Set(), entries: [], errors: [] } };
  async function fetchInto(cache, persons, start, end) {
    const r = await backend.fetchSchedule(persons.map(({ id, name, email }) => ({ id, name, email })), start, end);
    if (state.cache !== cache) return;
    cache.entries = cache.entries.concat(r.entries);
  }
  return {
    async load(groupIds, start, end, force = false) {
      const persons = visiblePersons(state.config, groupIds);
      const base = `${state.config.source.type}|${start}|${end}`;
      if (force || state.cache.base !== base || state.cache.fatal) state.cache = { base, loaded: new Set(), pending: new Set(), entries: [], errors: [] };
      const cache = state.cache;
      const missing = persons.filter((p) => !cache.loaded.has(calendarKey(p.email)));
      if (missing.length) {
        missing.forEach((p) => cache.loaded.add(calendarKey(p.email)));
        const job = fetchInto(cache, missing, start, end);
        cache.pending.add(job);
        job.finally(() => cache.pending.delete(job));
      }
      await Promise.all(cache.pending);
    },
    entries: () => state.cache.entries,
    config: state.config,
  };
}

// ---- scenarios -------------------------------------------------------------------------------
const DAY = 86400000;
const START = Date.UTC(2027, 0, 4);
const RANGE = [START, START + 13 * 7 * DAY]; // 3 months → 3 time windows of 42 days
const ALL = [];

const SCENARIOS = [
  { name: '1. Open the view (all 7 teams)', run: (l) => l.load(ALL, ...RANGE) },
  { name: '2. Open + second refresh right away (settings / Outlook week sync)', run: (l) => Promise.all([l.load(ALL, ...RANGE), sleep(30).then(() => l.load(ALL, ...RANGE))]) },
  { name: '3. Show teams one after another, quickly (team bar)', run: async (l) => {
    const order = ['dev', 'qa', 'ops', 'pm', 'alpha', 'beta', 'leads'];
    const shown = [];
    const loads = [];
    for (const g of order) { shown.push(g); loads.push(l.load([...shown], ...RANGE)); await sleep(60); }
    await Promise.all(loads);
  } },
  { name: '4. Development, then Project Alpha + Team leads added (overlapping)', run: async (l) => {
    await l.load(['dev'], ...RANGE);
    await l.load(['dev', 'alpha', 'leads'], ...RANGE);
  } },
];

async function measure(kind, scenario) {
  const raw = scenarioConfig();
  const backend = makeBackend();
  const loader = kind === 'before' ? oldLoader(oldNormalize(raw), backend) : newLoader(normalizeConfig(raw), backend);
  const t0 = performance.now();
  await scenario.run(loader);
  const ms = performance.now() - t0;
  const cfg = loader.config;
  const rows = tableRows(cfg, cfg.profiles[0], loader.entries(), new Date(RANGE[0]), new Date(RANGE[1]));
  const sig = (r) => `${r.person.email.trim().toLowerCase()}|${r.start}|${r.end}|${r.status}|${r.subject}`;
  const unique = new Set(rows.map(sig)).size;
  return {
    ms: Math.round(ms),
    requests: backend.stats.requests,
    mailboxWindows: backend.stats.mailboxWindows,
    calendars: backend.stats.mailboxes.size,
    refetched: [...backend.stats.mailboxes.values()].filter((n) => n > 3).length, // > 3 windows = fetched again
    tableRows: rows.length,
    duplicateRows: rows.length - unique,
    peopleRecords: cfg.persons.length,
  };
}

const COLS = [
  ['ms', 'Load time (ms)'], ['requests', 'Requests'], ['mailboxWindows', 'Mailbox × window fetched'],
  ['refetched', 'Calendars fetched again'], ['tableRows', 'Table rows'], ['duplicateRows', 'Duplicate table rows'],
];

async function runAll() {
  const btn = document.querySelector('#run');
  btn.disabled = true;
  const results = [];
  let html = '';
  for (const s of SCENARIOS) {
    document.querySelector('#status').textContent = `running: ${s.name} …`;
    const before = await measure('before', s);
    const after = await measure('after', s);
    results.push({ scenario: s.name, before, after });
    html += `<h2>${s.name}</h2><table><tr><th></th><th>Before</th><th>After</th><th>Change</th></tr>${COLS.map(([k, label]) => {
      const b = before[k]; const a = after[k];
      const pct = b ? Math.round((a - b) / b * 100) : 0;
      const cls = a < b ? 'good' : a > b ? 'bad' : '';
      return `<tr><td>${label}</td><td>${b}</td><td>${a}</td><td class="${cls}">${a === b ? '=' : `${a - b > 0 ? '+' : ''}${a - b} (${pct > 0 ? '+' : ''}${pct} %)`}</td></tr>`;
    }).join('')}</table>`;
    document.querySelector('#out').innerHTML = html;
  }
  const first = await measure('after', SCENARIOS[0]);
  document.querySelector('#out').insertAdjacentHTML('afterbegin', `<ul>
    <li>80 people in 7 overlapping teams (matrix: departments, projects, leads); 10 extra records for a mailbox that is already stored (other spelling)</li>
    <li>Unique calendars: ${first.calendars}; people records before / after: ${results[0].before.peopleRecords} / ${results[0].after.peopleRecords}</li>
    <li>Range: 13 weeks = 3 request windows per calendar; table filter: out of office + working elsewhere</li></ul>`);
  document.querySelector('#status').textContent = 'done';
  window.benchResults = results;
  btn.disabled = false;
}

document.querySelector('#run').addEventListener('click', runAll);
if (new URLSearchParams(location.search).has('auto')) runAll();
