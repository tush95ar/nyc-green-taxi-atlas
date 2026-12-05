// Global, URL-encoded filter state + SQL WHERE builders shared by every page.

export const BOROS = { 1: 'Manhattan', 2: 'Brooklyn', 3: 'Queens', 4: 'Bronx', 5: 'Staten Island', 6: 'EWR', 0: 'Unknown' };
export const BORO_ID = Object.fromEntries(Object.entries(BOROS).map(([k, v]) => [v, +k]));
export const HB_LABEL = ['00–03', '03–06', '06–09', '09–12', '12–15', '15–18', '18–21', '21–24'];
export const PAY = { all: 'All payments', 1: 'Credit card', 2: 'Cash', 3: 'Other / unknown' };
export const PAY_NAME = { 1: 'Credit card', 2: 'Cash', 3: 'No charge / dispute', 0: 'Unknown (no code)' };
export const TT = { all: 'All trip types', 1: 'Street-hail', 2: 'Dispatch', 0: 'Unknown' };
export const RATE_NAME = { 1: 'Standard', 2: 'JFK / Newark', 3: 'Nassau / Westchester', 4: 'Negotiated', 5: 'Group / other', 0: 'Unknown' };
export const VENDOR_NAME = { 1: 'Creative Mobile (CMT)', 2: 'VeriFone', 0: 'Unknown' };
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const MIN_YM = 201701, MAX_YM = 202012;

const DEFAULTS = {
  page: 'overview', y0: MIN_YM, y1: MAX_YM, boro: null, sz: null, zone: null, cz: null,
  hb0: 0, hb1: 7, wk: 'all', pay: 'all', tt: 'all', lens: 'exec', cal: 'cal', metric: null,
};

export const state = { ...DEFAULTS };
export let ZONES = [];          // [{id, borough, zone, service_zone, boro}]
export const ZONE = {};         // id -> zone
const listeners = new Set();

export function setZones(z) {
  ZONES = z.map(r => ({ ...r, boro: BORO_ID[r.borough] ?? 0 }));
  ZONES.forEach(r => { ZONE[r.id] = r; });
  return ZONES;
}

// ---------- URL <-> state ----------
const NUM = ['y0', 'y1', 'boro', 'zone', 'cz', 'hb0', 'hb1'];
export function readURL() {
  const h = location.hash.replace(/^#\/?/, '');
  const [page, qs] = h.split('?');
  const p = new URLSearchParams(qs || '');
  Object.assign(state, DEFAULTS);
  if (page) state.page = page;
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'page' || !p.has(k)) continue;
    const v = p.get(k);
    state[k] = NUM.includes(k) ? (v === '' ? null : +v) : v;
  }
  if (state.y0 > state.y1) [state.y0, state.y1] = [state.y1, state.y0];
}
export function hashFor(patch = {}, page) {
  const s = { ...state, ...patch };
  const p = new URLSearchParams();
  for (const k of Object.keys(DEFAULTS)) {
    if (k === 'page') continue;
    if (s[k] !== DEFAULTS[k] && s[k] !== undefined) p.set(k, s[k] ?? '');
  }
  const qs = p.toString();
  return `#/${page || s.page}${qs ? '?' + qs : ''}`;
}
export function setState(patch, opts = {}) {
  Object.assign(state, patch);
  if (state.y0 > state.y1) [state.y0, state.y1] = [state.y1, state.y0];
  const h = hashFor({}, state.page);
  if (location.hash !== h) {
    if (opts.replace) history.replaceState(null, '', h); else history.pushState(null, '', h);
  }
  listeners.forEach(fn => fn(state));
}
export function onChange(fn) { listeners.add(fn); }

// ---------- Filter semantics ----------
export function geoIds() {
  if (state.zone) return [state.zone];
  let z = ZONES;
  if (state.boro != null) z = z.filter(r => r.boro === state.boro);
  if (state.sz) z = z.filter(r => r.service_zone === state.sz);
  if (z.length === ZONES.length) return null;
  return z.map(r => r.id);
}
const ymToDate = (ym, end) => {
  const y = Math.floor(ym / 100), m = ym % 100;
  if (!end) return `${y}-${String(m).padStart(2, '0')}-01`;
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
};
export const periodDates = () => [ymToDate(state.y0), ymToDate(state.y1, true)];
export const fullPeriod = () => state.y0 === MIN_YM && state.y1 === MAX_YM;
const hourActive = () => !(state.hb0 === 0 && state.hb1 === 7);

/**
 * WHERE clause for a cube. Returns {sql, ign} where ign lists active filters the cube cannot honour.
 * opts.geo=false skips the geographic filter (maps colour every zone); opts.shift=n shifts period by n months.
 * opts.zoneOverride = id filters a specific zone (compare mode); opts.col = column for zone (pu/dz).
 */
