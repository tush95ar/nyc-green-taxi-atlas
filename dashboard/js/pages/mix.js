// Page 6 — Service Mix & Policy
import { q } from '../db.js';
import { state, setState, where, fmt, esc, ZONE, ymLabel, RATE_NAME, VENDOR_NAME, TT } from '../state.js';
import { card, setIgnored, $ } from '../ui.js';
import { chart, axis, css, series, empty, barStyle } from '../charts.js';
import { zoneMap } from '../map.js';
import { onZoneClick, compareStrip, cmpZone } from './common.js';

let mapApi = null;
const yqLabel = yq => `${Math.floor(yq / 10)} Q${yq % 10}`;

export default {
  id: 'mix', title: 'Service Mix & Policy', tables: ['cube_main', 'cube_mix', 'cube_fin'],
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Service Mix & Policy</h1><p>Green ("boro") taxis may pick up street hails only outside the Yellow Zone (Manhattan below E 96th / W 110th St) and away from the airports. This page tracks that rule, along with street-hail vs dispatch, vendors, rate codes, passengers and the 2019 congestion surcharge.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'mSz', title: 'Street-hail pickups inside restricted areas', sub: 'Share of street-hail pickups each month that started in the Yellow Zone or at an airport. Lower means fewer pickups where street hails are restricted.', cls: 'c7', lens: 'exec:2,ops:3,fin:5,policy:1', body: '<div class="chart" id="mSzEl"></div>' })}
        ${card({ id: 'mMap', title: 'Street-hail pickups by zone', sub: 'Dashed red outline is Manhattan below 96th St (approximate congestion zone). Click a zone to filter.', cls: 'c5', lens: 'exec:3,ops:4,fin:6,policy:2', body: '<div class="map" id="mMapEl" style="height:300px"></div>' })}
        ${card({ id: 'mTT', title: 'Street-hail vs dispatch', sub: 'Share of trips by trip type per quarter. Click a series to filter to it.', cls: 'c6', lens: 'exec:1,ops:2,fin:4,policy:3', body: '<div class="chart" id="mTTEl"></div>' })}
        ${card({ id: 'mVen', title: 'Vendor share', sub: 'Share of trips by technology vendor per quarter. "Unknown" are records with no vendor code (late 2019 onward).', cls: 'c6', lens: 'exec:4,ops:5,fin:7,policy:4', body: '<div class="chart" id="mVenEl"></div>' })}
        ${card({ id: 'mCong', title: 'Congestion surcharge (from 2019)', sub: 'NY State surcharge on trips that start, end or pass through Manhattan below 96th St. It began 1 Feb 2019, and the 2017–2018 files have no column for it.', cls: 'c6', lens: 'exec:5,ops:7,fin:2,policy:5', body: '<div class="stat-row" id="mCongStats"></div><div class="chart short" id="mCongEl"></div>' })}
        ${card({ id: 'mRate', title: 'Rate code mix', sub: 'Which tariff the meter used.', cls: 'c3', lens: 'exec:6,ops:6,fin:3,policy:6', body: '<div class="chart" id="mRateEl"></div>' })}
        ${card({ id: 'mPax', title: 'Passengers per trip', sub: 'Count entered by the driver.', cls: 'c3', lens: 'exec:7,ops:8,fin:8,policy:7', body: '<div class="chart" id="mPaxEl"></div>' })}
      </div>`;
    mapApi = zoneMap($('#mMapEl'), { onZone: onZoneClick, layers: { congestion: true, airports: true } });
  },

  async update(root, { alive }) {
    compareStrip($('#cmp'), alive);
    this.sz(alive); this.map(alive); this.tt(alive); this.vendor(alive); this.cong(alive); this.rate(alive); this.pax(alive);
  },

  async sz(alive) {
    const w = where('main', { noTT: true, extra: 'tt = 1' });
    const rows = await q(`SELECT ym, sum(n) FILTER (WHERE z.sz IN ('Yellow Zone','Airports','EWR'))::DOUBLE / sum(n) r, sum(n) FILTER (WHERE z.sz = 'Yellow Zone')::DOUBLE / sum(n) y, sum(n)::DOUBLE n
      FROM cube_main c JOIN zones z ON z.id = c.pu ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#mSzEl');
    if (!rows.length) return empty(el);
    const [c1, c2] = series();
    chart(el, {
      legend: { data: ['Yellow Zone + airports', 'Yellow Zone only'] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => ymLabel(r.ym)), boundaryGap: false }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => fmt.pct(v) },
      series: [
        { name: 'Yellow Zone + airports', type: 'line', showSymbol: false, data: rows.map(r => r.r), lineStyle: { width: 2, color: c1 }, itemStyle: { color: c1 }, areaStyle: { color: c1, opacity: 0.08 } },
        { name: 'Yellow Zone only', type: 'line', showSymbol: false, data: rows.map(r => r.y), lineStyle: { width: 2, color: c2 }, itemStyle: { color: c2 } },
      ],
    });
    setIgnored('mSz', [...w.ign, ...(state.tt !== 'all' ? ['trip type (street-hail only)'] : [])]);
  },

  async map(alive) {
    const w = where('main', { geo: false, noTT: true, extra: 'tt = 1' });
    const rows = await q(`SELECT pu id, sum(n)::DOUBLE v FROM cube_main ${w.sql} GROUP BY 1`);
    if (!alive()) return;
    const v = {}; rows.forEach(r => { v[r.id] = r.v; });
    mapApi.setValues(v, { label: 'Street-hail pickups', format: x => fmt.n(x) });
    mapApi.setSelected(state.zone, cmpZone());
    setIgnored('mMap', w.ign);
  },

  async tt(alive) {
    const w = where('mix', { noTT: true });
    const rows = await q(`SELECT yq, tt, sum(n)::DOUBLE n FROM cube_mix ${w.sql} GROUP BY 1,2 ORDER BY 1`);
    if (!alive()) return;
    this.share($('#mTTEl'), rows, 'tt', [1, 2, 0], k => TT[k], p => setState({ tt: state.tt === String(p) ? 'all' : String(p) }), k => state.tt === 'all' || state.tt === String(k));
    setIgnored('mTT', w.ign);
  },

  async vendor(alive) {
    const w = where('mix');
    const rows = await q(`SELECT yq, vendor, sum(n)::DOUBLE n FROM cube_mix ${w.sql} GROUP BY 1,2 ORDER BY 1`);
    if (!alive()) return;
    this.share($('#mVenEl'), rows, 'vendor', [2, 1, 0], k => VENDOR_NAME[k]);
    setIgnored('mVen', w.ign);
  },

  share(el, rows, key, order, name, onClick, active = () => true) {
    if (!rows.length) return empty(el);
    const yqs = [...new Set(rows.map(r => r.yq))];
    const tot = {}; rows.forEach(r => { tot[r.yq] = (tot[r.yq] || 0) + r.n; });
    const keys = order.filter(k => rows.some(r => r[key] === k && r.n > 0));
    const cols = series();
    chart(el, {
      legend: { data: keys.map(name) }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: yqs.map(yqLabel) }),
      yAxis: axis({ type: 'value', max: 1, axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmt.pct(v) },
      series: keys.map((k, i) => ({
        name: name(k), type: 'bar', stack: 's', barCategoryGap: '20%',
        itemStyle: { color: cols[order.indexOf(k)], borderColor: css('--surface'), borderWidth: 1, opacity: active(k) ? 1 : 0.3 },
        data: yqs.map(yq => (rows.find(r => r.yq === yq && r[key] === k)?.n || 0) / tot[yq]),
      })),
    }, onClick ? { click: p => onClick(keys[p.seriesIndex]) } : {});
  },

  async cong(alive) {
    const w = where('fin', { extra: 'ym >= 201901' });
    const rows = await q(`SELECT ym, sum(cong)/100.0 c, sum(n)::DOUBLE n FROM cube_fin ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#mCongEl');
    const tot = rows.reduce((s, r) => s + r.c, 0), n = rows.filter(r => r.ym >= 201902).reduce((s, r) => s + r.n, 0);
    $('#mCongStats').innerHTML = rows.length ? `<div><b>${fmt.usd(tot, 2)}</b><span>collected (in period)</span></div><div><b>${fmt.usd2(n ? tot / n : 0)}</b><span>average per trip since Feb 2019</span></div>` : '';
    if (!rows.length) return empty(el, 'The period has no months from 2019 onward.');
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 12, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => ymLabel(r.ym)) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.usd(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const r = rows[p[0].dataIndex]; return `${p[0].name}<br><b>${fmt.usd(r.c, 2)}</b> · ${fmt.usd2(r.c / r.n)}/trip`; } },
      series: [{ type: 'bar', data: rows.map(r => ({ value: r.c, itemStyle: { color: css('--s8'), ...barStyle() } })) }],
    });
    setIgnored('mCong', w.ign);
  },

  async rate(alive) {
    const w = where('mix');
    const rows = await q(`SELECT rate, sum(n)::DOUBLE n FROM cube_mix ${w.sql} GROUP BY 1 ORDER BY 2 DESC`);
    if (!alive()) return;
    const el = $('#mRateEl');
    if (!rows.length) return empty(el);
    const tot = rows.reduce((s, r) => s + r.n, 0);
    chart(el, {
      legend: false, grid: { left: 8, right: 50, top: 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => RATE_NAME[r.rate]), axisLabel: { width: 100, overflow: 'truncate' } }),
      xAxis: axis({ type: 'log', axisLabel: { show: false }, splitLine: { show: false } }),
      tooltip: { formatter: p => `${p.name}<br><b>${fmt.int(p.value)}</b> trips · ${fmt.pct(p.value / tot, 2)}` },
      series: [{ type: 'bar', barWidth: '60%', label: { show: true, position: 'right', formatter: p => fmt.pct(p.value / tot, p.value / tot < 0.01 ? 2 : 0), color: css('--text-2') }, data: rows.map(r => ({ value: r.n, itemStyle: { color: css('--s3'), ...barStyle(true) } })) }],
    });
    setIgnored('mRate', [...w.ign]);
  },

  async pax(alive) {
    const w = where('mix');
    const rows = await q(`SELECT pc, sum(n)::DOUBLE n FROM cube_mix ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#mPaxEl');
    if (!rows.length) return empty(el);
    const tot = rows.reduce((s, r) => s + r.n, 0);
    const lab = pc => pc < 0 ? 'n/a' : pc === 0 ? '0' : pc >= 6 ? '6' : String(pc);
    chart(el, {
      legend: false, grid: { left: 8, right: 8, top: 16, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => lab(r.pc)) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${p[0].name} passenger(s)<br><b>${fmt.pct(p[0].value)}</b>` },
      series: [{ type: 'bar', data: rows.map(r => ({ value: r.n / tot, itemStyle: { color: css('--s7'), ...barStyle() } })) }],
    });
    setIgnored('mPax', w.ign);
  },
};
