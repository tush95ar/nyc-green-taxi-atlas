// Page 3 — Time & Demand
import { q } from '../db.js';
import { state, setState, where, fmt, esc, DOW, MIN_YM, MAX_YM, toFiscal } from '../state.js';
import { card, setIgnored, $ } from '../ui.js';
import { chart, axis, css, series, empty, seqRamp, barStyle } from '../charts.js';
import { compareStrip, cmpOpts, cmpTarget, sideNames } from './common.js';

let gran = 'm';
const GRAN = { y: 'Year', q: 'Quarter', m: 'Month', w: 'Week' };

export default {
  id: 'time', title: 'Time & Demand', tables: ['cube_daily', 'calendar', 'cube_dow', 'weather'],
  async render(root) {
    root.innerHTML = `
      <div class="page-head"><div><h1>Time & Demand</h1><p>When riders travel: hour-of-week rhythm, daily trend, fiscal vs calendar periods, year-over-year change and the 2020 COVID shock. Use the Calendar / Fiscal toggle in the filter bar to switch period definitions.</p></div></div>
      <div class="grid">
        <div class="compare" id="cmp" style="display:none"></div>
        ${card({ id: 'tHeat', title: 'Hour × weekday demand', sub: 'Pickups by hour of day and day of week. Click a cell to filter to that 3-hour band and day type.', cls: 'c7', lens: 'exec:2,ops:1,fin:3,policy:2', body: '<div class="chart" id="tHeatEl" style="height:330px"></div>' })}
        ${card({ id: 'tHour', title: 'Hourly profile: weekdays vs weekends', sub: 'Share of each day type\'s trips by hour.', cls: 'c5', lens: 'exec:3,ops:2,fin:4,policy:3', body: '<div class="chart" id="tHourEl" style="height:330px"></div>' })}
        ${card({ id: 'tDaily', title: 'Daily trips with 7-day moving average', sub: '<span id="tDailySub"></span>', cls: 'c12', lens: 'exec:1,ops:3,fin:2,policy:1', body: '<div class="chart" id="tDailyEl" style="height:340px"></div>' })}
        ${card({ id: 'tPer', title: 'Trips by period', cls: 'c6', lens: 'exec:4,ops:5,fin:1,policy:5',
          tools: `<div class="seg" id="tGran">${Object.entries(GRAN).map(([k, v]) => `<button data-g="${k}">${v}</button>`).join('')}</div>`,
          sub: '<span id="tPerSub"></span>', body: '<div class="chart" id="tPerEl"></div>' })}
        ${card({ id: 'tYoY', title: 'Year-over-year by week', sub: '<span id="tYoYSub"></span>', cls: 'c6', lens: 'exec:5,ops:4,fin:5,policy:4', body: '<div class="chart" id="tYoYEl"></div>' })}
        ${card({ id: 'tExp', title: '2020: expected vs actual', sub: 'Expected = the 2017–2019 weekly seasonal pattern, scaled to the pre-COVID trend (trips were already falling each year). The band spans what each of those three years\' pattern would predict. Follows every filter except the period.', cls: 'c12', lens: 'exec:2,ops:6,fin:3,policy:2', body: '<div class="stat-row" id="tExpStats"></div><div class="chart" id="tExpEl" style="height:320px"></div>' })}
        ${card({ id: 'tWx', title: 'Rain, snow and demand', sub: '% change in trips vs a typical day (the median for the same weekday in the same month), grouped by Central Park weather. Days from March 2020 on are left out because COVID swamps the weather effect.', cls: 'c6', lens: 'exec:8,ops:8,fin:8,policy:8', body: '<div class="chart" id="tWxEl"></div>' })}
        ${card({ id: 'tTemp', title: 'Temperature and demand', sub: 'Same comparison, grouped by the day\'s high temperature. Same date range as the rain chart.', cls: 'c6', lens: 'exec:9,ops:9,fin:9,policy:9', body: '<div class="chart" id="tTempEl"></div>' })}
        ${card({ id: 'tCovid', title: '2020 COVID impact', sub: 'Weekly trips in 2020 vs the same fiscal week of 2019. NY "PAUSE" order took effect 22 Mar 2020.', cls: 'c12', lens: 'exec:6,ops:6,fin:6,policy:6', body: '<div class="chart" id="tCovidEl"></div>' })}
        ${card({ id: 'tCal', title: 'Daily calendar', sub: '<span id="tCalSub"></span>', cls: 'c12', lens: 'exec:7,ops:7,fin:7,policy:7', body: '<div class="chart" id="tCalEl" style="height:220px"></div>' })}
      </div>`;
    root.querySelectorAll('#tGran button').forEach(b => b.addEventListener('click', () => { gran = b.dataset.g; this.periods(() => true); }));
  },

  async update(root, { alive }) {
    compareStrip($('#cmp'), alive);
    this.heat(alive); this.hourProfile(alive); this.daily(alive); this.periods(alive); this.yoy(alive); this.covid(alive); this.calendar(alive);
    this.expected(alive); this.weather(alive);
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
    const o = cmpOpts();
    const w = where('dow', { noWk: true });
    const sql = wh => `SELECT (dow > 5) we, hr, sum(n)::DOUBLE n FROM cube_dow ${wh} GROUP BY 1,2 ORDER BY 2`;
    const [rows, rowsB] = await Promise.all([q(sql(w.sql)), o ? q(sql(where('dow', { ...o, noWk: true }).sql)) : null]);
    if (!alive()) return;
    const el = $('#tHourEl');
    if (!rows.length) return empty(el);
    const mk = (rs, we) => {
      const tot = rs.filter(r => r.we === we).reduce((s, r) => s + r.n, 0);
      return [...Array(24).keys()].map(h => { const r = rs.find(x => x.hr === h && x.we === we); return r && tot ? r.n / tot : 0; });
    };
    const [c1, c2] = series();
    const line = (name, data, color, dashed, end) => ({ name, type: 'line', data, showSymbol: false, lineStyle: { width: 2, color, type: dashed ? 'dashed' : 'solid' }, itemStyle: { color },
      endLabel: { show: !!end, formatter: end, color: css('--text-2') }, labelLayout: { moveOverlap: 'shiftY' } });
    let ser;
    if (rowsB) {
      const [nA, nB] = sideNames();
      // Two hues = the two sides; solid = weekdays, dashed = weekends.
      ser = [line(`${nA} · weekdays`, mk(rows, false), c1, false), line(`${nA} · weekends`, mk(rows, true), c1, true),
        line(`${nB} · weekdays`, mk(rowsB, false), c2, false), line(`${nB} · weekends`, mk(rowsB, true), c2, true)];
    } else ser = [line('Weekdays', mk(rows, false), c1, false, 'Weekdays'), line('Weekends', mk(rows, true), c2, false, 'Weekends')];
    chart(el, {
      legend: { data: ser.map(x => x.name), type: 'scroll' }, grid: { left: 8, right: rowsB ? 16 : 70, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', name: 'Hour', data: [...Array(24).keys()].map(h => String(h).padStart(2, '0')), boundaryGap: false }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.pct(v, 0) } }),
      tooltip: { trigger: 'axis', valueFormatter: v => fmt.pct(v) },
      series: ser,
    });
    setIgnored('tHour', w.ign);
  },

  async daily(alive) {
    const w = where('daily');
    const t = cmpTarget(), o = cmpOpts();
    const sql = wh => `SELECT strftime(d, '%Y-%m-%d') d, sum(n)::DOUBLE n FROM cube_daily ${wh} GROUP BY 1 ORDER BY 1`;
    const [rows, rowsB] = await Promise.all([q(sql(w.sql)), o ? q(sql(where('daily', o).sql)) : null]);
    if (!alive()) return;
    const el = $('#tDailyEl');
    if (!rows.length) return empty(el);
    const ma = rs => rs.map((r, i) => { const s = rs.slice(Math.max(0, i - 6), i + 1); return s.length < 7 ? null : s.reduce((a, b) => a + b.n, 0) / 7; });
    const [c1, c2] = series();
    const geoCmp = rowsB && t.kind !== 'p';
    let ser, yFmt = v => fmt.n(v, 0), tipFmt = v => v == null ? '–' : fmt.int(v);
    if (rowsB) {
      const [nA, nB] = sideNames();
      let a = ma(rows), b;
      if (geoCmp) {
        // Same dates; each side indexed to its own average day = 100 so both fit one axis.
        const m = Object.fromEntries(rowsB.map(r => [r.d, r]));
        const bAligned = rows.map(r => ({ d: r.d, n: m[r.d]?.n ?? 0 }));
        b = ma(bAligned);
        const idx = arr => { const v = arr.filter(x => x != null); const mean = v.reduce((s, x) => s + x, 0) / (v.length || 1); return arr.map(x => (x == null || !mean ? null : x / mean * 100)); };
        a = idx(a); b = idx(b);
        yFmt = v => v.toFixed(0); tipFmt = v => v == null ? '–' : v.toFixed(0) + ' (index)';
      } else b = ma(rowsB).slice(0, rows.length); // period compare: day 1 lines up with day 1
      ser = [
        { name: `${nA} · 7-day avg`, type: 'line', data: a, showSymbol: false, lineStyle: { width: 2, color: c1 }, itemStyle: { color: c1 } },
        { name: `${nB} · 7-day avg`, type: 'line', data: b, showSymbol: false, lineStyle: { width: 2, color: c2, type: 'dashed' }, itemStyle: { color: c2 } },
      ];
      $('#tDailySub').textContent = geoCmp ? 'Each line is indexed to its own average day = 100. Drag the slider, then release, to set the dashboard period.'
        : `Comparison period lined up day-for-day from its first day (${rowsB[0]?.d ?? '–'}). Drag the slider, then release, to set the dashboard period.`;
    } else {
      ser = [
        { name: 'Daily trips', type: 'line', data: rows.map(r => r.n), showSymbol: false, lineStyle: { width: 1, color: c1, opacity: 0.45 }, itemStyle: { color: c1 } },
        { name: '7-day average', type: 'line', data: ma(rows), showSymbol: false, lineStyle: { width: 2, color: c2 }, itemStyle: { color: c2 } },
      ];
      $('#tDailySub').textContent = 'Drag the slider below the chart, then release, to set the dashboard period.';
    }
    let tm = null;
    chart(el, {
      legend: { data: ser.map(x => x.name) }, grid: { left: 8, right: 16, top: 30, bottom: 50, containLabel: true },
      xAxis: axis({ type: 'category', name: 'Date', data: rows.map(r => r.d) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: yFmt } }),
      tooltip: { trigger: 'axis', valueFormatter: tipFmt },
      dataZoom: [{ type: 'slider', height: 20, bottom: 8, borderColor: css('--border'), fillerColor: 'rgba(42,120,214,.12)', textStyle: { color: css('--muted') } }, { type: 'inside' }],
      series: ser,
    }, {
      datazoom: () => {
        clearTimeout(tm);
        tm = setTimeout(() => {
          const c = window.echarts.getInstanceByDom(el); const o2 = c.getOption().dataZoom[0];
          const s0 = rows[o2.startValue ?? 0]?.d, e = rows[o2.endValue ?? rows.length - 1]?.d;
          if (!s0 || !e) return;
          const y0 = +s0.slice(0, 4) * 100 + +s0.slice(5, 7), y1 = +e.slice(0, 4) * 100 + +e.slice(5, 7);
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
    // Square cells: size the chart height from its width (53 week columns × 7 day rows).
    const cell = Math.max(8, Math.min(22, Math.floor((el.clientWidth - 44) / 53)));
    el.style.height = (cell * 7 + 64) + 'px';
    window.echarts.getInstanceByDom(el)?.resize();
    chart(el, {
      legend: false,
      visualMap: { min: 0, max, show: true, orient: 'horizontal', left: 'center', bottom: 0, itemHeight: 120, itemWidth: 10, calculable: false,
        text: [fmt.n(max), '0'], textStyle: { color: css('--muted'), fontSize: 10 }, inRange: { color: seqRamp() } },
      tooltip: { formatter: p => `${p.data[0]}<br><b>${fmt.int(p.data[1])}</b> trips` },
      calendar: { range: String(yr), top: 22, left: 34, right: 10, cellSize: [cell, cell], orient: 'horizontal',
        itemStyle: { borderColor: css('--surface'), borderWidth: 2, color: css('--surface-2') }, splitLine: { show: false },
        dayLabel: { color: css('--muted'), firstDay: 1, nameMap: 'en', fontSize: 10 }, monthLabel: { color: css('--muted'), fontSize: 10 }, yearLabel: { show: false } },
      series: [{ name: 'Trips', type: 'heatmap', coordinateSystem: 'calendar', data: rows.map(r => [r.d, r.n]) }],
    });
    setIgnored('tCal', [...w.ign, 'period (whole calendar year)']);
  },

  async expected(alive) {
    const w = where('daily', { noPeriod: true, t: 'x' });
    const rows = await q(`SELECT isoyear(x.d) y, least(week(x.d), 52) wk, min(x.d)::VARCHAR s, sum(n)::DOUBLE n, count(DISTINCT x.d) nd
      FROM cube_daily x ${w.sql} GROUP BY 1,2 HAVING count(DISTINCT x.d) >= ${state.wk === 'we' ? 2 : state.wk === 'wd' ? 4 : 5} ORDER BY 1,2`);
    if (!alive()) return;
    const el = $('#tExpEl');
    const by = {}; rows.forEach(r => { (by[r.y] ||= {})[r.wk] = r; });
    const base = [2017, 2018, 2019].filter(y => by[y] && Object.keys(by[y]).length >= 45);
    if (base.length < 2 || !by[2020]) { $('#tExpStats').innerHTML = ''; return empty(el, 'Not enough 2017–2019 history for these filters to build an expectation.'); }
    const mean = y => { const v = Object.values(by[y]).map(r => r.n); return v.reduce((s, x) => s + x, 0) / v.length; };
    // Log-linear trend of the annual weekly mean, projected one year ahead.
    const xs = base, ys = base.map(y => Math.log(mean(y)));
    const xb = xs.reduce((s, x) => s + x, 0) / xs.length, yb = ys.reduce((s, x) => s + x, 0) / ys.length;
    const slope = xs.reduce((s, x, i) => s + (x - xb) * (ys[i] - yb), 0) / xs.reduce((s, x) => s + (x - xb) ** 2, 0);
    const level2020 = Math.exp(yb + slope * (2020 - xb));
    const weeks = Object.values(by[2020]).sort((a, b) => a.wk - b.wk);
    const pts = weeks.map(r => {
      const idx = base.map(y => (by[y][r.wk] ? by[y][r.wk].n / mean(y) : null)).filter(v => v != null);
      if (!idx.length) return null;
      const e = idx.reduce((s, v) => s + v, 0) / idx.length * level2020;
      return { s: r.s, wk: r.wk, n: r.n, e, lo: Math.min(...idx) * level2020, hi: Math.max(...idx) * level2020 };
    }).filter(Boolean);
    const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
    const after = pts.filter(r => r.s >= '2020-03-16');
    const gap = sum(after, r => r.e - r.n);
    $('#tExpStats').innerHTML = `<div><b>${fmt.pct(Math.exp(slope) - 1)}</b><span>pre-COVID yearly trend (${base[0]}–${base[base.length - 1]})</span></div>
      <div><b>${fmt.n(sum(pts, r => r.e))}</b><span>expected trips in 2020</span></div>
      <div><b>${fmt.n(sum(pts, r => r.n))}</b><span>actual trips in 2020</span></div>
      <div><b>${fmt.n(gap)}</b><span>missing trips since 16 Mar (${fmt.pct(after.length ? gap / sum(after, r => r.e) : null)} of expected)</span></div>`;
    const [c1, c2] = series();
    const lo = pts.map(r => r.lo), band = pts.map(r => r.hi - r.lo);
    chart(el, {
      legend: { data: ['Actual 2020', 'Expected', 'Range of 2017–19 patterns'] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', name: 'Week starting', data: pts.map(r => r.s.slice(5)), boundaryGap: false }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', formatter: p => { const r = pts[p[0].dataIndex]; return `Week of ${r.s}<br>Actual: <b>${fmt.int(r.n)}</b><br>Expected: <b>${fmt.int(r.e)}</b> (${fmt.int(r.lo)}–${fmt.int(r.hi)})<br>Gap: <b>${fmt.dpct(r.n / r.e - 1)}</b>`; } },
      series: [
        { name: '_lo', type: 'line', stack: 'band', data: lo, symbol: 'none', lineStyle: { opacity: 0 }, silent: true },
        { name: 'Range of 2017–19 patterns', type: 'line', stack: 'band', data: band, symbol: 'none', lineStyle: { opacity: 0 }, areaStyle: { color: c2, opacity: 0.15 }, itemStyle: { color: c2 }, silent: true },
        { name: 'Expected', type: 'line', data: pts.map(r => r.e), showSymbol: false, lineStyle: { width: 2, color: c2, type: 'dashed' }, itemStyle: { color: c2 } },
        { name: 'Actual 2020', type: 'line', data: pts.map(r => r.n), showSymbol: false, lineStyle: { width: 2.5, color: c1 }, itemStyle: { color: c1 },
          markLine: { symbol: 'none', label: { color: css('--text-2'), formatter: '{b}', position: 'insideEndTop' }, lineStyle: { color: css('--muted'), type: 'dotted' },
            data: pts.findIndex(r => r.s >= '2020-03-16') >= 0 ? [{ xAxis: pts.findIndex(r => r.s >= '2020-03-16'), name: 'NY PAUSE' }] : [] } },
      ],
    });
    setIgnored('tExp', [...w.ign, 'period (always 2020 vs 2017–2019)']);
  },

  async weather(alive) {
    const w = where('daily', { t: 'x' });
    const sql = (bucket, order) => `WITH t AS (SELECT x.d, sum(n)::DOUBLE n FROM cube_daily x ${w.sql} GROUP BY 1),
      b AS (SELECT d, n, median(n) OVER (PARTITION BY year(d), month(d), isodow(d)) base FROM t)
      SELECT ${bucket} k, ${order} o, avg(n / base - 1) eff, count(*)::DOUBLE ndays, avg(prcp_mm) p, avg(tmax_c) tx
      FROM b JOIN weather wx ON wx.d = b.d WHERE b.d < DATE '2020-03-01' AND base > 0 GROUP BY 1, 2 ORDER BY 2`;
    const [rain, temp] = await Promise.all([
      q(sql(`CASE WHEN snow_mm >= 10 THEN 'Snowfall (1 cm+)' WHEN prcp_mm = 0 THEN 'Dry' WHEN prcp_mm < 5 THEN 'Light rain (<5 mm)' WHEN prcp_mm < 20 THEN 'Moderate rain (5–20 mm)' ELSE 'Heavy rain (20 mm+)' END`,
        `CASE WHEN snow_mm >= 10 THEN 5 WHEN prcp_mm = 0 THEN 1 WHEN prcp_mm < 5 THEN 2 WHEN prcp_mm < 20 THEN 3 ELSE 4 END`)),
      q(sql(`CASE WHEN tmax_c < 0 THEN 'below 0°C' WHEN tmax_c >= 32 THEN '32°C+' ELSE (floor(tmax_c / 4) * 4)::INT || '–' || (floor(tmax_c / 4) * 4 + 4)::INT || '°C' END`,
        `CASE WHEN tmax_c < 0 THEN -100 WHEN tmax_c >= 32 THEN 100 ELSE floor(tmax_c / 4) END`)),
    ]);
    if (!alive()) return;
    const draw = (el, rows, xName) => {
      if (!rows.length) return empty(el, 'No days before March 2020 in the selected period.');
      chart(el, {
        legend: false, grid: { left: 8, right: 16, top: 24, bottom: 30, containLabel: true },
        xAxis: axis({ type: 'category', name: xName, nameLocation: 'middle', nameGap: 40, data: rows.map(r => r.k.replace(' (', '\n(')), axisLabel: { interval: 0, fontSize: 10.5 } }),
        yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.dpct(v) } }),
        tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const r = rows[p[0].dataIndex]; return `${esc(r.k)}<br>Trips vs a typical day: <b>${fmt.dpct(r.eff)}</b><br>${fmt.int(r.ndays)} days · avg ${r.p.toFixed(1)} mm rain · high ${r.tx.toFixed(1)}°C`; } },
        series: [{ name: 'Trips vs typical day', type: 'bar', barWidth: '55%',
          label: { show: true, position: 'outside', color: css('--text-2'), fontSize: 10.5, formatter: p => `${fmt.dpct(p.value)}` },
          data: rows.map(r => ({ value: r.eff, itemStyle: { color: r.eff >= 0 ? css('--s1') : css('--s2'), borderRadius: r.eff >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4] } })) }],
      });
    };
    draw($('#tWxEl'), rain, 'Central Park weather that day');
    draw($('#tTempEl'), temp, 'Daily high temperature');
    setIgnored('tWx', w.ign); setIgnored('tTemp', w.ign);
  },
};
