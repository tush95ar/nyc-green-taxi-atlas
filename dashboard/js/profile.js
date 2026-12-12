// Zone profile drawer: everything about one zone in one place, under the current non-geographic filters.
import { q, need } from './db.js';
import { state, setState, where, fmt, esc, ZONE, ZONES, BOROS, DOW, ymLabel, hashFor, PAY_NAME } from './state.js';
import { chart, axis, css, series, seqRamp, barStyle, empty } from './charts.js';
import { kpis, KPI_DEFS } from './metrics.js';
import { $ } from './ui.js';

const TABLES = ['cube_main', 'cube_dow', 'cube_od', 'cube_fin'];
let openId = null, lastFocus = null;

export function closeProfile() {
  const d = $('#drawer');
  if (!d || d.hidden) return;
  d.querySelectorAll('.chart').forEach(el => window.echarts.getInstanceByDom(el)?.dispose());
  d.hidden = true; d.innerHTML = ''; openId = null;
  document.body.classList.remove('drawer-open');
  lastFocus?.focus?.();
}

export async function openProfile(id, alive) {
  const d = $('#drawer');
  const z = ZONE[id];
  if (!z) return;
  if (openId !== id) {
    if (d.hidden) lastFocus = document.activeElement;
    d.hidden = false;
    document.body.classList.add('drawer-open');
    d.innerHTML = `
      <div class="dr-head">
        <div><div class="dr-kicker">Zone profile · #${z.id}</div><h2 id="drTitle">${esc(z.zone)}</h2><div class="sub">${esc(z.borough)} · ${esc(z.service_zone)}</div></div>
        <button class="ghost sm" id="drClose" type="button" aria-label="Close zone profile">✕</button>
      </div>
      <p class="dr-rank" id="drRank"><span class="skeleton" style="display:block;height:18px"></span></p>
      <div class="dr-actions">
        <button class="ghost sm" id="drFilter" type="button">Filter dashboard to this zone</button>
        <button class="ghost sm" id="drCmp" type="button">Compare with ${esc(z.borough)}</button>
        <a class="ghost sm" id="drGeo" href="#">Corridors on the map ↗</a>
      </div>
      <h3>Key numbers <span class="sub">zone vs ${esc(z.borough)} vs all NYC</span></h3>
      <div id="drKpi" class="dr-kpi"><div class="skeleton" style="height:150px"></div></div>
      <h3>Monthly pickups</h3><div class="chart short" id="drTrend"></div>
      <h3>When trips start</h3><div class="chart short" id="drHeat"></div>
      <h3>Where riders go</h3><div class="chart" id="drDest" style="height:240px"></div>
      <h3>Where arrivals come from</h3><div class="chart" id="drOrig" style="height:240px"></div>
      <h3>How riders pay</h3><div class="chart" id="drPay" style="height:110px"></div>
      <p class="sub dr-note">Uses every active filter except geography. Pickup-based numbers unless stated.</p>`;
    d.setAttribute('aria-labelledby', 'drTitle');
    $('#drClose').onclick = () => setState({ prof: null });
    $('#drFilter').onclick = () => setState({ zone: id, boro: z.boro });
    $('#drCmp').onclick = () => setState({ zone: id, boro: z.boro, cmp: 'b' + z.boro });
    $('#drClose').focus();
    openId = id;
  }
  $('#drGeo').href = hashFor({ zone: id, boro: z.boro, prof: null }, 'geo');
  $('#drFilter').disabled = state.zone === id;
  await need(TABLES);
  if (!alive() || openId !== id) return;
  const still = () => alive() && openId === id;
  await Promise.all([rank(id, still), kpiTable(id, still), trend(id, still), heat(id, still), flows(id, still), pay(id, still)]);
}

