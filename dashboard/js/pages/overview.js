// Page 1 — Executive Overview
import { q } from '../db.js';
import { state, setState, where, fmt, esc, hashFor, ZONE, BOROS, MIN_YM, MAX_YM, ymLabel, geoIds, periodLabel, geoLabel, DOW, addMonths } from '../state.js';
import { card, setIgnored, $ } from '../ui.js';
import { chart, sparkline, axis, css, barStyle, empty } from '../charts.js';
import { zoneMap } from '../map.js';
import { kpis, KPI_DEFS, METRICS, zoneValues, metricFor } from '../metrics.js';
import { onZoneClick, compareStrip, metricPicker, wireMetricPicker, cmpOpts, cmpTarget, cmpZone, sideNames } from './common.js';

const KC = { auto: 'Auto', yoy: 'Year over year', prev: 'Previous period', span: 'First → last year' };
const monthsIn = (a, b) => (Math.floor(b / 100) - Math.floor(a / 100)) * 12 + (b % 100) - (a % 100) + 1;
/** Which comparison the KPI tiles show, and the two periods it compares. null when none is possible. */
function kpiComparison() {
  const len = monthsIn(state.y0, state.y1);
  const yr0 = Math.floor(state.y0 / 100), yr1 = Math.floor(state.y1 / 100);
  const can = {
    yoy: addMonths(state.y0, -12) >= MIN_YM,
    prev: addMonths(state.y0, -len) >= MIN_YM,
    span: yr1 > yr0,
  };
  let k = state.kc;
  if (k === 'auto' || !can[k]) k = can.yoy ? 'yoy' : can.span ? 'span' : can.prev ? 'prev' : null;
  if (!k) return { k: null, why: state.kc === 'auto' ? 'no earlier data to compare with' : `${KC[state.kc].toLowerCase()} is not available for this period` };
  if (k === 'yoy') return { k, a: [state.y0, state.y1], b: [addMonths(state.y0, -12), addMonths(state.y1, -12)], text: 'vs same months a year earlier' };
  if (k === 'prev') return { k, a: [state.y0, state.y1], b: [addMonths(state.y0, -len), addMonths(state.y0, -1)], text: `vs the previous ${len} month${len > 1 ? 's' : ''}` };
  // First vs last calendar year inside the period (full years where possible).
  const a = [yr1 * 100 + 1, Math.min(state.y1, yr1 * 100 + 12)], b = [Math.max(state.y0, yr0 * 100 + 1), yr0 * 100 + (a[1] % 100)];
  return { k, a, b, text: `${yr1} vs ${yr0}${a[1] % 100 < 12 ? ` (Jan–${ymLabel(a[1]).slice(0, 3)})` : ''}` };
}

let mapApi = null;

const LENS_TEXT = {
  exec: 'Headline volume, revenue and customer value for the selected slice. Pick what the KPI change compares on the right.',
  ops: 'Where and when the fleet is busy: volume, trip speed and duration point to where supply is short.',
  fin: 'Revenue, average ticket and tipping: what each trip earns and how that is shifting.',
  policy: 'Service coverage and balance: where Green taxis pick up, where riders end up, and how that changed.',
};

