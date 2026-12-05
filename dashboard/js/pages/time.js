// Page 3 — Time & Demand
import { q } from '../db.js';
import { state, setState, where, fmt, DOW, MIN_YM, MAX_YM } from '../state.js';
import { card, setIgnored, $ } from '../ui.js';
import { chart, axis, css, series, empty, seqRamp, barStyle } from '../charts.js';
import { compareStrip } from './common.js';

let gran = 'm';
const GRAN = { y: 'Year', q: 'Quarter', m: 'Month', w: 'Week' };

export default {
  id: 'time', title: 'Time & Demand',
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Time & Demand</h1><p>When riders travel: hour-of-week rhythm, daily trend, fiscal vs calendar periods, year-over-year change and the 2020 COVID shock. Use the Calendar / Fiscal toggle in the filter bar to switch period definitions.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'tHeat', title: 'Hour × weekday demand', sub: 'Pickups by hour of day and day of week. Click a cell to filter to that 3-hour band and day type.', cls: 'c7', lens: 'exec:2,ops:1,fin:3,policy:2', body: '<div class="chart" id="tHeatEl" style="height:330px"></div>' })}
        ${card({ id: 'tHour', title: 'Hourly profile: weekdays vs weekends', sub: 'Share of each day type\'s trips by hour.', cls: 'c5', lens: 'exec:3,ops:2,fin:4,policy:3', body: '<div class="chart" id="tHourEl" style="height:330px"></div>' })}
        ${card({ id: 'tDaily', title: 'Daily trips with 7-day moving average', sub: 'Drag the slider below the chart, then release, to set the dashboard period.', cls: 'c12', lens: 'exec:1,ops:3,fin:2,policy:1', body: '<div class="chart" id="tDailyEl" style="height:340px"></div>' })}
        ${card({ id: 'tPer', title: 'Trips by period', cls: 'c6', lens: 'exec:4,ops:5,fin:1,policy:5',
          tools: `<div class="seg" id="tGran">${Object.entries(GRAN).map(([k, v]) => `<button data-g="${k}">${v}</button>`).join('')}</div>`,
          sub: '<span id="tPerSub"></span>', body: '<div class="chart" id="tPerEl"></div>' })}
        ${card({ id: 'tYoY', title: 'Year-over-year by week', sub: '<span id="tYoYSub"></span>', cls: 'c6', lens: 'exec:5,ops:4,fin:5,policy:4', body: '<div class="chart" id="tYoYEl"></div>' })}
        ${card({ id: 'tCovid', title: '2020 COVID impact', sub: 'Weekly trips in 2020 vs the same fiscal week of 2019. NY "PAUSE" order took effect 22 Mar 2020.', cls: 'c7', lens: 'exec:6,ops:6,fin:6,policy:6', body: '<div class="chart" id="tCovidEl"></div>' })}
        ${card({ id: 'tCal', title: 'Daily calendar', sub: '<span id="tCalSub"></span>', cls: 'c5', lens: 'exec:7,ops:7,fin:7,policy:7', body: '<div class="chart" id="tCalEl"></div>' })}
      </div>`;
    root.querySelectorAll('#tGran button').forEach(b => b.addEventListener('click', () => { gran = b.dataset.g; this.periods(() => true); }));
  },

  async update(root, { alive }) {
    compareStrip($('#cmp'), alive);
    this.heat(alive); this.hourProfile(alive); this.daily(alive); this.periods(alive); this.yoy(alive); this.covid(alive); this.calendar(alive);
  },

  async heat(alive) {
    const w = where('dow', { noHour: true });
    const rows = await q(`SELECT dow, hr, sum(n)::DOUBLE n FROM cube_dow ${w.sql} GROUP BY 1,2`);
    if (!alive()) return;
    const el = $('#tHeatEl');
    if (!rows.length) return empty(el);
    const max = Math.max(...rows.map(r => r.n));
    const inSel = r => r.hr >= state.hb0 * 3 && r.hr <= state.hb1 * 3 + 2 && (state.wk === 'all' || (state.wk === 'we') === (r.dow > 5));
    chart(el, {
      legend: false, grid: { left: 8, right: 8, top: 8, bottom: 30, containLabel: true },
      xAxis: axis({ type: 'category', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), name: 'Hour of day', nameLocation: 'middle', nameGap: 24 }),
      yAxis: axis({ type: 'category', data: DOW, inverse: true }),
      visualMap: { min: 0, max, show: false, inRange: { color: seqRamp() } },
      tooltip: { formatter: p => `${DOW[p.data[1]]} ${p.data[0]}:00–${String(+p.data[0] + 1).padStart(2, '0')}:00<br><b>${fmt.int(p.data[2])}</b> pickups` },
      series: [{ type: 'heatmap', data: rows.map(r => ({ value: [String(r.hr).padStart(2, '0'), r.dow - 1, r.n], itemStyle: { opacity: inSel(r) ? 1 : 0.25 } })),
        itemStyle: { borderColor: css('--surface'), borderWidth: 1.5, borderRadius: 2 }, emphasis: { itemStyle: { borderColor: css('--text'), borderWidth: 2 } } }],
    }, { click: p => { const hb = Math.floor(+p.data.value[0] / 3); const we = p.data.value[1] >= 5; setState({ hb0: hb, hb1: hb, wk: we ? 'we' : 'wd' }); } });
    setIgnored('tHeat', w.ign);
  },

  async hourProfile(alive) {
    const w = where('dow', { noWk: true });
    const rows = await q(`SELECT (dow > 5) we, hr, sum(n)::DOUBLE n FROM cube_dow ${w.sql} GROUP BY 1,2 ORDER BY 2`);
    if (!alive()) return;
    const el = $('#tHourEl');
    if (!rows.length) return empty(el);
    const tot = { true: 0, false: 0 }; rows.forEach(r => { tot[r.we] += r.n; });
    const mk = we => [...Array(24).keys()].map(h => { const r = rows.find(x => x.hr === h && x.we === we); return r ? r.n / tot[we] : 0; });
    const [c1, c2] = series();
    chart(el, {
      legend: { data: ['Weekdays', 'Weekends'] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), boundaryGap: false }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => fmt.pct(v) },
      series: [
        { name: 'Weekdays', type: 'line', data: mk(false), showSymbol: false, lineStyle: { width: 2, color: c1 }, itemStyle: { color: c1 }, endLabel: { show: true, formatter: 'Weekdays', color: css('--text-2') } },
        { name: 'Weekends', type: 'line', data: mk(true), showSymbol: false, lineStyle: { width: 2, color: c2 }, itemStyle: { color: c2 }, endLabel: { show: true, formatter: 'Weekends', color: css('--text-2') } },
      ],
    });
    setIgnored('tHour', w.ign);
  },

  async daily(alive) {
    const w = where('daily');
    const rows = await q(`SELECT strftime(d, '%Y-%m-%d') d, sum(n)::DOUBLE n FROM cube_daily ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    const el = $('#tDailyEl');
    if (!rows.length) return empty(el);
    const ma = rows.map((r, i) => { const s = rows.slice(Math.max(0, i - 6), i + 1); return s.length < 7 ? null : s.reduce((a, b) => a + b.n, 0) / 7; });
    const [c1, c2] = series();
    let t = null;
    chart(el, {
      legend: { data: ['Daily trips', '7-day average'] }, grid: { left: 8, right: 16, top: 30, bottom: 50, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => r.d) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => v == null ? '–' : fmt.int(v) },
      dataZoom: [{ type: 'slider', height: 20, bottom: 8, borderColor: css('--border'), fillerColor: 'rgba(42,120,214,.12)', textStyle: { color: css('--muted') } }, { type: 'inside' }],
      series: [
        { name: 'Daily trips', type: 'line', data: rows.map(r => r.n), showSymbol: false, lineStyle: { width: 1, color: c1, opacity: 0.45 }, itemStyle: { color: c1 } },
        { name: '7-day average', type: 'line', data: ma, showSymbol: false, lineStyle: { width: 2, color: c2 }, itemStyle: { color: c2 } },
      ],
    }, {
      datazoom: () => {
        clearTimeout(t);
        t = setTimeout(() => {
          const c = window.echarts.getInstanceByDom(el); const o = c.getOption().dataZoom[0];
          const s = rows[o.startValue ?? 0]?.d, e = rows[o.endValue ?? rows.length - 1]?.d;
          if (!s || !e) return;
          const y0 = +s.slice(0, 4) * 100 + +s.slice(5, 7), y1 = +e.slice(0, 4) * 100 + +e.slice(5, 7);
          if (y0 !== state.y0 || y1 !== state.y1) setState({ y0: Math.max(y0, MIN_YM), y1: Math.min(y1, MAX_YM) });
        }, 700);
      },
    });
    setIgnored('tDaily', w.ign);
  },

  async periods(alive) {
    document.querySelectorAll('#tGran button').forEach(b => b.setAttribute('aria-pressed', b.dataset.g === gran));
    const fis = state.cal === 'fis';
    const w = where('daily', { t: 'x' });
    const key = fis
      ? { y: `'FY' || c.fy`, q: `'FY' || c.fy || ' Q' || c.fq`, m: `'FY' || c.fy || ' ' || lpad(c.fm::VARCHAR, 2, '0') || ' ' || left(c.fmn, 3)`, w: `'FY' || c.fy || ' W' || lpad(c.fw::VARCHAR, 2, '0')` }[gran]
      : { y: `strftime(x.d, '%Y')`, q: `strftime(x.d, '%Y') || ' Q' || quarter(x.d)`, m: `strftime(x.d, '%Y-%m')`, w: `strftime(x.d, '%G W%V')` }[gran];
    const join = fis ? 'JOIN calendar c ON c.d = x.d' : '';
    const rows = await q(`SELECT ${key} k, sum(n)::DOUBLE n, count(DISTINCT x.d) nd, min(x.d)::VARCHAR s FROM cube_daily x ${join} ${w.sql} GROUP BY 1 ORDER BY min(x.d)`);
    if (!alive()) return;
    $('#tPerSub').textContent = fis
      ? 'Fiscal periods from the 4-5-4 retail calendar (FY starts early February). Trips before 5 Feb 2017 fall outside it and are left out here.'
      : 'Calendar periods (ISO weeks for the weekly view). Lighter bars are partial periods.';
    const el = $('#tPerEl');
    if (!rows.length) return empty(el, fis ? 'No trips fall inside the fiscal calendar for these filters.' : undefined);
    const full = { y: 360, q: 89, m: 28, w: 7 }[gran];
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: rows.map(r => r.k) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => `${p[0].name}<br><b>${fmt.int(p[0].value)}</b> trips · ${rows[p[0].dataIndex].nd} days` },
      series: [{ type: 'bar', data: rows.map(r => ({ value: r.n, itemStyle: { color: css('--s1'), opacity: r.nd < full ? 0.45 : 1, ...barStyle() } })) }],
    });
    setIgnored('tPer', w.ign);
  },

  async yoy(alive) {
    const fis = state.cal === 'fis';
    const w = where('daily', { noPeriod: true, t: 'x' });
    const sql = fis
      ? `SELECT c.fy y, c.fw wk, sum(n)::DOUBLE n FROM cube_daily x JOIN calendar c ON c.d = x.d ${w.sql} GROUP BY 1,2 ORDER BY 1,2`
      : `SELECT year(x.d) y, least(week(x.d), 52) wk, sum(n)::DOUBLE n FROM cube_daily x ${w.sql} GROUP BY 1,2 ORDER BY 1,2`;
    const rows = await q(sql);
    if (!alive()) return;
    $('#tYoYSub').textContent = fis ? 'Fiscal weeks 1–52 per fiscal year. Weeks line up across years, so seasonality compares like for like.' : 'Calendar weeks 1–52 per year.';
    const el = $('#tYoYEl');
    if (!rows.length) return empty(el);
    const years = [...new Set(rows.map(r => r.y))];
    const cols = series();
    chart(el, {
      legend: { data: years.map(y => (fis ? 'FY' : '') + y) }, grid: { left: 8, right: 50, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: [...Array(52).keys()].map(i => i + 1), name: 'Week', nameLocation: 'middle', nameGap: 24, boundaryGap: false }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => v == null ? '–' : fmt.int(v) },
      series: years.map((y, i) => ({
        name: (fis ? 'FY' : '') + y, type: 'line', showSymbol: false, connectNulls: false,
        data: [...Array(52).keys()].map(k => rows.find(r => r.y === y && r.wk === k + 1)?.n ?? null),
        lineStyle: { width: 2, color: cols[i] }, itemStyle: { color: cols[i] },
        endLabel: { show: true, formatter: (fis ? 'FY' : '') + y, color: css('--text-2') },
      })),
    });
    setIgnored('tYoY', [...w.ign, 'period (shows all years)']);
  },

  async covid(alive) {
    const w = where('daily', { noPeriod: true, t: 'x', extra: 'c.fy IN (2019, 2020)' });
    const rows = await q(`SELECT c.fy y, c.fw wk, min(x.d)::VARCHAR s, sum(n)::DOUBLE n FROM cube_daily x JOIN calendar c ON c.d = x.d ${w.sql} GROUP BY 1,2 ORDER BY 1,2`);
    if (!alive()) return;
    const el = $('#tCovidEl');
    const a = rows.filter(r => r.y === 2019), b = rows.filter(r => r.y === 2020);
    if (!b.length) return empty(el);
    const data = b.map(r => { const p = a.find(x => x.wk === r.wk); return { wk: r.wk, s: r.s, n: r.n, p: p?.n, ch: p ? r.n / p.n - 1 : null }; }).filter(r => r.ch != null);
    const [c1] = series();
    chart(el, {
      legend: false, grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: data.map(r => r.s.slice(5)), name: 'Week starting (FY2020)', nameLocation: 'middle', nameGap: 24 }),
      yAxis: axis({ type: 'value', min: -1, max: 0.2, axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', formatter: p => { const r = data[p[0].dataIndex]; return `Week of ${r.s}<br>vs FY2019 W${r.wk}: <b>${fmt.dpct(r.ch)}</b><br>${fmt.int(r.n)} vs ${fmt.int(r.p)} trips`; } },
      series: [{ type: 'line', data: data.map(r => r.ch), showSymbol: false, lineStyle: { width: 2, color: c1 }, areaStyle: { color: c1, opacity: 0.08 },
        markLine: { symbol: 'none', label: { color: css('--text-2'), formatter: '{b}', position: 'insideEndTop' }, lineStyle: { color: css('--muted'), type: 'dashed' },
          data: [{ yAxis: 0, name: 'same as 2019' }, ...(data.findIndex(r => r.s >= '2020-03-16') >= 0 ? [{ xAxis: data.findIndex(r => r.s >= '2020-03-16'), name: 'NY PAUSE' }] : [])] } }],
    });
    setIgnored('tCovid', [...w.ign, 'period (always FY2020 vs FY2019)']);
  },

  async calendar(alive) {
    const yr = Math.floor(state.y1 / 100);
    const w = where('daily', { period: [yr * 100 + 1, yr * 100 + 12] });
    const rows = await q(`SELECT strftime(d, '%Y-%m-%d') d, sum(n)::DOUBLE n FROM cube_daily ${w.sql} GROUP BY 1 ORDER BY 1`);
    if (!alive()) return;
    $('#tCalSub').textContent = `Daily pickups across ${yr}, the last year of the selected period. Darker means busier.`;
    const el = $('#tCalEl');
    if (!rows.length) return empty(el);
    const max = Math.max(...rows.map(r => r.n));
    chart(el, {
      legend: false,
      visualMap: { min: 0, max, show: false, inRange: { color: seqRamp() } },
      tooltip: { formatter: p => `${p.data[0]}<br><b>${fmt.int(p.data[1])}</b> trips` },
      calendar: { range: String(yr), top: 40, left: 30, right: 10, bottom: 20, cellSize: ['auto', 'auto'], orient: 'horizontal',
        itemStyle: { borderColor: css('--surface'), borderWidth: 2, color: css('--surface-2') }, splitLine: { show: false },
        dayLabel: { color: css('--muted'), firstDay: 1, nameMap: 'en', fontSize: 10 }, monthLabel: { color: css('--muted'), fontSize: 10 }, yearLabel: { show: false } },
      series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: rows.map(r => [r.d, r.n]) }],
    });
    setIgnored('tCal', [...w.ign, 'period (whole calendar year)']);
  },
};
