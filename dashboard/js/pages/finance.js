// Page 4 — Finance & Revenue
import { q } from '../db.js';
import { state, setState, where, fmt, esc, ZONE, BOROS, HB_LABEL, ymLabel, PAY_NAME } from '../state.js';
import { card, setIgnored, $, table, downloadCSV } from '../ui.js';
import { chart, axis, css, series, empty, barStyle } from '../charts.js';
import { compareStrip, cmpOpts, sideNames } from './common.js';

export default {
  id: 'finance', title: 'Finance & Revenue', tables: ['cube_fin', 'cube_main', 'cube_dist'],
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Finance & Revenue</h1><p>How each fare is built, how riders pay, when trips earn the most, and how card riders tip. Cash tips are not recorded, so tip rates use card trips only.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'fWater', title: 'What riders paid: fare components → total', sub: 'Sum over the filtered trips. Each bar adds to the one before it.', cls: 'c7', lens: 'exec:2,ops:5,fin:1,policy:3', body: '<div class="stat-row" id="fStats"></div><div class="chart" id="fWaterEl"></div>' })}
        ${card({ id: 'fPay', title: 'Payment mix over time', sub: 'Share of trips by payment type. Click a series to filter to it.', cls: 'c5', lens: 'exec:1,ops:6,fin:2,policy:2', body: '<div class="chart" id="fPayEl" style="height:360px"></div>' })}
        ${card({ id: 'fRpm', title: 'Revenue per mile by time of day', sub: 'Total charged ÷ miles driven, for weekdays and weekends.', cls: 'c6', lens: 'exec:4,ops:2,fin:3,policy:5', body: '<div class="chart" id="fRpmEl"></div>' })}
        ${card({ id: 'fTipH', title: 'Tip rate by time of day', sub: 'Card tips ÷ card fares.', cls: 'c6', lens: 'exec:5,ops:4,fin:4,policy:6', body: '<div class="chart" id="fTipHEl"></div>' })}
        ${card({ id: 'fTipD', title: 'How much card riders tip', sub: 'Distribution of tip as a % of fare (2.5-point bins). The spike at 0% is riders who tipped nothing.', cls: 'c6', lens: 'exec:6,ops:7,fin:5,policy:7', body: '<div class="chart" id="fTipDEl"></div>' })}
        ${card({ id: 'fBoro', title: 'Revenue by pickup borough and year', sub: 'Click a bar to drill into that borough.', cls: 'c6', lens: 'exec:3,ops:3,fin:6,policy:4', body: '<div class="chart" id="fBoroEl"></div>' })}
        ${card({ id: 'fZones', title: 'Zone economics', sub: 'Zones with at least 1,000 trips under the current filters. Click a row to select the zone.', cls: 'c12', lens: 'exec:7,ops:8,fin:7,policy:8',
          tools: '<button class="ghost sm" id="fZonesCsv">⇩ CSV</button>', body: '<div id="fZonesEl"></div>' })}
      </div>`;
  },

  async update(root, { alive }) {
    compareStrip($('#cmp'), alive);
    this.waterfall(alive); this.pay(alive); this.byHour(alive); this.tipDist(alive); this.boro(alive); this.zones(alive);
  },

  async waterfall(alive) {
    const w = where('fin');
    const [r] = await q(`SELECT sum(n)::DOUBLE n, sum(fare)/100.0 fare, sum(extra)/100.0 extra, sum(mta)/100.0 mta, sum(imp)/100.0 imp, sum(tolls)/100.0 tolls, sum(cong)/100.0 cong, sum(tip)/100.0 tip, sum(rev)/100.0 rev FROM cube_fin ${w.sql}`);
    if (!alive()) return;
    const el = $('#fWaterEl');
    if (!r.n) { $('#fStats').innerHTML = ''; return empty(el); }
    const parts = [['Metered fare', r.fare], ['Extras (rush / overnight)', r.extra], ['MTA tax', r.mta], ['Improvement surcharge', r.imp], ['Tolls', r.tolls], ['Congestion surcharge', r.cong], ['Tips (card)', r.tip]];
    const other = r.rev - parts.reduce((s, p) => s + p[1], 0);
    if (Math.abs(other) > r.rev * 0.0005) parts.push(['Other / rounding', other]);
    let acc = 0;
    const base = [], vals = [];
    parts.forEach(([, v]) => { base.push(v >= 0 ? acc : acc + v); vals.push(Math.abs(v)); acc += v; });
    $('#fStats').innerHTML = `<div><b>${fmt.usd(r.rev, 2)}</b><span>total charged</span></div><div><b>${fmt.usd2(r.rev / r.n)}</b><span>per trip</span></div><div><b>${fmt.pct(r.fare / r.rev)}</b><span>is metered fare</span></div><div><b>${fmt.usd2(r.tip / r.n)}</b><span>recorded tip per trip</span></div>`;
    const labels = [...parts.map(p => p[0]), 'Total'];
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 22, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: labels, axisLabel: { interval: 0, rotate: 28, fontSize: 10 } }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.usd(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const i = p[0].dataIndex; const v = i < parts.length ? parts[i][1] : r.rev; return `${labels[i]}<br><b>${fmt.usd(v, 2)}</b> · ${fmt.pct(v / r.rev)} of total · ${fmt.usd2(v / r.n)}/trip`; } },
      series: [
        { name: '_base', type: 'bar', stack: 'w', silent: true, itemStyle: { color: 'transparent' }, data: [...base, 0] },
        { name: 'Amount', type: 'bar', stack: 'w', barWidth: '55%', label: { show: true, position: 'top', color: css('--text-2'), fontSize: 10, formatter: p => fmt.usd(p.dataIndex < parts.length ? parts[p.dataIndex][1] : r.rev, 1) },
          data: [...vals.map((v, i) => ({ value: v, itemStyle: { color: parts[i][1] < 0 ? css('--s8') : css('--s1'), borderRadius: 3 } })), { value: r.rev, itemStyle: { color: css('--accent'), borderRadius: 3 } }] },
      ],
    });
    setIgnored('fWater', w.ign);
  },

  async pay(alive) {
    const w = where('fin', { noPay: true });
    const rows = await q(`SELECT ym, pay, sum(n)::DOUBLE n FROM cube_fin ${w.sql} GROUP BY 1,2 ORDER BY 1,2`);
    if (!alive()) return;
    const el = $('#fPayEl');
    if (!rows.length) return empty(el);
    const yms = [...new Set(rows.map(r => r.ym))];
    const tot = {}; rows.forEach(r => { tot[r.ym] = (tot[r.ym] || 0) + r.n; });
    const order = [1, 2, 3, 0];
    const cols = series();
    const filterKey = { 1: '1', 2: '2', 3: '3', 0: '3' };
    chart(el, {
      legend: { data: order.map(p => PAY_NAME[p]), type: 'scroll' }, grid: { left: 8, right: 16, top: 34, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: yms.map(ymLabel), boundaryGap: false }),
      yAxis: axis({ type: 'value', max: 1, axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => fmt.pct(v) },
      series: order.map((p, i) => ({
        name: PAY_NAME[p], type: 'line', stack: 'p', showSymbol: false, pay: p,
        lineStyle: { width: 0 }, areaStyle: { color: cols[i], opacity: state.pay === 'all' || filterKey[p] === state.pay ? 0.9 : 0.25 }, itemStyle: { color: cols[i] },
        data: yms.map(ym => (rows.find(r => r.ym === ym && r.pay === p)?.n || 0) / tot[ym]),
      })),
    }, { click: p => { const k = filterKey[order[p.seriesIndex]]; setState({ pay: state.pay === k ? 'all' : k }); } });
    setIgnored('fPay', [...w.ign, ...(state.pay !== 'all' ? ['payment (all types shown, selection highlighted)'] : [])]);
  },

  async byHour(alive) {
    const o = cmpOpts();
    // Normally weekdays vs weekends; when comparing, side A vs side B (all day types each).
    const w = where('main', o ? {} : { noWk: true });
    const sel = `SELECT hb, ${o ? '0' : 'wk'} AS wk, sum(rev)/100.0 rev, sum(dist)/100.0 dist, sum(card_tip)::DOUBLE ct, sum(card_fare)::DOUBLE cf FROM cube_main`;
    const [ra, rb] = await Promise.all([
      q(`${sel} ${w.sql} GROUP BY 1,2 ORDER BY 1`),
      o ? q(`${sel} ${where('main', o).sql} GROUP BY 1,2 ORDER BY 1`) : null,
    ]);
    if (!alive()) return;
    const rows = rb ? [...ra, ...rb.map(r => ({ ...r, wk: 1 }))] : ra;
    const names = o ? sideNames() : ['Weekdays', 'Weekends'];
    const [c1, c2] = series();
    const mk = (fn, el, fmtv, id) => {
      if (!rows.length) return empty(el);
      chart(el, {
        legend: { data: names }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
        xAxis: axis({ type: 'category', data: HB_LABEL }),
        yAxis: axis({ type: 'value', axisLabel: { formatter: fmtv } }),
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: fmtv },
        series: [0, 1].map((wk, i) => ({
          name: names[wk], type: 'bar', barGap: '10%', itemStyle: { color: i ? c2 : c1, ...barStyle() },
          data: HB_LABEL.map((_, hb) => { const r = rows.find(x => x.hb === hb && x.wk === wk); return r ? fn(r) : null; }),
        })),
      }, { click: p => setState(o ? { hb0: p.dataIndex, hb1: p.dataIndex } : { hb0: p.dataIndex, hb1: p.dataIndex, wk: p.seriesIndex ? 'we' : 'wd' }) });
      setIgnored(id, w.ign);
    };
    mk(r => r.dist ? r.rev / r.dist : null, $('#fRpmEl'), v => fmt.usd2(v), 'fRpm');
    mk(r => r.cf ? r.ct / r.cf : null, $('#fTipHEl'), v => fmt.pct(v, 1), 'fTipH');
  },

  async tipDist(alive) {
    const w = where('dist', { noPay: true, extra: "k = 'tip'" });
    const rows = await q(`SELECT v, sum(n)::DOUBLE n FROM cube_dist ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#fTipDEl');
    if (!rows.length) return empty(el);
    const tot = rows.reduce((s, r) => s + r.n, 0);
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => r.v >= 50 ? '50%+' : r.v + '%'), name: 'Tip as % of fare', nameLocation: 'middle', nameGap: 24 }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `Tip ${p[0].name}${p[0].name.endsWith('+') ? '' : '–' + (rows[p[0].dataIndex].v + 2.5) + '%'}<br><b>${fmt.pct(p[0].value)}</b> of card trips` },
      series: [{ type: 'bar', barCategoryGap: '8%', data: rows.map(r => ({ value: r.n / tot, itemStyle: { color: r.v === 0 ? css('--s2') : css('--s1'), ...barStyle() } })) }],
    });
    setIgnored('fTipD', [...w.ign, ...(state.pay !== 'all' ? ['payment (card trips only)'] : [])]);
  },

  async boro(alive) {
    const w = where('fin', { geo: false });
    const rows = await q(`SELECT ym//100 y, z.boro, sum(rev)/100.0 rev FROM cube_fin c JOIN zones z ON z.id = c.pu ${w.sql} GROUP BY 1,2 ORDER BY 1,2`);
    if (!alive()) return;
    const el = $('#fBoroEl');
    if (!rows.length) return empty(el);
    const years = [...new Set(rows.map(r => r.y))];
    const B = [1, 2, 3, 4, 5].filter(b => rows.some(r => r.boro === b));
    const cols = series();
    const selB = state.zone ? ZONE[state.zone]?.boro : state.boro;
    chart(el, {
      legend: { data: years.map(String) }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: B.map(b => BOROS[b]) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.usd(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmt.usd(v, 2) },
      series: years.map((y, i) => ({ name: String(y), type: 'bar', barGap: '8%', itemStyle: { color: cols[i], ...barStyle() },
        data: B.map(b => ({ value: rows.find(r => r.y === y && r.boro === b)?.rev || 0, itemStyle: { opacity: selB == null || selB === b ? 1 : 0.3 } })) })),
    }, { click: p => setState({ boro: B[p.dataIndex], zone: null }) });
    setIgnored('fBoro', w.ign);
  },

  async zones(alive) {
    const w = where('fin', { geo: false });
    const rows = await q(`SELECT pu, sum(n)::DOUBLE n, sum(rev)/100.0 rev, sum(rev)/100.0/sum(n) per, sum(fare)/100.0/sum(n) fare,
        sum(tolls)/100.0/sum(n) tolls, sum(cong)/100.0/sum(n) cong, sum(card_n)::DOUBLE/sum(n) card,
        CASE WHEN sum(card_fare) > 0 THEN sum(card_tip)::DOUBLE/sum(card_fare) END tip, sum(dist)/100.0/sum(n) dist
      FROM cube_fin ${w.sql} GROUP BY 1 HAVING sum(n) >= 1000 ORDER BY rev DESC`);
    if (!alive()) return;
    const data = rows.map(r => ({ ...r, zone: ZONE[r.pu]?.zone, borough: ZONE[r.pu]?.borough, rpm: r.dist ? r.per / r.dist : null }));
    const cols = [
      { key: 'zone', label: 'Zone' }, { key: 'borough', label: 'Borough' },
      { key: 'n', label: 'Trips', num: true, fmt: v => fmt.int(v) }, { key: 'rev', label: 'Revenue', num: true, fmt: v => fmt.usd(v) },
      { key: 'per', label: 'Avg total', num: true, fmt: v => fmt.usd2(v) }, { key: 'fare', label: 'Avg fare', num: true, fmt: v => fmt.usd2(v) },
      { key: 'rpm', label: '$/mile', num: true, fmt: v => fmt.usd2(v) }, { key: 'tolls', label: 'Tolls/trip', num: true, fmt: v => fmt.usd2(v) },
      { key: 'cong', label: 'Congestion/trip', num: true, fmt: v => fmt.usd2(v) }, { key: 'card', label: 'Card share', num: true, fmt: v => fmt.pct(v) },
      { key: 'tip', label: 'Tip % (card)', num: true, fmt: v => fmt.pct(v) },
    ];
    table($('#fZonesEl'), cols, data, { sort: 'rev', search: true, limit: 300, onRow: r => setState({ zone: r.pu, boro: ZONE[r.pu].boro }), rowAttr: r => `class="${r.pu === state.zone ? 'sel' : ''}"` });
    $('#fZonesCsv').onclick = () => downloadCSV('green_taxi_zone_economics.csv', cols, data);
    setIgnored('fZones', [...w.ign, ...(state.zone || state.boro != null ? ['geography (all zones listed, selection highlighted)'] : [])]);
  },
};