async function rank(id, alive) {
  const w = where('main', { geo: false });
  const [rows, od] = await Promise.all([
    q(`SELECT pu, sum(n)::DOUBLE n FROM cube_main ${w.sql} GROUP BY 1 ORDER BY 2 DESC`),
    q(`SELECT sum(n) FILTER (WHERE dz = ${id})::DOUBLE din, sum(n) FILTER (WHERE pu = ${id})::DOUBLE dout FROM cube_od ${where('od', { geo: false }).sql}`),
  ]);
  if (!alive()) return;
  const i = rows.findIndex(r => r.pu === id), tot = rows.reduce((s, r) => s + r.n, 0);
  const boroRows = rows.filter(r => ZONE[r.pu]?.boro === ZONE[id].boro);
  const bi = boroRows.findIndex(r => r.pu === id);
  const net = (od[0].din || 0) - (od[0].dout || 0);
  $('#drRank').innerHTML = i < 0 ? 'No pickups here under the current filters.'
    : `Ranks <b>#${i + 1} of ${rows.length}</b> zones city-wide and <b>#${bi + 1} of ${boroRows.length}</b> in ${esc(ZONE[id].borough)}, with <b>${fmt.pct(rows[i].n / tot, 2)}</b> of all pickups.
       It ${net >= 0 ? 'receives' : 'sends'} <b>${fmt.n(Math.abs(net))}</b> more trips than it ${net >= 0 ? 'sends' : 'receives'} (net ${net >= 0 ? 'arrivals' : 'departures'}).`;
}

async function kpiTable(id, alive) {
  const b = ZONE[id].boro;
  const [a, bb, c] = await Promise.all([kpis({ zoneOverride: id }), kpis({ boroOverride: b }), kpis({ geo: false })]);
  if (!alive()) return;
  const cls = (v, ref, k) => {
    if (v == null || ref == null || k === 'n' || k === 'rev') return '';
    const r = v / ref - 1;
    return Math.abs(r) < 0.05 ? '' : `<span class="cdiff">${r > 0 ? '▲' : '▼'} ${fmt.dpct(r)}</span>`;
  };
  $('#drKpi').innerHTML = `<table><thead><tr><th scope="col">Metric</th><th class="num" scope="col">Zone</th><th class="num" scope="col">${esc(BOROS[b])}</th><th class="num" scope="col">NYC</th></tr></thead><tbody>
    ${KPI_DEFS.map(d => `<tr><td>${d.label}</td><td class="num"><b>${a.n ? d.f(a[d.k]) : '–'}</b>${cls(a[d.k], c[d.k], d.k)}</td><td class="num">${d.f(bb[d.k])}</td><td class="num">${d.f(c[d.k])}</td></tr>`).join('')}
    <tr><td>Card share</td><td class="num"><b>${fmt.pct(a.cardShare)}</b></td><td class="num">${fmt.pct(bb.cardShare)}</td><td class="num">${fmt.pct(c.cardShare)}</td></tr>
    <tr><td>Avg speed</td><td class="num"><b>${fmt.mph(a.speed)}</b></td><td class="num">${fmt.mph(bb.speed)}</td><td class="num">${fmt.mph(c.speed)}</td></tr>
    </tbody></table><p class="sub">▲▼ = difference from the NYC average, shown when it is 5% or more.</p>`;
}

