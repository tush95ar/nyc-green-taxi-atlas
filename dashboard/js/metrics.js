// Shared metric definitions + queries used across pages.
import { q } from './db.js';
import { where, fmt, state } from './state.js';

export const MIN_N = 50; // ratio metrics hidden for zones with fewer trips (noise)

export const METRICS = {
  n:     { label: 'Pickups', fmt: v => fmt.n(v) },
  do:    { label: 'Drop-offs', fmt: v => fmt.n(v) },
  net:   { label: 'Net flow (drop-offs − pickups)', fmt: v => (v > 0 ? '+' : '') + fmt.n(v), diverging: true },
  rev:   { label: 'Revenue', fmt: v => fmt.usd(v) },
  fare:  { label: 'Average fare', fmt: v => fmt.usd2(v) },
  tip:   { label: 'Tip % (card trips)', fmt: v => fmt.pct(v) },
  speed: { label: 'Average speed', fmt: v => fmt.mph(v) },
  rpm:   { label: 'Revenue per mile', fmt: v => fmt.usd2(v) },
  dist:  { label: 'Average distance', fmt: v => fmt.mi(v) },
};
export const LENS_METRIC = { exec: 'n', ops: 'speed', fin: 'rev', policy: 'net' };
export const metricFor = () => state.metric && METRICS[state.metric] ? state.metric : LENS_METRIC[state.lens];

/** Per-zone values for the choropleth. Geography filter is not applied (every zone is coloured). */
export async function zoneValues(metric, extraOpts = {}) {
  const ign = [];
  let rows;
  if (metric === 'do' || metric === 'net') {
    const wd = where('od', { geo: false, ...extraOpts }); ign.push(...wd.ign);
    const d = await q(`SELECT dz id, sum(n)::DOUBLE v FROM cube_od ${wd.sql} GROUP BY 1`);
    if (metric === 'do') rows = d;
    else {
      const wp = where('od', { geo: false, ...extraOpts });
      const p = await q(`SELECT pu id, sum(n)::DOUBLE v FROM cube_od ${wp.sql} GROUP BY 1`);
      const m = {}; d.forEach(r => { m[r.id] = (m[r.id] || 0) + r.v; }); p.forEach(r => { m[r.id] = (m[r.id] || 0) - r.v; });
      rows = Object.entries(m).map(([id, v]) => ({ id: +id, v }));
    }
  } else if (metric === 'fare') {
    const w = where('fin', { geo: false, ...extraOpts }); ign.push(...w.ign);
    rows = await q(`SELECT pu id, CASE WHEN sum(n) >= ${MIN_N} THEN sum(fare)/sum(n)/100 END AS v FROM cube_fin ${w.sql} GROUP BY 1`);
  } else {
    const w = where('main', { geo: false, ...extraOpts }); ign.push(...w.ign);
    const expr = {
      n: 'sum(n)::DOUBLE',
      rev: 'sum(rev)/100.0',
      tip: `CASE WHEN sum(card_n) >= ${MIN_N} AND sum(card_fare) > 0 THEN sum(card_tip)/sum(card_fare) END`,
      speed: `CASE WHEN sum(n) >= ${MIN_N} AND sum(dur) > 0 THEN (sum(dist)/100.0)/(sum(dur)/60.0) END`,
      rpm: `CASE WHEN sum(n) >= ${MIN_N} AND sum(dist) > 0 THEN sum(rev)/sum(dist)::DOUBLE END`,
      dist: `CASE WHEN sum(n) >= ${MIN_N} THEN sum(dist)/100.0/sum(n) END`,
    }[metric];
    rows = await q(`SELECT pu id, ${expr} AS v, sum(n)::DOUBLE AS n FROM cube_main ${w.sql} GROUP BY 1`);
  }
  const values = {};
  rows.forEach(r => { if (r.v != null) values[r.id] = r.v; });
  return { values, ign };
}

/** Headline KPIs for the current filters (optionally a shifted period or a specific zone). */
export async function kpis(opts = {}) {
  const w = where('main', opts);
  const [r] = await q(`SELECT sum(n)::DOUBLE n, sum(rev)/100.0 rev, sum(tip)/100.0 tip, sum(dist)/100.0 dist, sum(dur)::DOUBLE dur,
      sum(card_n)::DOUBLE card_n, sum(card_tip)/100.0 card_tip, sum(card_fare)/100.0 card_fare FROM cube_main ${w.sql}`);
  const n = r.n || 0;
  return {
    ign: w.ign, n, rev: r.rev, avgFare: n ? r.rev / n : null, tipPct: r.card_fare ? r.card_tip / r.card_fare : null,
    avgDur: n ? r.dur / n : null, avgDist: n ? r.dist / n : null, speed: r.dur ? r.dist / (r.dur / 60) : null,
    cardShare: n ? r.card_n / n : null,
  };
}
export const KPI_DEFS = [
  { k: 'n', label: 'Trips', f: v => fmt.n(v, 2), page: 'time' },
  { k: 'rev', label: 'Gross revenue', f: v => fmt.usd(v, 2), page: 'finance' },
  { k: 'avgFare', label: 'Avg total / trip', f: v => fmt.usd2(v), page: 'finance' },
  { k: 'tipPct', label: 'Tip % (card)', f: v => fmt.pct(v), page: 'finance' },
  { k: 'avgDur', label: 'Avg duration', f: v => fmt.min(v), page: 'ops' },
  { k: 'avgDist', label: 'Avg distance', f: v => fmt.mi(v), page: 'ops' },
];
