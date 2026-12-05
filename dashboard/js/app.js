// App shell: boot, router, global filter bar, breadcrumb, lens, theme, share.
import { initDB, registerZones, q } from './db.js';
import { state, readURL, setState, hashFor, onChange, setZones, ZONES, ZONE, BOROS, HB_LABEL, PAY, TT, MIN_YM, MAX_YM, addMonths, ymLabel, activeFilterText, esc } from './state.js';
import { disposeAll } from './charts.js';
import { loadGeo, disposeMaps } from './map.js';
import { applyLens, $ } from './ui.js';

import overview from './pages/overview.js';
import geo from './pages/geo.js';
import time from './pages/time.js';
import finance from './pages/finance.js';
import ops from './pages/ops.js';
import mix from './pages/mix.js';
import quality from './pages/quality.js';

const PAGES = [overview, geo, time, finance, ops, mix, quality];
export let META = null;
let renderToken = 0;
let currentPage = null;

// ---------- Boot ----------
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.__errs = [];
window.addEventListener('unhandledrejection', e => { window.__errs.push(String(e.reason?.message || e.reason)); console.error(e.reason); });
async function boot() {
  const msg = $('#loadMsg'), bar = $('#loadBar');
  const progress = (m, p) => { msg.textContent = m; bar.style.width = Math.round(p * 100) + '%'; };
  try {
    META = await (await fetch('data/meta.json')).json();
    setZones(META.zones);
    const [, ] = await Promise.all([initDB(progress), loadGeo()]);
    await registerZones(ZONES);
    progress('Ready', 1);
  } catch (e) {
    console.error(e);
    msg.innerHTML = `<span class="error">Could not start: ${esc(e.message)}</span><br>Serve this folder over HTTP (e.g. <code>python3 -m http.server</code> in <code>dashboard/</code>) and check your internet connection for the CDN libraries.`;
    return;
  }
  $('#loader').remove();
  readURL();
  buildNav();
  buildFilters();
  wireChrome();
  onChange(() => route());
  window.addEventListener('popstate', () => { readURL(); route(); });
  window.addEventListener('hashchange', () => { readURL(); route(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => route(true));
  route(true);
}

// ---------- Router ----------
async function route(force = false) {
  const page = PAGES.find(p => p.id === state.page) || PAGES[0];
  state.page = page.id;
  syncFilters();
  renderCrumbs();
  renderFoot();
  $('#lens').value = state.lens;
  document.querySelectorAll('#nav a').forEach(a => {
    a.href = hashFor({}, a.dataset.page);
    a.toggleAttribute('aria-current', a.dataset.page === page.id);
    if (a.dataset.page === page.id) a.setAttribute('aria-current', 'page');
  });
  const token = ++renderToken;
  const alive = () => token === renderToken;
  const root = $('#page');
  // Pages that can update in place (keep their map) implement update(); otherwise full re-render.
  if (!force && currentPage === page && page.update) {
    await page.update(root, { alive, META });
  } else {
    disposeAll(); disposeMaps();
    currentPage = page;
    document.title = `${page.title} · Green Taxi Atlas`;
    root.innerHTML = '';
    await page.render(root, { alive, META });
    if (page.update) await page.update(root, { alive, META });
    window.scrollTo({ top: 0 });
  }
  applyLens(state.lens);
}

// ---------- Nav ----------
function buildNav() {
  $('#nav').innerHTML = PAGES.map((p, i) => `<a data-page="${p.id}" href="${hashFor({}, p.id)}"><span class="n">${i + 1}</span>${p.title}</a>`).join('');
}

// ---------- Filters ----------
function opt(v, l, sel) { return `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}>${esc(l)}</option>`; }
function months() { const out = []; for (let ym = MIN_YM; ym <= MAX_YM; ym = addMonths(ym, 1)) out.push(ym); return out; }

function buildFilters() {
  const el = $('#filters');
  const byBoro = {};
  ZONES.filter(z => z.id < 264).forEach(z => (byBoro[z.borough] ||= []).push(z));
  el.innerHTML = `
    <div class="f"><span>Period</span>
      <div class="seg" id="fYear" role="group" aria-label="Year">
        <button data-y="all">All</button><button data-y="2017">2017</button><button data-y="2018">2018</button><button data-y="2019">2019</button><button data-y="2020">2020</button>
      </div>
      <select id="fY0" aria-label="From month">${months().map(m => opt(m, ymLabel(m))).join('')}</select>
      <select id="fY1" aria-label="To month">${months().map(m => opt(m, ymLabel(m))).join('')}</select>
      <div class="seg" id="fCal" role="group" aria-label="Calendar type" title="Fiscal uses the 4-5-4 retail calendar (FY starts in February)"><button data-c="cal">Calendar</button><button data-c="fis">Fiscal</button></div>
    </div>
    <div class="f"><span>Where</span>
      <select id="fBoro" aria-label="Borough"><option value="">All boroughs</option>${[1, 2, 3, 4, 5, 6].map(b => opt(b, BOROS[b])).join('')}</select>
      <select id="fSz" aria-label="Service zone"><option value="">All service zones</option>${['Boro Zone', 'Yellow Zone', 'Airports', 'EWR'].map(s => opt(s, s)).join('')}</select>
      <select id="fZone" aria-label="Pickup zone"><option value="">All zones</option>${Object.keys(byBoro).sort().map(b => `<optgroup label="${esc(b)}">${byBoro[b].sort((a, c) => a.zone.localeCompare(c.zone)).map(z => opt(z.id, z.zone)).join('')}</optgroup>`).join('')}</select>
    </div>
    <div class="f"><span>When</span>
      <select id="fH0" aria-label="From hour">${HB_LABEL.map((l, i) => opt(i, l.slice(0, 2) + ':00')).join('')}</select>
      <select id="fH1" aria-label="To hour">${HB_LABEL.map((l, i) => opt(i, l.slice(3) + ':00')).join('')}</select>
      <div class="seg" id="fWk" role="group" aria-label="Day type"><button data-w="all">All days</button><button data-w="wd">Weekdays</button><button data-w="we">Weekends</button></div>
    </div>
    <div class="f"><span>How</span>
      <select id="fPay" aria-label="Payment type">${Object.entries(PAY).map(([k, v]) => opt(k, v)).join('')}</select>
      <select id="fTT" aria-label="Trip type">${Object.entries(TT).map(([k, v]) => opt(k, v)).join('')}</select>
    </div>`;
  el.querySelectorAll('#fYear button').forEach(b => b.addEventListener('click', () => {
    const y = b.dataset.y;
    if (y === 'all') return setState({ y0: MIN_YM, y1: MAX_YM });
    if (state.cal === 'fis') return setState({ y0: +y * 100 + 2, y1: Math.min(MAX_YM, (+y + 1) * 100 + 1) });
    setState({ y0: +y * 100 + 1, y1: +y * 100 + 12 });
  }));
  el.querySelectorAll('#fCal button').forEach(b => b.addEventListener('click', () => setState({ cal: b.dataset.c })));
  el.querySelectorAll('#fWk button').forEach(b => b.addEventListener('click', () => setState({ wk: b.dataset.w })));
  $('#fY0').addEventListener('change', e => setState({ y0: +e.target.value }));
  $('#fY1').addEventListener('change', e => setState({ y1: +e.target.value }));
  $('#fBoro').addEventListener('change', e => setState({ boro: e.target.value === '' ? null : +e.target.value, zone: null }));
  $('#fSz').addEventListener('change', e => setState({ sz: e.target.value || null, zone: null }));
  $('#fZone').addEventListener('change', e => { const z = e.target.value ? +e.target.value : null; setState({ zone: z, boro: z ? ZONE[z].boro : state.boro }); });
  $('#fH0').addEventListener('change', e => setState({ hb0: Math.min(+e.target.value, state.hb1) }));
  $('#fH1').addEventListener('change', e => setState({ hb1: Math.max(+e.target.value, state.hb0) }));
  $('#fPay').addEventListener('change', e => setState({ pay: e.target.value }));
  $('#fTT').addEventListener('change', e => setState({ tt: e.target.value }));
}

function syncFilters() {
  const yr = (state.y0 % 100 === 1 && state.y1 === state.y0 + 11) ? String(Math.floor(state.y0 / 100))
    : (state.y0 % 100 === 2 && (state.y1 === state.y0 + 99 || (state.y0 === 202002 && state.y1 === MAX_YM))) ? String(Math.floor(state.y0 / 100))
    : (state.y0 === MIN_YM && state.y1 === MAX_YM ? 'all' : '');
  document.querySelectorAll('#fYear button').forEach(b => b.setAttribute('aria-pressed', b.dataset.y === yr));
  document.querySelectorAll('#fCal button').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === state.cal));
  document.querySelectorAll('#fWk button').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === state.wk));
  $('#fY0').value = state.y0; $('#fY1').value = state.y1;
  $('#fBoro').value = state.boro ?? ''; $('#fSz').value = state.sz ?? ''; $('#fZone').value = state.zone ?? '';
  $('#fH0').value = state.hb0; $('#fH1').value = state.hb1;
  $('#fPay').value = state.pay; $('#fTT').value = state.tt;
  const cz = $('#compareChip');
  cz.innerHTML = state.cz ? `<span class="chip">Comparing with <b>${esc(ZONE[state.cz]?.zone)}</b><button aria-label="Stop comparing" id="czx">✕</button></span>` : '';
  if (state.cz) $('#czx').onclick = () => setState({ cz: null });
}

