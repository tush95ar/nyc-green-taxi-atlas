// Page 5 — Operations & Efficiency
import { q } from '../db.js';
import { state, setState, where, fmt, esc, ZONE, BOROS, VENDOR_NAME } from '../state.js';
import { card, setIgnored, $ } from '../ui.js';
import { chart, axis, css, series, empty, barStyle, seqRamp } from '../charts.js';
import { zoneMap } from '../map.js';
import { zoneValues, METRICS } from '../metrics.js';
import { onZoneClick, compareStrip, cmpZone, cmpOpts, sideNames } from './common.js';

let mapApi = null;

export default {
  id: 'ops', title: 'Operations & Efficiency', tables: ['cube_dow', 'cube_od', 'cube_dist', 'cube_mix'],
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Operations & Efficiency</h1><p>Traffic speed, trip length, where cars pile up or run short, airport work and how reliably meters report.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'oSpeed', title: 'Average speed by hour', sub: 'Miles ÷ hours on the meter, by pickup borough. Click a point to filter to that 3-hour band.', cls: 'c7', lens: 'exec:2,ops:1,fin:3,policy:2', body: '<div class="chart" id="oSpeedEl" style="height:340px"></div>' })}
        ${card({ id: 'oSpeedZ', title: 'Speed by zone × hour', sub: 'Top 25 pickup zones by volume. Darker means faster.', cls: 'c5', lens: 'exec:5,ops:2,fin:6,policy:5', body: '<div class="chart" id="oSpeedZEl" style="height:340px"></div>' })}
        ${card({ id: 'oNet', title: 'Where cars pile up or run short', sub: 'Drop-offs minus pickups. Blue zones receive more trips than they send (cars pile up); red zones send more than they receive (riders outnumber cars).', cls: 'c7', lens: 'exec:1,ops:3,fin:4,policy:1', body: '<div class="map" id="oNetMap"></div>' })}
        ${card({ id: 'oNetBar', title: 'Largest imbalances', sub: 'Top 8 net-inflow and net-outflow zones. Click to select.', cls: 'c5', lens: 'exec:3,ops:4,fin:5,policy:3', body: '<div class="chart" id="oNetBarEl" style="height:460px"></div>' })}
        ${card({ id: 'oDur', title: 'Trip duration', sub: 'Share of trips per 2-minute bin (90+ min capped).', cls: 'c4', lens: 'exec:6,ops:5,fin:7,policy:6', body: '<div class="chart" id="oDurEl"></div>' })}
        ${card({ id: 'oDist', title: 'Trip distance', sub: 'Share of trips per 0.5-mile bin (30+ mi capped).', cls: 'c4', lens: 'exec:7,ops:6,fin:8,policy:7', body: '<div class="chart" id="oDistEl"></div>' })}
        ${card({ id: 'oSpd', title: 'Speed distribution', sub: 'Share of trips per 1-mph bin.', cls: 'c4', lens: 'exec:8,ops:7,fin:9,policy:8', body: '<div class="chart" id="oSpdEl"></div>' })}
        ${card({ id: 'oAir', title: 'Airport work', sub: 'Trips that start or end in an airport zone (JFK, LaGuardia, Newark), by year.', cls: 'c6', lens: 'exec:4,ops:8,fin:2,policy:4', body: '<div class="chart" id="oAirEl"></div>' })}
        ${card({ id: 'oSaf', title: 'Store-and-forward rate by vendor', sub: 'Trips held in the meter\'s memory and sent later because the vehicle had no connection. This is a data-latency signal.', cls: 'c6', lens: 'exec:9,ops:9,fin:10,policy:9', body: '<div class="chart" id="oSafEl"></div>' })}
      </div>`;
    mapApi = zoneMap($('#oNetMap'), { onZone: onZoneClick, layers: { airports: false } });
  },

  async update(root, { alive }) {
    compareStrip($('#cmp'), alive);
    this.speed(alive); this.speedZone(alive); this.net(alive); this.hist(alive); this.air(alive); this.saf(alive);
  },

  async speed(alive) {
    const w = where('dow', { geo: false, noHour: true });
    const rows = await q(`SELECT z.boro, hr, sum(dist)/100.0 d, sum(dur)/60.0 h, sum(n)::DOUBLE n FROM cube_dow c JOIN zones z ON z.id = c.pu ${w.sql} GROUP BY 1,2 ORDER BY 2`);
    if (!alive()) return;
    const el = $('#oSpeedEl');
    if (!rows.length) return empty(el);
    const B = [1, 2, 3, 4, 5].filter(b => rows.filter(r => r.boro === b).reduce((s, r) => s + r.n, 0) > 2000);
    const cols = series();
    const selB = state.zone ? ZONE[state.zone]?.boro : state.boro;
    chart(el, {
      legend: { data: B.map(b => BOROS[b]) }, grid: { left: 8, right: 90, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), boundaryGap: false }),
      yAxis: axis({ type: 'value', scale: true, axisLabel: { formatter: v => v + ' mph' } }),
      tooltip: { trigger: 'axis', valueFormatter: v => fmt.mph(v) },
      series: B.map((b, i) => ({
        name: BOROS[b], type: 'line', showSymbol: false, symbolSize: 8,
        lineStyle: { width: selB == null || selB === b ? 2.5 : 1.2, color: cols[i], opacity: selB == null || selB === b ? 1 : 0.45 }, itemStyle: { color: cols[i] },
        endLabel: { show: true, formatter: BOROS[b], color: css('--text-2'), distance: 6 },
        labelLayout: { moveOverlap: 'shiftY' },
        markArea: i === 0 && (state.hb0 !== 0 || state.hb1 !== 7) ? { silent: true, itemStyle: { color: css('--accent-soft'), opacity: 0.6 }, data: [[{ xAxis: String(state.hb0 * 3).padStart(2, '0') }, { xAxis: String(Math.min(23, state.hb1 * 3 + 2)).padStart(2, '0') }]] } : undefined,
        data: [...Array(24).keys()].map(h => { const r = rows.find(x => x.boro === b && x.hr === h); return r && r.h ? r.d / r.h : null; }),
      })),
    }, { click: p => { const hb = Math.floor(p.dataIndex / 3); setState({ hb0: hb, hb1: hb }); } });
    setIgnored('oSpeed', [...w.ign, ...(selB != null ? ['geography (all boroughs shown, selection emphasised)'] : [])]);
  },

  async speedZone(alive) {
    const w = where('dow', { noHour: true });
    const top = await q(`SELECT pu FROM cube_dow ${w.sql} GROUP BY 1 ORDER BY sum(n) DESC LIMIT 25`);
    if (!alive()) return;
    const el = $('#oSpeedZEl');
    if (!top.length) return empty(el);
    const ids = top.map(r => r.pu);
    const rows = await q(`SELECT pu, hr, sum(dist)/100.0/(sum(dur)/60.0) s, sum(n)::DOUBLE n FROM cube_dow ${w.sql ? w.sql + ' AND' : 'WHERE'} pu IN (${ids.join(',')}) GROUP BY 1,2 HAVING sum(n) >= 30`);
    if (!alive()) return;
    const vals = rows.map(r => r.s);
    chart(el, {
      legend: false, grid: { left: 8, right: 8, top: 8, bottom: 24, containLabel: true },
      xAxis: axis({ type: 'category', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), axisLabel: { interval: 2 } }),
      yAxis: axis({ type: 'category', data: ids.map(id => ZONE[id]?.zone), inverse: true, axisLabel: { width: 130, overflow: 'truncate', fontSize: 10 } }),
      visualMap: { min: Math.min(...vals), max: Math.max(...vals), show: false, inRange: { color: seqRamp() } },
      tooltip: { formatter: p => `${esc(ZONE[ids[p.data[1]]]?.zone)} · ${p.data[0]}:00<br><b>${fmt.mph(p.data[2])}</b>` },
      series: [{ type: 'heatmap', data: rows.map(r => [String(r.hr).padStart(2, '0'), ids.indexOf(r.pu), r.s]), itemStyle: { borderColor: css('--surface'), borderWidth: 1 } }],
    }, { click: p => { const id = ids[p.data[1]]; setState({ zone: id, boro: ZONE[id].boro }); } });
    setIgnored('oSpeedZ', w.ign);
  },

  async net(alive) {
    const { values, ign } = await zoneValues('net');
    if (!alive()) return;
    mapApi.setValues(values, { label: METRICS.net.label, format: METRICS.net.fmt, diverging: true });
    mapApi.setSelected(state.zone, cmpZone());
    setIgnored('oNet', ign);
    const arr = Object.entries(values).map(([id, v]) => ({ id: +id, v })).filter(r => ZONE[r.id]);
    arr.sort((a, b) => b.v - a.v);
    const pick = [...arr.slice(0, 8), ...arr.slice(-8)].filter((r, i, a) => a.findIndex(x => x.id === r.id) === i);
    const el = $('#oNetBarEl');
    if (!pick.length) return empty(el);
    chart(el, {
      legend: false, grid: { left: 8, right: 40, top: 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: pick.map(r => ZONE[r.id].zone), axisLabel: { width: 150, overflow: 'truncate' } }),
      xAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { formatter: p => `${esc(p.name)} (${esc(ZONE[pick[p.dataIndex].id].borough)})<br>Net: <b>${METRICS.net.fmt(p.value)}</b>` },
      series: [{ type: 'bar', barWidth: '60%', data: pick.map(r => ({ value: r.v, id: r.id, itemStyle: { color: r.v >= 0 ? css('--s1') : css('--s8'), borderRadius: r.v >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4], opacity: !state.zone || state.zone === r.id ? 1 : 0.4 } })) }],
    }, { click: p => setState({ zone: p.data.id, boro: ZONE[p.data.id].boro }) });
    setIgnored('oNetBar', ign);
  },

  async hist(alive) {
    const w = where('dist');
    const o = cmpOpts();
    const wb = o ? where('dist', o) : null;
    const [rows, rowsB] = await Promise.all([
      q(`SELECT k, v, sum(n)::DOUBLE n FROM cube_dist ${w.sql ? w.sql + ' AND' : 'WHERE'} k IN ('dur','dist','speed') GROUP BY 1,2 ORDER BY 1,2`),
      wb ? q(`SELECT k, v, sum(n)::DOUBLE n FROM cube_dist ${wb.sql ? wb.sql + ' AND' : 'WHERE'} k IN ('dur','dist','speed') GROUP BY 1,2 ORDER BY 1,2`) : null,
    ]);
    if (!alive()) return;
    const [nA, nB] = sideNames();
    const conf = [['dur', '#oDurEl', 'oDur', v => v >= 90 ? '90+' : String(v), 'min', 0], ['dist', '#oDistEl', 'oDist', v => v >= 30 ? '30+' : String(v), 'mi', 2], ['speed', '#oSpdEl', 'oSpd', v => v >= 60 ? '60+' : String(v), 'mph', 3]];
    const cols = series();
    for (const [k, sel, id, lab, unit, ci] of conf) {
      const r = rows.filter(x => x.k === k);
      const el = $(sel);
      if (!r.length) { empty(el); continue; }
      const tot = r.reduce((s, x) => s + x.n, 0);
      let cum = 0; const med = r.find(x => (cum += x.n) >= tot / 2)?.v;
      const rb = rowsB ? rowsB.filter(x => x.k === k) : null;
      const totB = rb ? rb.reduce((s, x) => s + x.n, 0) : 0;
      const ser = [{ name: rb ? nA : 'Share of trips', type: 'bar', barCategoryGap: '6%', data: r.map(x => ({ value: x.n / tot, itemStyle: { color: rb ? css('--s1') : cols[ci], borderRadius: [2, 2, 0, 0] } })) }];
      if (rb) ser.push({ name: nB, type: 'line', step: 'middle', showSymbol: false, lineStyle: { width: 2, color: css('--s2') }, itemStyle: { color: css('--s2') }, data: r.map(x => { const y = rb.find(z => z.v === x.v); return totB && y ? y.n / totB : 0; }) });
      chart(el, {
        legend: rb ? { data: [nA, nB], top: 0 } : false, grid: { left: 8, right: 12, top: rb ? 44 : 22, bottom: 8, containLabel: true },
        xAxis: axis({ type: 'category', data: r.map(x => lab(x.v)), name: unit, nameLocation: 'end' }),
        yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${p[0].name} ${unit}` + p.map(s => `<br>${rb ? esc(s.seriesName) + ': ' : ''}<b>${fmt.pct(s.value)}</b> of trips`).join('') },
        title: { text: `median ≈ ${med} ${unit}`, right: 0, top: rb ? 22 : 0, textStyle: { fontSize: 11, color: css('--text-2'), fontWeight: 500 } },
        series: ser,
      });
      setIgnored(id, w.ign);
    }
  },

  async air(alive) {
    const w = where('od', { geo: false });
    const g = where('od');
    const geoSql = g.sql.match(/pu IN \([^)]*\)|FALSE/)?.[0];
    const rows = await q(`SELECT yr, sum(n) FILTER (WHERE a.sz IN ('Airports','EWR'))::DOUBLE pk, sum(n) FILTER (WHERE b.sz IN ('Airports','EWR'))::DOUBLE dr
      FROM cube_od c JOIN zones a ON a.id = c.pu JOIN zones b ON b.id = c.dz ${w.sql} ${geoSql ? (w.sql ? 'AND ' : 'WHERE ') + `(${geoSql.replace('pu IN', 'c.pu IN')} OR ${geoSql.replace('pu IN', 'c.dz IN')})` : ''} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#oAirEl');
    if (!rows.length || !rows.some(r => r.pk || r.dr)) return empty(el, 'No airport trips for these filters.');
    const [c1, c2] = series();
    chart(el, {
      legend: { data: ['Drop-offs at airports', 'Pickups at airports'] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => String(r.yr)) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmt.int(v) },
      series: [
        { name: 'Drop-offs at airports', type: 'bar', itemStyle: { color: c1, ...barStyle() }, data: rows.map(r => r.dr || 0) },
        { name: 'Pickups at airports', type: 'bar', itemStyle: { color: c2, ...barStyle() }, data: rows.map(r => r.pk || 0) },
      ],
    });
    setIgnored('oAir', w.ign);
  },

  async saf(alive) {
    const w = where('mix');
    const rows = await q(`SELECT vendor, sum(n) FILTER (WHERE saf = 1)::DOUBLE / sum(n) r, sum(n)::DOUBLE n FROM cube_mix ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#oSafEl');
    if (!rows.length) return empty(el);
    chart(el, {
      legend: false, grid: { left: 8, right: 60, top: 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', data: rows.map(r => VENDOR_NAME[r.vendor]), inverse: true }),
      xAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 2) } }),
      tooltip: { formatter: p => `${p.name}<br>Store-and-forward: <b>${fmt.pct(p.value, 2)}</b><br>${fmt.int(rows[p.dataIndex].n)} trips` },
      series: [{ type: 'bar', barWidth: '50%', label: { show: true, position: 'right', formatter: p => fmt.pct(p.value, 2), color: css('--text-2') }, data: rows.map(r => ({ value: r.r || 0, itemStyle: { color: css('--s7'), ...barStyle(true) } })) }],
    });
    setIgnored('oSaf', w.ign);
  },
};
