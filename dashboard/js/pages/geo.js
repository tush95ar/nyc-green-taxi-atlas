// Page 2 — Geography & Mobility
import { q } from '../db.js';
import { state, setState, where, fmt, esc, ZONE, ZONES, BOROS } from '../state.js';
import { card, setIgnored, table, $, downloadCSV } from '../ui.js';
import { chart, axis, css, barStyle, empty, seqRamp, isDark } from '../charts.js';
import { zoneMap } from '../map.js';
import { METRICS, zoneValues, metricFor, MIN_N } from '../metrics.js';
import { onZoneClick, compareStrip, metricPicker, wireMetricPicker, cmpZone } from './common.js';

let mapApi = null, hourData = null, hourKey = '', playing = null, hour = -1, flowN = 40, flowDir = 'out', zoneRows = [];

export default {
  id: 'geo', title: 'Geography & Mobility', tables: ['cube_main', 'cube_dow', 'cube_od'],
  async render(root) {
    hour = -1; if (playing) { clearInterval(playing); playing = null; }
    root.innerHTML = `
      <div class="page-head"><div><h1>Geography & Mobility</h1><p>Pickup and drop-off patterns across the 263 TLC taxi zones, origin→destination corridors, and flows between boroughs.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'gMap', title: 'Zone map', cls: 'c12', lens: 'exec:1,ops:1,fin:1,policy:1',
          sub: 'Choose a metric, animate by hour, and switch on flow lines. Click a zone to filter everything · Shift-click to compare · More overlays under the layers icon (top right).',
          body: `<div class="map-tools">
              ${metricPicker('gMetric', metricFor())}
              <div class="hour-ctl"><button class="ghost sm" id="gPlay" aria-label="Play hourly animation">▶ Play</button>
                <input type="range" id="gHour" min="-1" max="23" value="-1" aria-label="Hour of day"><output id="gHourOut">All hrs</output></div>
              <button class="ghost sm" id="gFlows" aria-pressed="false">⇢ Flow lines</button>
              <select id="gFlowN" aria-label="Number of flows">${[20, 40, 80, 150].map(n => `<option value="${n}" ${n === flowN ? 'selected' : ''}>Top ${n} flows</option>`).join('')}</select>
              <select id="gFlowDir" aria-label="Flow direction" title="Only applies when a zone is selected"><option value="out">From selected zone</option><option value="in">Into selected zone</option></select>
              <input type="search" id="gSearch" list="gZones" placeholder="Find a zone…" aria-label="Find a zone" style="width:190px">
              <datalist id="gZones">${ZONES.filter(z => z.id < 264).map(z => `<option value="${esc(z.zone)} — ${esc(z.borough)}"></option>`).join('')}</datalist>
            </div><div class="map big" id="gMapEl"></div>` })}
        ${card({ id: 'gMatrix', title: 'Borough origin → destination matrix', sub: 'Share of each pickup borough\'s trips ending in each borough. Click a row to filter by pickup borough.', cls: 'c6', lens: 'exec:3,ops:2,fin:4,policy:2', body: '<div class="chart" id="gMatrixEl"></div>' })}
        ${card({ id: 'gIntra', title: 'Trips that stay in their borough', sub: 'Share of trips whose drop-off is in the pickup borough.', cls: 'c6', lens: 'exec:4,ops:4,fin:5,policy:3', body: '<div class="chart" id="gIntraEl"></div>' })}
        ${card({ id: 'gCorr', title: 'Top corridors', sub: 'Zone-to-zone pairs ranked by trips. Click a row to select its pickup zone.', cls: 'c6', lens: 'exec:5,ops:3,fin:3,policy:5',
          tools: '<button class="ghost sm" id="gCorrCsv">⇩ CSV</button>', body: '<div id="gCorrEl"></div>' })}
        ${card({ id: 'gDest', title: 'Top destinations', sub: 'Where trips from the selected geography end up.', cls: 'c6', lens: 'exec:6,ops:5,fin:6,policy:4', body: '<div class="chart tall" id="gDestEl"></div>' })}
        ${card({ id: 'gZoneT', title: 'All zones (detail)', sub: 'Every pickup zone under the current filters. Click a row to select it, or export the table.', cls: 'c12', lens: 'exec:7,ops:6,fin:2,policy:6',
          tools: '<button class="ghost sm" id="gZoneCsv">⇩ CSV</button>', body: '<div id="gZoneEl"></div>' })}
      </div>`;
    mapApi = zoneMap($('#gMapEl'), { onZone: onZoneClick, layers: { congestion: false } });
    wireMetricPicker('gMetric');
    $('#gHour').addEventListener('input', e => { hour = +e.target.value; this.paintHour(); });
    $('#gPlay').addEventListener('click', () => {
      if (playing) { clearInterval(playing); playing = null; $('#gPlay').textContent = '▶ Play'; return; }
      $('#gPlay').textContent = '❚❚ Pause';
      playing = setInterval(() => { hour = hour >= 23 ? 0 : hour + 1; $('#gHour').value = hour; this.paintHour(); }, 700);
    });
    $('#gFlows').addEventListener('click', () => { const on = !mapApi.flowsVisible(); mapApi.showFlows(on); $('#gFlows').setAttribute('aria-pressed', on); });
    mapApi.map.on('overlayadd overlayremove', () => $('#gFlows').setAttribute('aria-pressed', mapApi.flowsVisible()));
    $('#gFlowN').addEventListener('change', e => { flowN = +e.target.value; this.flows(() => true); });
    $('#gFlowDir').addEventListener('change', e => { flowDir = e.target.value; this.flows(() => true); });
    $('#gSearch').addEventListener('change', e => {
      const name = e.target.value.split(' — ')[0].trim().toLowerCase();
      const z = ZONES.find(x => x.zone.toLowerCase() === name) || ZONES.find(x => x.zone.toLowerCase().includes(name));
      if (z) { mapApi.flyTo(z.id); setState({ zone: z.id, boro: z.boro }); e.target.value = ''; }
    });
    $('#gZoneCsv').addEventListener('click', () => downloadCSV('green_taxi_zones.csv', ZCOLS, zoneRows));
  },

  async update(root, { alive }) {
    $('#gMetric').value = metricFor();
    $('#gFlowDir').disabled = !state.zone;
    compareStrip($('#cmp'), alive);
    await this.map(alive);
    this.flows(alive);
    this.matrix(alive);
    this.intra(alive);
    this.corridors(alive);
    this.dest(alive);
    this.zones(alive);
  },

  async map(alive) {
    const m = metricFor();
    const { values, ign } = await zoneValues(m);
    if (!alive()) return;
    this._vals = { values, m };
    // hourly pickups for the animation (pickup counts only)
    const wd = where('dow', { geo: false });
    if (wd.sql !== hourKey) {
      hourKey = wd.sql;
      hourData = await q(`SELECT pu, hr, sum(n)::DOUBLE n FROM cube_dow ${wd.sql} GROUP BY 1, 2`);
      if (!alive()) return;
    }
    setIgnored('gMap', [...ign, ...wd.ign]);
    this.paintHour();
    mapApi.setSelected(state.zone, cmpZone());
  },

  paintHour() {
    if (!this._vals) return;
    const out = $('#gHourOut');
    if (hour < 0) {
      out.textContent = 'All hrs';
      const { values, m } = this._vals;
      mapApi.setValues(values, { label: METRICS[m].label, format: METRICS[m].fmt, diverging: METRICS[m].diverging });
    } else {
      out.textContent = String(hour).padStart(2, '0') + ':00';
      const v = {};
      hourData.filter(r => r.hr === hour).forEach(r => { v[r.pu] = r.n; });
      mapApi.setValues(v, { label: `Pickups at ${out.textContent}`, format: x => fmt.n(x), domain: hourData.map(r => r.n) });
    }
    mapApi.setSelected(state.zone, cmpZone());
  },

  async flows(alive) {
    const w = where('od', { geo: false });
    let extra = 'pu <> dz';
    if (state.zone) extra += flowDir === 'out' ? ` AND pu = ${state.zone}` : ` AND dz = ${state.zone}`;
    else {
      const g = where('od'); // geo filter on pickup
      if (g.sql) extra += ' AND ' + g.sql.replace(/^WHERE /, '');
    }
    const rows = await q(`SELECT pu, dz, sum(n)::DOUBLE n, sum(rev)/100.0 rev FROM cube_od ${w.sql ? w.sql + ' AND ' : 'WHERE '} ${extra} GROUP BY 1,2 ORDER BY 3 DESC LIMIT ${flowN}`);
    if (!alive()) return;
    mapApi.setFlows(rows);
  },

  async matrix(alive) {
    const w = where('od', { geo: false });
    const rows = await q(`SELECT a.boro pb, b.boro db, sum(n)::DOUBLE n FROM cube_od c JOIN zones a ON a.id=c.pu JOIN zones b ON b.id=c.dz ${w.sql} GROUP BY 1,2`);
    if (!alive()) return;
    const el = $('#gMatrixEl');
    if (!rows.length) return empty(el);
    const B = [1, 2, 3, 4, 5, 6].filter(b => rows.some(r => r.pb === b || r.db === b));
    const tot = {}; rows.forEach(r => { tot[r.pb] = (tot[r.pb] || 0) + r.n; });
    const raw = rows.filter(r => B.includes(r.pb) && B.includes(r.db)).map(r => [B.indexOf(r.db), B.indexOf(r.pb), r.n / tot[r.pb], r.n]);
    const vmax = Math.max(...raw.map(d => d[2]));
    // Labels flip to a light ink on the darker half of the ramp (light mode) so they stay readable.
    const darkCell = v => (isDark() ? v / vmax < 0.45 : v / vmax > 0.5);
    const data = raw.map(d => ({ value: d, label: { color: darkCell(d[2]) ? '#ffffff' : '#0b0b0b', textBorderWidth: 0 } }));
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 30, bottom: 50, containLabel: true },
      xAxis: axis({ type: 'category', data: B.map(b => BOROS[b]), name: 'Drop-off borough →', nameLocation: 'middle', nameGap: 28, splitArea: { show: false }, axisLabel: { interval: 0, fontSize: 10 } }),
      yAxis: axis({ type: 'category', data: B.map(b => BOROS[b]), inverse: true, name: 'Pickup borough ↓', nameLocation: 'start', nameGap: 10, axisLabel: { interval: 0 } }),
      visualMap: { min: 0, max: vmax, dimension: 2, show: false, inRange: { color: seqRamp() } },
      tooltip: { formatter: p => `${B.map(b => BOROS[b])[p.value[1]]} → ${B.map(b => BOROS[b])[p.value[0]]}<br><b>${fmt.pct(p.value[2])}</b> of pickups (${fmt.int(p.value[3])} trips)` },
      series: [{ name: 'Share of pickup borough', type: 'heatmap', data, label: { show: true, formatter: p => p.value[2] >= 0.005 ? fmt.pct(p.value[2], 0) : '', fontSize: 11, fontWeight: 600 },
        itemStyle: { borderColor: css('--surface'), borderWidth: 2, borderRadius: 3 } }],
    }, { click: p => { const b = B[p.value[1]]; setState(state.boro === b ? { boro: null, zone: null } : { boro: b, zone: null }); } });
    setIgnored('gMatrix', [...w.ign, ...(state.boro != null || state.zone ? ['geography (shows all boroughs)'] : [])]);
  },

  async intra(alive) {
    const w = where('od', { geo: false });
    const rows = await q(`SELECT a.boro b, sum(n) FILTER (WHERE a.boro = z.boro)::DOUBLE / sum(n) s, sum(n)::DOUBLE n FROM cube_od c JOIN zones a ON a.id=c.pu JOIN zones z ON z.id=c.dz ${w.sql} GROUP BY 1 HAVING sum(n) > 500 ORDER BY 2 DESC`);
    if (!alive()) return;
    const el = $('#gIntraEl');
    if (!rows.length) return empty(el);
    const selB = state.zone ? ZONE[state.zone]?.boro : state.boro;
    chart(el, {
      legend: false, grid: { left: 8, right: 50, top: 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => BOROS[r.b]) }),
      xAxis: axis({ type: 'value', max: 1, axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { formatter: p => `${p.name}<br>Stay in borough: <b>${fmt.pct(p.value)}</b><br>${fmt.int(rows[p.dataIndex].n)} pickups` },
      series: [{ type: 'bar', barWidth: '55%', label: { show: true, position: 'right', formatter: p => fmt.pct(p.value, 0), color: css('--text-2') },
        data: rows.map(r => ({ value: r.s, b: r.b, itemStyle: { color: selB == null || selB === r.b ? css('--s3') : css('--grid'), ...barStyle(true) } })) }],
    }, { click: p => setState({ boro: p.data.b, zone: null }) });
    setIgnored('gIntra', w.ign);
  },

  async corridors(alive) {
    const w = where('od');
    const rows = await q(`SELECT pu, dz, sum(n)::DOUBLE n, sum(rev)/100.0 rev, sum(dist)/100.0/sum(n) d, sum(dur)::DOUBLE/sum(n) m FROM cube_od ${w.sql} GROUP BY 1,2 ORDER BY 3 DESC LIMIT 300`);
    if (!alive()) return;
    const data = rows.map(r => ({ ...r, from: ZONE[r.pu]?.zone, to: ZONE[r.dz]?.zone }));
    const cols = [
      { key: 'from', label: 'From' }, { key: 'to', label: 'To' },
      { key: 'n', label: 'Trips', num: true, fmt: v => fmt.int(v) }, { key: 'rev', label: 'Revenue', num: true, fmt: v => fmt.usd(v) },
      { key: 'd', label: 'Avg mi', num: true, fmt: v => v.toFixed(2) }, { key: 'm', label: 'Avg min', num: true, fmt: v => v.toFixed(1) },
    ];
    table($('#gCorrEl'), cols, data, { sort: 'n', search: true, limit: 100, onRow: r => setState({ zone: r.pu, boro: ZONE[r.pu].boro }) });
    $('#gCorrCsv').onclick = () => downloadCSV('green_taxi_top_corridors.csv', cols, data);
    setIgnored('gCorr', w.ign);
  },

  async dest(alive) {
    const w = where('od');
    const rows = await q(`SELECT dz, sum(n)::DOUBLE n FROM cube_od ${w.sql} GROUP BY 1 ORDER BY 2 DESC LIMIT 15`);
    if (!alive()) return;
    const el = $('#gDestEl');
    if (!rows.length) return empty(el);
    const tot = (await q(`SELECT sum(n)::DOUBLE t FROM cube_od ${w.sql}`))[0].t;
    if (!alive()) return;
    chart(el, {
      legend: false, grid: { left: 8, right: 50, top: 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => ZONE[r.dz]?.zone), axisLabel: { width: 150, overflow: 'truncate' } }),
      xAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { formatter: p => `→ ${esc(p.name)} (${esc(ZONE[rows[p.dataIndex].dz]?.borough)})<br><b>${fmt.int(p.value)}</b> trips · ${fmt.pct(p.value / tot)}` },
      series: [{ type: 'bar', barWidth: '60%', label: { show: true, position: 'right', formatter: p => fmt.pct(p.value / tot, 1), color: css('--text-2') },
        data: rows.map(r => ({ value: r.n, dz: r.dz, itemStyle: { color: css('--s2'), ...barStyle(true) } })) }],
    }, { click: p => setState({ zone: p.data.dz, boro: ZONE[p.data.dz].boro }) });
    setIgnored('gDest', w.ign);
  },

  async zones(alive) {
    const wm = where('main', { geo: false }), wo = where('od', { geo: false });
    const [m, d] = await Promise.all([
      q(`SELECT pu id, sum(n)::DOUBLE n, sum(rev)/100.0 rev, sum(rev)/100.0/sum(n) fare,
          CASE WHEN sum(card_fare) > 0 AND sum(card_n) >= ${MIN_N} THEN sum(card_tip)::DOUBLE/sum(card_fare) END tip,
          CASE WHEN sum(dur) > 0 THEN (sum(dist)/100.0)/(sum(dur)/60.0) END speed, sum(dist)/100.0/sum(n) dist
         FROM cube_main ${wm.sql} GROUP BY 1`),
      q(`SELECT dz id, sum(n)::DOUBLE n FROM cube_od ${wo.sql} GROUP BY 1`),
    ]);
    if (!alive()) return;
    const dm = Object.fromEntries(d.map(r => [r.id, r.n]));
    const ids = new Set([...m.map(r => r.id), ...d.map(r => r.id)]);
    const mm = Object.fromEntries(m.map(r => [r.id, r]));
    zoneRows = [...ids].filter(id => ZONE[id]).map(id => {
      const r = mm[id] || {};
      return { id, zone: ZONE[id].zone, borough: ZONE[id].borough, sz: ZONE[id].service_zone, n: r.n || 0, do: dm[id] || 0, net: (dm[id] || 0) - (r.n || 0), rev: r.rev || 0, fare: r.fare, tip: r.tip, speed: r.speed, dist: r.dist };
    });
    table($('#gZoneEl'), ZCOLS, zoneRows, {
      sort: 'n', search: true, limit: 300, onRow: r => setState({ zone: r.id, boro: ZONE[r.id].boro }),
      rowAttr: r => `data-zone="${r.id}" class="${r.id === state.zone ? 'sel' : ''}"`,
    });
    setIgnored('gZoneT', [...wm.ign, ...wo.ign]);
  },
};

const ZCOLS = [
  { key: 'id', label: 'ID', num: true }, { key: 'zone', label: 'Zone' }, { key: 'borough', label: 'Borough' }, { key: 'sz', label: 'Service zone' },
  { key: 'n', label: 'Pickups', num: true, fmt: v => fmt.int(v) }, { key: 'do', label: 'Drop-offs', num: true, fmt: v => fmt.int(v) },
  { key: 'net', label: 'Net flow', num: true, fmt: v => (v > 0 ? '+' : '') + fmt.int(v) }, { key: 'rev', label: 'Revenue', num: true, fmt: v => fmt.usd(v) },
  { key: 'fare', label: 'Avg total', num: true, fmt: v => fmt.usd2(v) }, { key: 'tip', label: 'Tip %', num: true, fmt: v => fmt.pct(v) },
  { key: 'speed', label: 'Speed', num: true, fmt: v => fmt.mph(v) }, { key: 'dist', label: 'Avg dist', num: true, fmt: v => fmt.mi(v) },
];
