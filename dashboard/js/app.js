// App shell: boot, router, global filter bar + chips, compare control, breadcrumb, lens, theme, share, zone profile.
import { initDB, registerZones, q, need, onIdle } from './db.js';
import {
  state, DEFAULTS, readURL, setState, hashFor, onChange, setZones, ZONES, ZONE, BOROS, HB_LABEL, PAY, TT, MIN_YM, MAX_YM,
  addMonths, ymLabel, activeFilterText, esc, cmpTarget, cmpLabel, periodLabel, fullPeriod,
} from './state.js';
import { disposeAll } from './charts.js';
import { loadGeo, disposeMaps } from './map.js';
import { applyLens, wireCardTools, $ } from './ui.js';
import { openProfile, closeProfile } from './profile.js';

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
window.addEventListener('error', e => { window.__errs.push(String(e.message)); });

async function boot() {
  const msg = $('#loadMsg'), bar = $('#loadBar');
  const progress = (m, p) => { msg.textContent = m; bar.style.width = Math.round(p * 100) + '%'; };
  try {
    META = await (await fetch('data/meta.json')).json();
    setZones(META.zones);
    readURL();
    const first = PAGES.find(p => p.id === state.page) || PAGES[0];
    await Promise.all([initDB(progress), loadGeo()]);
    await registerZones(ZONES);
    // Only the first page's cubes are fetched up front; other pages load theirs when opened.
    await need(first.tables, (m, f) => progress(m, 0.15 + 0.8 * f));
    progress('Ready', 1);
  } catch (e) {
    console.error(e);
    msg.innerHTML = `<span class="error">Could not start: ${esc(e.message)}</span><br>Serve this folder over HTTP (e.g. <code>python3 -m http.server</code> in <code>dashboard/</code>) and check your internet connection for the CDN libraries.`;
    return;
  }
  $('#loader').remove();
  buildNav();
  buildFilters();
  wireChrome();
  wireCardTools($('#page'));
  onIdle(() => document.querySelectorAll('.card.busy').forEach(c => c.classList.remove('busy')));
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
  renderChips();
  renderCrumbs();
  renderFoot();
  $('#lens').value = state.lens;
  document.querySelectorAll('#nav a').forEach(a => {
    a.href = hashFor({}, a.dataset.page);
    if (a.dataset.page === page.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const token = ++renderToken;
  const alive = () => token === renderToken;
  const root = $('#page');
  if (state.prof && ZONE[state.prof]) openProfile(state.prof, alive); else closeProfile();
  const switching = force || currentPage !== page || !page.update;
  if (switching) {
    disposeAll(); disposeMaps();
    currentPage = page;
    document.title = `${page.title} · Green Taxi Atlas`;
    root.innerHTML = '<div class="loader"><div class="spinner"></div><p>Loading this page’s data…</p></div>';
    // cube_main is always needed: the compare strip and KPI helpers run on it from every page.
    try { await need(['cube_main', ...page.tables]); } catch (e) { root.innerHTML = `<div class="loader"><p class="error">Could not load data: ${esc(e.message)}</p></div>`; return; }
    if (!alive()) return;
    root.innerHTML = '';
    await page.render(root, { alive, META });
    window.scrollTo({ top: 0 });
  }
  // Every card shows a quiet "updating" state until its panel has redrawn.
  root.querySelectorAll('.card').forEach(c => c.classList.add('busy'));
  applyLens(state.lens);
  if (page.update) await page.update(root, { alive, META });
}

// ---------- Nav ----------
function buildNav() {
  $('#nav').innerHTML = PAGES.map((p, i) => `<a data-page="${p.id}" href="${hashFor({}, p.id)}"><span class="n">${i + 1}</span>${p.title}</a>`).join('');
}

// ---------- Filters ----------
function opt(v, l, sel) { return `<option value="${v}"${String(sel) === String(v) ? ' selected' : ''}>${esc(l)}</option>`; }
export function months() { const out = []; for (let ym = MIN_YM; ym <= MAX_YM; ym = addMonths(ym, 1)) out.push(ym); return out; }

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

  // Collapsible filter panel. Remembered per browser; collapsed by default on small screens.
  let open;
  try { open = localStorage.getItem('gta-filters'); } catch (e) {}
  setFiltersOpen(open ? open === 'open' : innerWidth > 860);
  $('#fToggle').addEventListener('click', () => {
    const next = $('#filters').hidden;
    setFiltersOpen(next);
    try { localStorage.setItem('gta-filters', next ? 'open' : 'closed'); } catch (e) {}
  });
}
function setFiltersOpen(on) {
  $('#filters').hidden = !on;
  $('#fToggle').setAttribute('aria-expanded', on);
  document.body.classList.toggle('filters-closed', !on);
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
}

// ---------- Active-filter chips (removable) ----------
function renderChips() {
  const chips = [];
  if (!fullPeriod()) chips.push({ l: periodLabel(), p: { y0: MIN_YM, y1: MAX_YM } });
  if (state.cal === 'fis') chips.push({ l: 'Fiscal calendar', p: { cal: 'cal' } });
  if (state.boro != null && !state.zone) chips.push({ l: BOROS[state.boro], p: { boro: null } });
  if (state.sz) chips.push({ l: state.sz, p: { sz: null } });
  if (state.zone) chips.push({ l: ZONE[state.zone]?.zone, p: { zone: null, prof: null } });
  if (state.hb0 !== 0 || state.hb1 !== 7) chips.push({ l: `${HB_LABEL[state.hb0].slice(0, 2)}:00–${HB_LABEL[state.hb1].slice(3)}:00`, p: { hb0: 0, hb1: 7 } });
  if (state.wk !== 'all') chips.push({ l: state.wk === 'we' ? 'Weekends' : 'Weekdays', p: { wk: 'all' } });
  if (state.pay !== 'all') chips.push({ l: PAY[state.pay], p: { pay: 'all' } });
  if (state.tt !== 'all') chips.push({ l: TT[state.tt], p: { tt: 'all' } });
  const t = cmpTarget();
  const html = chips.map((c, i) => `<span class="chip" role="listitem">${esc(c.l)}<button data-i="${i}" aria-label="Remove filter: ${esc(c.l)}">✕</button></span>`).join('')
    + (t ? `<span class="chip cmp" role="listitem"><span class="dot"></span>vs <b>${esc(cmpLabel())}</b><button data-cmp aria-label="Stop comparing">✕</button></span>` : '');
  $('#chips').innerHTML = html || '<span class="chip-none">All trips · Jan 2017 – Dec 2020</span>';
  $('#chips').querySelectorAll('button[data-i]').forEach(b => b.onclick = () => setState(chips[+b.dataset.i].p));
  $('#chips').querySelector('button[data-cmp]')?.addEventListener('click', () => setState({ cmp: null }));
  $('#fCount').textContent = chips.length ? `(${chips.length})` : '';
  $('#clear').disabled = !chips.length && !t;
}

// ---------- Compare popover ----------
function buildComparePop() {
  const pop = $('#cmpPop');
  const t = cmpTarget() || { kind: state.zone ? 'b' : 'z' };
  const zonesOpt = ZONES.filter(z => z.id < 264).sort((a, b) => a.zone.localeCompare(b.zone)).map(z => opt(z.id, `${z.zone} (${z.borough})`, t.kind === 'z' ? t.id : null)).join('');
  // Default period: the same span one year earlier, clamped to the data.
  const len = (Math.floor(state.y1 / 100) - Math.floor(state.y0 / 100)) * 12 + (state.y1 % 100) - (state.y0 % 100);
  let p0 = addMonths(state.y0, -12); if (p0 < MIN_YM) p0 = MIN_YM;
  let p1 = t.kind === 'p' ? t.y1 : addMonths(p0, len);
  if (t.kind === 'p') p0 = t.y0;
  const mOpts = sel => months().map(m => opt(m, ymLabel(m), sel)).join('');
  pop.innerHTML = `
    <div class="pop-h">Compare the current view with…</div>
    <div class="seg" id="cmpKind" role="group" aria-label="Compare with">
      <button data-k="z">A zone</button><button data-k="b">A borough</button><button data-k="p">Another period</button>
    </div>
    <div class="pop-b" data-k="z"><select id="cmpZ" aria-label="Zone to compare with">${zonesOpt}</select><p class="sub">Tip: Shift-click any zone on a map to compare with it.</p></div>
    <div class="pop-b" data-k="b"><select id="cmpB" aria-label="Borough to compare with">${[1, 2, 3, 4, 5, 6].map(b => opt(b, BOROS[b], t.kind === 'b' ? t.id : (state.boro === 1 ? 2 : 1))).join('')}</select><p class="sub">The current geography (${esc(state.zone ? ZONE[state.zone].zone : state.boro != null ? BOROS[state.boro] : 'all NYC')}) vs this borough, same period and filters.</p></div>
    <div class="pop-b" data-k="p"><div class="row"><select id="cmpP0" aria-label="Compare period from">${mOpts(p0)}</select><select id="cmpP1" aria-label="Compare period to">${mOpts(Math.min(p1, MAX_YM))}</select></div><p class="sub">The current period (${esc(periodLabel())}) vs this one, same geography and filters.</p></div>
    <div class="pop-f"><button class="ghost sm" id="cmpOff" type="button" ${state.cmp ? '' : 'disabled'}>Stop comparing</button><button class="primary sm" id="cmpGo" type="button">Compare</button></div>`;
  let kind = t.kind;
  const show = () => {
    pop.querySelectorAll('#cmpKind button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === kind));
    pop.querySelectorAll('.pop-b').forEach(b => { b.hidden = b.dataset.k !== kind; });
  };
  pop.querySelectorAll('#cmpKind button').forEach(b => b.onclick = () => { kind = b.dataset.k; show(); });
  show();
  $('#cmpGo').onclick = () => {
    const v = kind === 'z' ? 'z' + $('#cmpZ').value : kind === 'b' ? 'b' + $('#cmpB').value : `p${$('#cmpP0').value}-${$('#cmpP1').value}`;
    toggleCompare(false);
    setState({ cmp: v });
  };
  $('#cmpOff').onclick = () => { toggleCompare(false); setState({ cmp: null }); };
}
function toggleCompare(on) {
  const pop = $('#cmpPop');
  if (on) buildComparePop();
  pop.hidden = !on;
  $('#cmpBtn').setAttribute('aria-expanded', on);
  if (on) pop.querySelector('button[aria-pressed="true"]')?.focus();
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
  $('#profBtnWrap').innerHTML = state.zone && state.prof !== state.zone
    ? `<button class="ghost sm" id="profBtn" type="button">ⓘ Open ${esc(ZONE[state.zone].zone)} profile</button>` : '';
  $('#profBtn')?.addEventListener('click', () => setState({ prof: state.zone }));
}

function renderFoot() {
  $('#foot').innerHTML = `<b>Source:</b> NYC TLC Green Taxi (LPEP) trip records 2017–2020 · ${(META.total_clean / 1e6).toFixed(2)}M clean trips of ${(META.total_raw / 1e6).toFixed(2)}M raw ·
    Zones: TLC taxi zones · Calendar: 4-5-4 retail · Weather: NOAA GHCN-Daily, Central Park · Basemaps: Esri World Gray Canvas &amp; Imagery, © OpenStreetMap contributors.<br><b>Active filters:</b> ${esc(activeFilterText())}${state.cmp ? ` · <b>Comparing with:</b> ${esc(cmpLabel())}` : ''}`;
}

// ---------- Chrome ----------
function wireChrome() {
  $('#lens').addEventListener('change', e => setState({ lens: e.target.value, metric: null }));
  $('#clear').addEventListener('click', () => {
    const keep = { page: state.page, lens: state.lens, metric: state.metric, kc: state.kc };
    setState({ ...DEFAULTS, ...keep });
  });
  $('#share').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#share').textContent = '✓ Copied'; } catch (e) { prompt('Copy this link:', location.href); }
    setTimeout(() => { $('#share').textContent = '🔗 Share'; }, 1600);
  });
  $('#theme').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('gta-theme', next); } catch (e) {}
    route(true);
  });
  $('#cmpBtn').addEventListener('click', () => toggleCompare($('#cmpPop').hidden));
  document.addEventListener('click', e => { if (!$('#cmpPop').hidden && !e.target.closest('.cmp-wrap')) toggleCompare(false); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#cmpPop').hidden) { toggleCompare(false); $('#cmpBtn').focus(); } else if (state.prof) setState({ prof: null });
  });
}

export { q };
boot();