async function trend(id, alive) {
  const w = where('main', { zoneOverride: id, noPeriod: true });
  const rows = await q(`SELECT ym, sum(n)::DOUBLE n FROM cube_main ${w.sql} GROUP BY 1 ORDER BY 1`);
  if (!alive()) return;
  const el = $('#drTrend');
  if (!rows.length) return empty(el);
  const inR = ym => ym >= state.y0 && ym <= state.y1;
  chart(el, {
    legend: false, grid: { left: 4, right: 8, top: 8, bottom: 4, containLabel: true },
    xAxis: axis({ type: 'category', data: rows.map(r => ymLabel(r.ym)), axisLabel: { interval: 11 } }),
    yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${p[0].name}<br><b>${fmt.int(p[0].value)}</b> pickups` },
    series: [{ type: 'bar', barCategoryGap: '15%', data: rows.map(r => ({ value: r.n, itemStyle: { color: inR(r.ym) ? css('--s1') : css('--grid'), borderRadius: [2, 2, 0, 0] } })) }],
  });
}

async function heat(id, alive) {
  const w = where('dow', { zoneOverride: id, noHour: true });
  const rows = await q(`SELECT dow, hr, sum(n)::DOUBLE n FROM cube_dow ${w.sql} GROUP BY 1,2`);
  if (!alive()) return;
  const el = $('#drHeat');
  if (!rows.length) return empty(el);
  chart(el, {
    legend: false, grid: { left: 4, right: 4, top: 4, bottom: 4, containLabel: true },
    xAxis: axis({ type: 'category', name: 'Hour', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), axisLabel: { interval: 5 } }),
    yAxis: axis({ type: 'category', name: 'Day', data: DOW, inverse: true, axisLabel: { fontSize: 10 } }),
    visualMap: { min: 0, max: Math.max(...rows.map(r => r.n)), show: false, inRange: { color: seqRamp() } },
    tooltip: { formatter: p => `${DOW[p.data[1]]} ${p.data[0]}:00<br><b>${fmt.int(p.data[2])}</b> pickups` },
    series: [{ type: 'heatmap', data: rows.map(r => [String(r.hr).padStart(2, '0'), r.dow - 1, r.n]), itemStyle: { borderColor: css('--surface'), borderWidth: 1 } }],
  });
}

async function flows(id, alive) {
  const w = where('od', { geo: false });
  const and = w.sql ? w.sql + ' AND' : 'WHERE';
  const [out, inn] = await Promise.all([
    q(`SELECT dz z, sum(n)::DOUBLE n FROM cube_od ${and} pu = ${id} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
    q(`SELECT pu z, sum(n)::DOUBLE n FROM cube_od ${and} dz = ${id} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`),
  ]);
  if (!alive()) return;
  const draw = (el, rows, color, verb) => {
    if (!rows.length) return empty(el);
    const tot = rows.reduce((s, r) => s + r.n, 0);
    chart(el, {
      legend: false, grid: { left: 4, right: 40, top: 4, bottom: 4, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => (r.z === id ? '(same zone)' : ZONE[r.z]?.zone)), axisLabel: { width: 140, overflow: 'truncate', fontSize: 11 } }),
      xAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) }, splitNumber: 3 }),
      tooltip: { formatter: p => `${verb} ${esc(p.name)}<br><b>${fmt.int(p.value)}</b> trips` },
      series: [{ type: 'bar', barWidth: '60%', label: { show: true, position: 'right', color: css('--text-2'), fontSize: 11, formatter: p => fmt.pct(p.value / tot, 0) },
        data: rows.map(r => ({ value: r.n, z: r.z, itemStyle: { color, ...barStyle(true) } })) }],
    }, { click: p => { if (p.data.z !== id) setState({ prof: p.data.z }); } });
  };
  draw($('#drDest'), out, css('--s1'), 'To');
  draw($('#drOrig'), inn, css('--s2'), 'From');
}

async function pay(id, alive) {
  const w = where('fin', { zoneOverride: id, noPay: true });
  const rows = await q(`SELECT pay, sum(n)::DOUBLE n FROM cube_fin ${w.sql} GROUP BY 1 ORDER BY 1`);
  if (!alive()) return;
  const el = $('#drPay');
  if (!rows.length) return empty(el);
  const tot = rows.reduce((s, r) => s + r.n, 0);
  const order = [1, 2, 3, 0].filter(p => rows.some(r => r.pay === p));
  const cols = series();
  chart(el, {
    legend: { data: order.map(p => PAY_NAME[p]), top: 0 }, grid: { left: 4, right: 8, top: 34, bottom: 4, containLabel: true },
    yAxis: axis({ type: 'category', data: ['Trips'], show: false }),
    xAxis: axis({ type: 'value', max: 1, axisLabel: { formatter: v => fmt.pct(v, 0) } }),
    tooltip: { trigger: 'item', formatter: p => `${p.seriesName}<br><b>${fmt.pct(p.value)}</b>` },
    series: order.map((p, i) => ({ name: PAY_NAME[p], type: 'bar', stack: 'p', barWidth: 22, itemStyle: { color: cols[[1, 2, 3, 0].indexOf(p)], borderColor: css('--surface'), borderWidth: 2 },
      data: [(rows.find(r => r.pay === p)?.n || 0) / tot] })),
  });
}

export { ZONES };