export function where(cube, opts = {}) {
  const c = [], ign = [];
  const P = opts.t ? opts.t + '.' : '';   // table alias prefix for joins
  let y0 = state.y0, y1 = state.y1;
  if (opts.shift) { y0 = addMonths(y0, opts.shift); y1 = addMonths(y1, opts.shift); }
  if (opts.period) [y0, y1] = opts.period;
  const yr0 = Math.floor(y0 / 100), yr1 = Math.floor(y1 / 100);
  const periodFull = y0 === MIN_YM && y1 === MAX_YM;

  // period
  if (!opts.noPeriod) {
    if (cube === 'main' || cube === 'fin') { if (!periodFull || opts.shift) c.push(`${P}ym BETWEEN ${y0} AND ${y1}`); }
    else if (cube === 'daily') { c.push(`${P}d BETWEEN DATE '${ymToDate(y0)}' AND DATE '${ymToDate(y1, true)}'`); }
    else if (cube === 'mix') { c.push(`${P}yq BETWEEN ${yr0 * 10 + Math.ceil((y0 % 100) / 3)} AND ${yr1 * 10 + Math.ceil((y1 % 100) / 3)}`); if (!periodFull && ((y0 % 100 - 1) % 3 || (y1 % 100) % 3)) ign.push('period≈quarter'); }
    else { // dow, od, dist: yearly grain
      c.push(`${P}yr BETWEEN ${yr0} AND ${yr1}`);
      if (!periodFull && !(y0 % 100 === 1 && y1 % 100 === 12)) ign.push('period≈year');
    }
  }
  // geography
  const col = P + (opts.col || 'pu');
  if (opts.zoneOverride != null) c.push(`${col} = ${opts.zoneOverride}`);
  else if (opts.geo !== false) {
    if (cube === 'dist') {
      const b = state.zone ? ZONE[state.zone]?.boro : state.boro;
      if (b != null) c.push(`${P}boro = ${b}`);
      if (state.zone) ign.push('zone→borough');
      if (state.sz) ign.push('service zone');
    } else {
      const ids = geoIds();
      if (ids) c.push(ids.length ? `${col} IN (${ids.join(',')})` : 'FALSE');
    }
  }
  // hour
  if (hourActive() && !opts.noHour) {
    if (cube === 'main') c.push(`${P}hb BETWEEN ${state.hb0} AND ${state.hb1}`);
    else if (cube === 'dow') c.push(`${P}hr BETWEEN ${state.hb0 * 3} AND ${state.hb1 * 3 + 2}`);
    else ign.push('hour');
  }
  // weekday/weekend
  if (state.wk !== 'all' && !opts.noWk) {
    const we = state.wk === 'we';
    if (cube === 'main') c.push(`${P}wk = ${we ? 1 : 0}`);
    else if (cube === 'dow') c.push(we ? `${P}dow > 5` : `${P}dow <= 5`);
    else if (cube === 'daily') c.push(we ? `isodow(${P}d) > 5` : `isodow(${P}d) <= 5`);
    else ign.push('day type');
  }
  // payment / trip type
  if (state.pay !== 'all' && !opts.noPay) {
    if (cube === 'daily') ign.push('payment');
    else c.push(state.pay === '3' ? `${P}pay IN (0,3)` : `${P}pay = ${state.pay}`);
  }
  if (state.tt !== 'all' && !opts.noTT) {
    if (cube === 'daily') ign.push('trip type');
    else c.push(`${P}tt = ${state.tt}`);
  }
  if (opts.extra) c.push(opts.extra);
  return { sql: c.length ? 'WHERE ' + c.join(' AND ') : '', ign };
}

export function addMonths(ym, n) {
  let y = Math.floor(ym / 100), m = ym % 100 - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return y * 100 + m + 1;
}
export const ymLabel = ym => new Date(Date.UTC(Math.floor(ym / 100), ym % 100 - 1, 1)).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
export function periodLabel() {
  if (fullPeriod()) return 'Jan 2017 – Dec 2020';
  if (state.y0 === state.y1) return ymLabel(state.y0);
  return `${ymLabel(state.y0)} – ${ymLabel(state.y1)}`;
}
export function geoLabel() {
  if (state.zone) return `${ZONE[state.zone]?.zone} (${ZONE[state.zone]?.borough})`;
  const parts = [];
  if (state.boro != null) parts.push(BOROS[state.boro]);
  if (state.sz) parts.push(state.sz);
  return parts.length ? parts.join(' · ') : 'All NYC';
}
export function activeFilterText() {
  const f = [periodLabel(), geoLabel()];
  if (state.hb0 !== 0 || state.hb1 !== 7) f.push(`${HB_LABEL[state.hb0].slice(0, 2)}:00–${HB_LABEL[state.hb1].slice(3)}:00`);
  if (state.wk !== 'all') f.push(state.wk === 'we' ? 'Weekends' : 'Weekdays');
  if (state.pay !== 'all') f.push(PAY[state.pay]);
  if (state.tt !== 'all') f.push(TT[state.tt]);
  return f.join(' · ');
}

// ---------- Formatting ----------
export const fmt = {
  n(v, d = 1) {
    if (v == null || isNaN(v)) return '–';
    if (Math.abs(v) < 1e4) return Math.round(v).toLocaleString('en-US');
    return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: d }).format(v);
  },
  int: v => (v == null || isNaN(v)) ? '–' : Math.round(v).toLocaleString('en-US'),
  usd(v, d = 1) {
    if (v == null || isNaN(v)) return '–';
    if (Math.abs(v) < 1e4) return '$' + v.toFixed(Math.abs(v) < 100 ? 2 : 0);
    return '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: d }).format(v);
  },
  usd2: v => (v == null || isNaN(v)) ? '–' : '$' + v.toFixed(2),
  pct: (v, d = 1) => (v == null || isNaN(v)) ? '–' : (v * 100).toFixed(d) + '%',
  dpct(v) { if (v == null || !isFinite(v)) return '–'; const s = (v * 100).toFixed(1); return (v > 0 ? '+' : '') + s + '%'; },
  mi: v => (v == null || isNaN(v)) ? '–' : v.toFixed(2) + ' mi',
  min: v => (v == null || isNaN(v)) ? '–' : v.toFixed(1) + ' min',
  mph: v => (v == null || isNaN(v)) ? '–' : v.toFixed(1) + ' mph',
};
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