export default {
  id: 'overview', title: 'Executive Overview', tables: ['cube_main', 'cube_dow', 'cube_od'],
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Executive Overview</h1><p id="ovLens"></p></div>
        <div class="f"><span>KPI change</span><select id="ovKc" aria-label="What the KPI change compares">${Object.entries(KC).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        <div class="kpis card-like" id="kpis">${KPI_DEFS.map(d => `<a class="kpi" href="#" data-k="${d.k}"><div class="lbl"><span>${d.label}</span><span>↗</span></div><div class="val">–</div><div class="delta">&nbsp;</div><div class="spark"></div></a>`).join('')}</div>
        ${card({ id: 'ovMap', title: 'Where trips happen', sub: 'Real TLC zone polygons over live Esri / OpenStreetMap tiles. Click a zone to filter every page · Shift-click to compare.', cls: 'c7', link: 'geo', lens: 'exec:2,ops:2,fin:3,policy:1',
          tools: metricPicker('ovMetric', metricFor()), body: '<div class="map hero" id="ovMapEl"></div>' })}
        ${card({ id: 'ovIns', title: 'What stands out', sub: 'Generated from the data under the current filters. Each links to the view that shows it.', cls: 'c5', lens: 'exec:1,ops:4,fin:4,policy:4', body: '<ul class="insights" id="insights"><li class="skeleton" style="height:240px"></li></ul>' })}
        ${card({ id: 'ovTrend', title: 'Monthly trips', sub: '<span id="ovTrendSub"></span>', cls: 'c8', link: 'time', lens: 'exec:3,ops:3,fin:2,policy:3', body: '<div class="chart" id="ovTrendEl"></div>' })}
        ${card({ id: 'ovBoro', title: 'Trips by pickup borough', sub: 'Click a bar to drill into a borough.', cls: 'c4', link: 'geo', lens: 'exec:4,ops:5,fin:5,policy:2', body: '<div class="chart" id="ovBoroEl"></div>' })}
      </div>`;
    mapApi = zoneMap($('#ovMapEl'), { onZone: onZoneClick });
    wireMetricPicker('ovMetric');
    $('#ovKc').addEventListener('change', e => setState({ kc: e.target.value }));
  },

  async update(root, { alive }) {
    $('#ovLens').textContent = LENS_TEXT[state.lens];
    $('#ovMetric').value = metricFor();
    $('#ovKc').value = state.kc;
    compareStrip($('#cmp'), alive);
    this.kpis(alive);
    this.map(alive);
    this.trend(alive);
    this.boro(alive);
    this.insights(alive);
  },

  async kpis(alive) {
    const c = kpiComparison();
    const [cur, a, b] = await Promise.all([kpis(), c.k ? kpis({ period: c.a }) : null, c.k ? kpis({ period: c.b }) : null]);
    const w = where('main');
    const spark = await q(`SELECT ym, sum(n)::DOUBLE n, sum(rev)/100.0 rev, sum(card_tip)/100.0 ct, sum(card_fare)/100.0 cf, sum(dur)::DOUBLE dur, sum(dist)/100.0 dist
      FROM cube_main ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const series = {
      n: r => r.n, rev: r => r.rev, avgFare: r => r.rev / r.n, tipPct: r => r.cf ? r.ct / r.cf : null, avgDur: r => r.dur / r.n, avgDist: r => r.dist / r.n,
    };
    // Only volume / money metrics get good-bad colour; duration and distance changes are neutral.
    const judged = new Set(['n', 'rev', 'avgFare', 'tipPct']);
    document.querySelectorAll('#kpis .kpi').forEach((el, i) => {
      const d = KPI_DEFS[i];
      el.href = hashFor({}, d.page);
      el.querySelector('.val').textContent = cur.n ? d.f(cur[d.k]) : '–';
      const delta = el.querySelector('.delta');
      if (c.k && a?.n && b?.n) {
        const ch = d.k === 'tipPct' ? a[d.k] - b[d.k] : (a[d.k] - b[d.k]) / b[d.k];
        const up = ch >= 0;
        const txt = d.k === 'tipPct' ? `${Math.abs(ch * 100).toFixed(1)} pts` : fmt.pct(Math.abs(ch));
        const cls = judged.has(d.k) ? (up ? 'up' : 'down') : 'flat';
        delta.innerHTML = `<b class="${cls}">${up ? '▲' : '▼'} ${txt}</b> ${esc(c.text)}`;
        delta.title = `${d.label}: ${d.f(a[d.k])} vs ${d.f(b[d.k])}`;
      } else { delta.textContent = c.k ? 'no data in the comparison period' : `Change: ${c.why}`; delta.title = ''; }
      sparkline(el.querySelector('.spark'), spark.map(r => [ymLabel(r.ym), series[d.k](r), d.f(series[d.k](r))]), css('--s1'));
    });
    setIgnored('kpis', []);
  },

  async map(alive) {
    const m = metricFor();
    const { values, ign } = await zoneValues(m);
    if (!alive()) return;
    mapApi.setValues(values, { label: METRICS[m].label, format: METRICS[m].fmt, diverging: METRICS[m].diverging });
    mapApi.setSelected(state.zone, cmpZone());
    setIgnored('ovMap', ign);
  },

  async trend(alive) {
    const w = where('main', { noPeriod: true });
    const t = cmpTarget(), o = cmpOpts();
    const geoCmp = t && t.kind !== 'p';
    const [rows, rowsB] = await Promise.all([
      q(`SELECT ym, sum(n)::DOUBLE n FROM cube_main ${w.sql} GROUP BY 1 ORDER BY 1`),
      geoCmp ? q(`SELECT ym, sum(n)::DOUBLE n FROM cube_main ${where('main', { ...o, noPeriod: true }).sql} GROUP BY 1 ORDER BY 1`) : null,
    ]);
    if (!alive()) return;
    const el = $('#ovTrendEl');
    if (!rows.length) return empty(el);
    const inRange = ym => ym >= state.y0 && ym <= state.y1;
    const inB = ym => t?.kind === 'p' && ym >= t.y0 && ym <= t.y1;
    const [nA, nB] = sideNames();
    $('#ovTrendSub').textContent = geoCmp
      ? `Indexed: each line's average month = 100, so a zone and a borough can share one axis. Click a month to focus the dashboard on it.`
      : t?.kind === 'p' ? `Blue = selected period, orange = comparison period. Click a month to focus the dashboard on it.` : 'Click a month to focus the whole dashboard on it.';
    let opt;
    if (geoCmp) {
      const idx = rs => { const m = rs.reduce((s, r) => s + r.n, 0) / (rs.length || 1); return Object.fromEntries(rs.map(r => [r.ym, m ? r.n / m * 100 : null])); };
      const ia = idx(rows), ib = idx(rowsB);
      const [c1, c2] = [css('--s1'), css('--s2')];
      opt = {
        legend: { data: [nA, nB] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
        xAxis: axis({ type: 'category', data: rows.map(r => ymLabel(r.ym)), boundaryGap: false }),
        yAxis: axis({ type: 'value', axisLabel: { formatter: v => v.toFixed(0) } }),
        tooltip: { trigger: 'axis', valueFormatter: v => v == null ? '–' : v.toFixed(0) + ' (index)' },
        series: [
          { name: nA, type: 'line', showSymbol: false, data: rows.map(r => ({ value: ia[r.ym], ym: r.ym })), lineStyle: { width: 2, color: c1 }, itemStyle: { color: c1 } },
          { name: nB, type: 'line', showSymbol: false, data: rows.map(r => ({ value: ib[r.ym] ?? null, ym: r.ym })), lineStyle: { width: 2, color: c2, type: 'dashed' }, itemStyle: { color: c2 } },
        ],
      };
    } else {
      opt = {
        legend: false, grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
        xAxis: axis({ type: 'category', data: rows.map(r => ymLabel(r.ym)) }),
        yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${p[0].name}<br>Trips: <b>${fmt.int(p[0].value)}</b>` },
        series: [{ name: 'Trips', type: 'bar', barCategoryGap: '18%', data: rows.map(r => ({ value: r.n, ym: r.ym, itemStyle: { color: inRange(r.ym) ? css('--s1') : inB(r.ym) ? css('--s2') : css('--grid'), ...barStyle() } })) }],
      };
    }
    chart(el, opt, { click: p => { const ym = p.data?.ym; if (!ym) return; setState(state.y0 === ym && state.y1 === ym ? { y0: 201701, y1: 202012 } : { y0: ym, y1: ym }); } });
    setIgnored('ovTrend', [...w.ign, 'period (shows all months; selected range highlighted)']);
  },

  async boro(alive) {
    const w = where('main', { geo: false });
    const t = cmpTarget();
    const [rows, rowsB] = await Promise.all([
      q(`SELECT z.boro, sum(n)::DOUBLE n FROM cube_main c JOIN zones z ON z.id = c.pu ${w.sql} GROUP BY 1 ORDER BY 2 DESC`),
      t?.kind === 'p' ? q(`SELECT z.boro, sum(n)::DOUBLE n FROM cube_main c JOIN zones z ON z.id = c.pu ${where('main', { geo: false, period: [t.y0, t.y1] }).sql} GROUP BY 1`) : null,
    ]);
    if (!alive()) return;
    const el = $('#ovBoroEl');
    if (!rows.length) return empty(el);
    const total = rows.reduce((s, r) => s + r.n, 0);
    const selB = state.zone ? ZONE[state.zone]?.boro : state.boro;
    const cmpB = t?.kind === 'b' ? t.id : t?.kind === 'z' ? ZONE[t.id]?.boro : null;
    const [nA, nB] = sideNames();
    const series = [{ name: rowsB ? nA : 'Trips', type: 'bar', barWidth: rowsB ? '38%' : '60%', label: { show: !rowsB, position: 'right', color: css('--text-2'), formatter: p => fmt.pct(p.value / total, 0) },
      data: rows.map(r => ({ value: r.n, boro: r.boro, itemStyle: { color: selB == null || selB === r.boro ? css('--s1') : cmpB === r.boro ? css('--s2') : css('--grid'), ...barStyle(true) } })) }];
    if (rowsB) series.push({ name: nB, type: 'bar', barWidth: '38%', data: rows.map(r => ({ value: rowsB.find(x => x.boro === r.boro)?.n || 0, boro: r.boro, itemStyle: { color: css('--s2'), ...barStyle(true) } })) });
    chart(el, {
      legend: rowsB ? { data: [nA, nB] } : false, grid: { left: 8, right: 56, top: rowsB ? 30 : 8, bottom: 8, containLabel: true },
      yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => BOROS[r.boro]) }),
      xAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmt.int(v) },
      series,
    }, { click: p => setState(state.boro === p.data.boro && !state.zone ? { boro: null } : { boro: p.data.boro, zone: null }) });
    setIgnored('ovBoro', [...w.ign, ...(selB != null ? ['geography (all boroughs shown, selection highlighted)'] : [])]);
  },

  async insights(alive) {
    const wm = where('main'), wd = where('dow'), wg = where('main', { geo: false });
    const [top, peak, payYr, yr, covid, tipB] = await Promise.all([
      q(`SELECT pu, sum(n)::DOUBLE n, (SELECT sum(n) FROM cube_main ${wm.sql})::DOUBLE tot FROM cube_main ${wm.sql} GROUP BY 1 ORDER BY 2 DESC LIMIT 1`),
      q(`SELECT dow, hr, sum(n)::DOUBLE n FROM cube_dow ${wd.sql} GROUP BY 1,2 ORDER BY 3 DESC LIMIT 1`),
      q(`SELECT ym//100 y, sum(card_n)::DOUBLE / sum(n) cs FROM cube_main ${wm.sql} GROUP BY 1 ORDER BY 1`),
      q(`SELECT ym//100 y, sum(n)::DOUBLE n, count(DISTINCT ym) m FROM cube_main ${wm.sql} GROUP BY 1 ORDER BY 1`),
      q(`SELECT ym, sum(n)::DOUBLE n FROM cube_main ${where('main', { noPeriod: true }).sql} ${where('main', { noPeriod: true }).sql ? 'AND' : 'WHERE'} ym IN (201904, 202004) GROUP BY 1 ORDER BY 1`),
      q(`SELECT z.boro, sum(card_tip)::DOUBLE / nullif(sum(card_fare),0) tp, sum(card_n) cn FROM cube_main c JOIN zones z ON z.id=c.pu ${wg.sql} GROUP BY 1 HAVING sum(card_n) > 1000 ORDER BY 2 DESC`),
    ]);
    const { values: net } = await zoneValues('net');
    if (!alive()) return;
    const items = [];
    if (state.zone) {
      const rank = await q(`SELECT pu, sum(n)::DOUBLE n FROM cube_main ${wg.sql} GROUP BY 1 ORDER BY 2 DESC`);
      if (!alive()) return;
      const i = rank.findIndex(r => r.pu === state.zone), tot = rank.reduce((s, r) => s + r.n, 0);
      if (i >= 0) items.push({ link: hashFor({}, 'geo'), html: `<b>${esc(ZONE[state.zone].zone)}</b> ranks <b>#${i + 1} of ${rank.length}</b> pickup zones, with ${fmt.pct(rank[i].n / tot)} of all NYC Green taxi pickups (${fmt.n(rank[i].n)}).` });
    } else if (top.length && top[0].tot) {
      const z = ZONE[top[0].pu];
      items.push({ link: hashFor({ zone: top[0].pu, boro: z.boro }, 'geo'), html: `<b>${esc(z.zone)}</b> is the busiest pickup zone in ${esc(geoLabel())}, with <b>${fmt.pct(top[0].n / top[0].tot)}</b> of trips (${fmt.n(top[0].n)}).` });
    }
    if (peak.length) {
      const p = peak[0];
      items.push({ link: hashFor({}, 'time'), html: `Demand peaks on <b>${DOW[p.dow - 1]}s at ${String(p.hr).padStart(2, '0')}:00</b> (${fmt.n(p.n)} trips in that hour slot).` });
    }
    if (payYr.length > 1) {
      const a = payYr[0], b = payYr[payYr.length - 1];
      items.push({ link: hashFor({}, 'finance'), html: `Card payments went from <b>${fmt.pct(a.cs)}</b> of trips in ${a.y} to <b>${fmt.pct(b.cs)}</b> in ${b.y} (${b.cs > a.cs ? '+' : ''}${((b.cs - a.cs) * 100).toFixed(1)} pts).` });
    } else if (payYr.length) items.push({ link: hashFor({}, 'finance'), html: `Card payments account for <b>${fmt.pct(payYr[0].cs)}</b> of trips in ${payYr[0].y}.` });
    const full = yr.filter(r => r.m === 12 && r.y < 2020);
    if (full.length > 1) {
      const a = full[0], b = full[full.length - 1];
      const cagr = Math.pow(b.n / a.n, 1 / (b.y - a.y)) - 1;
      items.push({ link: hashFor({}, 'time'), html: `Before COVID, Green taxi trips were already falling <b>${fmt.pct(-cagr)} a year</b> (${fmt.n(a.n)} in ${a.y} → ${fmt.n(b.n)} in ${b.y}). Over the same years, app-based ride-hail services were growing.` });
    }
    if (covid.length === 2 && covid[0].n) {
      items.push({ link: hashFor({ y0: 202001, y1: 202012 }, 'time'), html: `COVID-19: April 2020 had <b>${fmt.pct(1 - covid[1].n / covid[0].n)} fewer trips</b> than April 2019 (${fmt.n(covid[1].n)} vs ${fmt.n(covid[0].n)}).` });
    }
    if (tipB.length > 1) {
      const hi = tipB[0], lo = tipB[tipB.length - 1];
      items.push({ link: hashFor({ boro: hi.boro, zone: null }, 'finance'), html: `Card riders tip most in <b>${BOROS[hi.boro]}</b> (${fmt.pct(hi.tp)} of fare) and least in <b>${BOROS[lo.boro]}</b> (${fmt.pct(lo.tp)}).` });
    }
    const netArr = Object.entries(net).sort((a, b) => b[1] - a[1]);
    if (netArr.length) {
      const [id, v] = netArr[0];
      items.push({ link: hashFor({ zone: +id, boro: ZONE[id].boro, metric: 'net' }, 'geo'), html: `<b>${esc(ZONE[id].zone)}</b> gets the most net arrivals: ${fmt.n(v)} more drop-offs than pickups. Cars collect there without a fare back.` });
    }
    $('#insights').innerHTML = items.length ? items.map((it, i) => `<li><span class="ix">${i + 1}</span><a href="${it.link}"><p>${it.html} <span style="color:var(--accent)">→</span></p></a></li>`).join('') : '<li class="empty">No trips match these filters.</li>';
  },
};