// ---------- Breadcrumb ----------
function renderCrumbs() {
  const parts = [{ l: 'NYC', p: { boro: null, sz: null, zone: null, hb0: 0, hb1: 7 } }];
  const boro = state.zone ? ZONE[state.zone]?.boro : state.boro;
  if (boro != null) parts.push({ l: BOROS[boro], p: { boro, zone: null, hb0: 0, hb1: 7 } });
  if (state.zone) parts.push({ l: ZONE[state.zone]?.zone, p: { hb0: 0, hb1: 7 } });
  if (state.hb0 !== 0 || state.hb1 !== 7) parts.push({ l: `${HB_LABEL[state.hb0].slice(0, 2)}:00–${HB_LABEL[state.hb1].slice(3)}:00`, p: {} });
  $('#crumbs').innerHTML = parts.map((x, i) => `${i ? '<span class="sep">›</span>' : ''}<button data-i="${i}" ${i === parts.length - 1 ? 'aria-current="true"' : ''}>${esc(x.l)}</button>`).join('');
  $('#crumbs').querySelectorAll('button').forEach(b => b.onclick = () => setState(parts[+b.dataset.i].p));
}

function renderFoot() {
  $('#foot').innerHTML = `<b>Source:</b> NYC TLC Green Taxi (LPEP) trip records 2017–2020 · ${(META.total_clean / 1e6).toFixed(2)}M clean trips of ${(META.total_raw / 1e6).toFixed(2)}M raw ·
    Zones: TLC taxi zones · Calendar: 4-5-4 retail · Basemaps: Esri World Gray Canvas &amp; Imagery, © OpenStreetMap contributors.<br><b>Active filters:</b> ${esc(activeFilterText())}`;
}

// ---------- Chrome ----------
function wireChrome() {
  $('#lens').addEventListener('change', e => setState({ lens: e.target.value, metric: null }));
  $('#clear').addEventListener('click', () => setState({ y0: MIN_YM, y1: MAX_YM, boro: null, sz: null, zone: null, cz: null, hb0: 0, hb1: 7, wk: 'all', pay: 'all', tt: 'all' }));
  $('#share').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#share').textContent = '✓ Link copied'; } catch (e) { prompt('Copy this link:', location.href); }
    setTimeout(() => { $('#share').textContent = '🔗 Share view'; }, 1600);
  });
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('gta-theme', next); } catch (e) {}
    route(true);
  });
}

export { q };
boot();
