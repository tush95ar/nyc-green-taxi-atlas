// Page 7 — Data Quality & Methodology
import { q, SIZES } from '../db.js';
import { fmt, esc } from '../state.js';
import { card, $, table } from '../ui.js';
import { chart, axis, css, series, barStyle } from '../charts.js';

const CUBES = [
  ['cube_main', 'month × pickup zone × 3-hour band × weekday/weekend × payment × trip type', 'KPIs, maps, most charts'],
  ['cube_fin', 'month × pickup zone × payment × trip type, with every fare component', 'Finance waterfall, payment mix, congestion'],
  ['cube_dow', 'year × pickup zone × hour × day of week × payment × trip type', 'Heatmaps, hourly speed, hour animation'],
  ['cube_daily', 'date × pickup zone', 'Daily trend, fiscal views, YoY, COVID, calendar'],
  ['cube_od', 'year × pickup zone × drop-off zone × payment × trip type', 'Flows, drop-offs, net flow, corridors, matrix'],
  ['cube_mix', 'quarter × pickup zone × payment × trip type × vendor × rate code × store-and-forward × passengers', 'Service mix, rate codes, vendors'],
  ['cube_dist', 'year × borough × payment × trip type × histogram bin', 'Distance / duration / speed / tip distributions'],
  ['calendar', 'date → fiscal year, quarter, month, week (4-5-4)', 'Fiscal periods, exact fiscal filtering of daily panels'],
  ['weather', 'date → Central Park precipitation, snowfall, snow depth, high/low temperature (NOAA GHCN-Daily)', 'Rain, snow and temperature vs demand'],
];

export default {
  id: 'quality', title: 'Data Quality & Methodology', tables: ['cube_main', 'cube_fin', 'cube_dow', 'cube_daily', 'cube_od', 'cube_mix', 'cube_dist', 'calendar', 'weather'],
  async render(root, { META }) {
    const years = Object.keys(META.dq_by_year);
    const rules = META.rules;
    root.innerHTML = `
      <div class="page-head"><div><h1>Data Quality & Methodology</h1><p>How the ${fmt.n(META.total_raw, 2)} raw rows became ${fmt.n(META.total_clean, 2)} trips: every exclusion rule, null rates, schema drift, reconciliation checks and the data dictionary.</p></div></div>
      <div class="grid">
        ${card({ id: 'qFunnel', title: 'Raw vs clean rows by file', sub: 'Each excluded row counts under the first rule it fails.', cls: 'c6', body: '<div class="chart" id="qFunnelEl"></div>' })}
        ${card({ id: 'qRules', title: 'Exclusion rules', sub: 'Applied in this order in pipeline/build_data.py.', cls: 'c6', body: '<div id="qRulesEl"></div>' })}
        ${card({ id: 'qRecon', title: 'Reconciliation checks', sub: 'Run live in your browser: every cube should sum to the same clean trip count.', cls: 'c6', body: '<div id="qReconEl"><div class="skeleton" style="height:200px"></div></div>' })}
        ${card({ id: 'qNulls', title: 'Missing values by file', sub: 'Share of raw rows with no value in each field.', cls: 'c6', body: '<div id="qNullsEl"></div>' })}
        ${card({ id: 'qSchema', title: 'Schema differences between years', cls: 'c6', body: '<div id="qSchemaEl"></div>' })}
        ${card({ id: 'qMethod', title: 'Methodology & caveats', cls: 'c6', body: `<div class="prose">
          <p><b>Pipeline.</b> DuckDB reads all four CSVs (~2.8 GB) with fixed column types, then joins the TLC zone lookup and the 4-5-4 calendar. It applies the rules on the left and writes seven pre-aggregated Parquet cubes (~16 MB). The browser loads those cubes into DuckDB-WASM, and every number on this site is a live SQL query over them.</p>
          <p><b>Loading.</b> Each page fetches only the tables it uses, the first time you open it. The Overview needs about 6 MB; this page loads everything so it can reconcile the totals.</p>
          <p><b>Weather.</b> Daily NOAA GHCN-Daily observations for Central Park (station USW00094728), built by <span class="mono">pipeline/build_weather.py</span>. Weather effects compare each day with the median trips for the same weekday in the same month, so seasonality and weekly rhythm cancel out.</p>
          <p><b>Cube grain.</b> Each panel uses the smallest cube that has the dimensions it needs. When an active filter is not a column in that cube, the panel shows a <span class="note">not filtered by: …</span> badge, so nothing is silently wrong.</p>
          <p><b>Tips.</b> Cash tips aren't recorded, so tip % = card tips ÷ card fares.</p>
          <p><b>Unknown vendor.</b> About 0.94M rows (late 2019–2020) have no vendor, payment, rate code or trip type. They are kept as "Unknown" because their fares, times and zones are valid.</p>
          <p><b>Fiscal calendar.</b> The 4-5-4 calendar runs 5 Feb 2017 – 30 Jan 2021. In Fiscal mode the period filter selects fiscal months (Feb = fiscal month 1). Panels built on daily data filter on the exact 4-5-4 dates; panels built on monthly cubes use the matching calendar months and say so with a badge.</p>
          <p><b>Congestion surcharge.</b> The column first appears in the 2019 file and is treated as $0 for 2017–2018, before the charge existed.</p>
          <p><b>Maps.</b> The polygons are the official TLC taxi zones (the TopoJSON shipped with the data). Basemap tiles stream from Esri / OpenStreetMap. The congestion-zone outline is approximate: Manhattan zones whose centroid is south of 96th St.</p>
        </div>` })}
        ${card({ id: 'qCubes', title: 'Data cubes', cls: 'c12', body: '<div id="qCubesEl"></div>' })}
        ${card({ id: 'qDict', title: 'Data dictionary', sub: 'From data_dictionary.csv.', cls: 'c12', body: '<div id="qDictEl"></div>' })}
      </div>`;

    // Funnel
    const kept = years.map(y => META.dq_by_year[y].kept || 0);
    const raw = years.map(y => Object.values(META.dq_by_year[y]).reduce((a, b) => a + b, 0));
    const [c1, c2] = series();
    chart($('#qFunnelEl'), {
      legend: { data: ['Kept', 'Excluded'] }, grid: { left: 8, right: 16, top: 30, bottom: 8, containLabel: true },
      xAxis: axis({ type: 'category', data: years.map(y => `${y} file`) }),
      yAxis: axis({ type: 'value', axisLabel: { formatter: v => fmt.n(v, 0) } }),
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const i = p[0].dataIndex; return `${years[i]} file · ${fmt.int(raw[i])} raw rows<br>Kept: <b>${fmt.int(kept[i])}</b> (${fmt.pct(kept[i] / raw[i])})<br>Excluded: <b>${fmt.int(raw[i] - kept[i])}</b> (${fmt.pct(1 - kept[i] / raw[i])})`; } },
      series: [
        { name: 'Kept', type: 'bar', stack: 'r', itemStyle: { color: c1 }, data: kept },
        { name: 'Excluded', type: 'bar', stack: 'r', itemStyle: { color: c2, borderRadius: [4, 4, 0, 0] }, data: raw.map((r, i) => r - kept[i]), label: { show: true, position: 'top', color: css('--text-2'), formatter: p => fmt.pct(p.value / raw[p.dataIndex], 1) } },
      ],
    });

    // Rules table
    const ruleRows = rules.map(r => {
      const o = { label: r.label, sql: r.sql };
      let t = 0; years.forEach(y => { o['y' + y] = META.dq_by_year[y][r.key] || 0; t += o['y' + y]; });
      o.total = t; o.pct = t / META.total_raw; return o;
    });
    table($('#qRulesEl'), [
      { key: 'label', label: 'Rule' }, ...years.map(y => ({ key: 'y' + y, label: y, num: true, fmt: v => fmt.int(v) })),
      { key: 'total', label: 'Total', num: true, fmt: v => fmt.int(v) }, { key: 'pct', label: '% of raw', num: true, fmt: v => fmt.pct(v, 2) },
    ], ruleRows, { sort: 'total' });

    // Nulls
    const nf = ['VendorID', 'RatecodeID', 'passenger_count', 'payment_type', 'trip_type', 'store_and_fwd_flag', 'congestion_surcharge'];
    const nullRows = nf.map(f => { const o = { field: f }; META.nulls.forEach(r => { o['y' + r.year] = r[f] / r.n; }); return o; });
    table($('#qNullsEl'), [{ key: 'field', label: 'Field' }, ...META.nulls.map(r => ({ key: 'y' + r.year, label: String(r.year), num: true, fmt: v => v === 1 ? '100% (absent)' : fmt.pct(v, 2) }))], nullRows, { sort: 'field', dir: 1 });

    // Schema
    const all = [...new Set(Object.values(META.schema).flat())];
    const sy = Object.keys(META.schema);
    const schemaRows = all.map(c => { const o = { col: c }; sy.forEach(y => { o['y' + y] = META.schema[y].includes(c) ? '✓' : '—'; }); o.diff = sy.every(y => META.schema[y].includes(c)) ? 0 : 1; return o; });
    table($('#qSchemaEl'), [{ key: 'col', label: 'Column' }, ...sy.map(y => ({ key: 'y' + y, label: y })), { key: 'diff', label: 'Differs', fmt: v => v ? '<b style="color:var(--critical)">yes</b>' : '' }], schemaRows, { sort: 'diff' });

    // Cubes
    table($('#qCubesEl'), [{ key: 'name', label: 'Table', fmt: v => `<span class="mono">${v}</span>` }, { key: 'kb', label: 'Size', num: true, fmt: v => v == null ? '–' : v >= 1000 ? (v / 1000).toFixed(1) + ' MB' : v.toFixed(0) + ' kB' }, { key: 'grain', label: 'Grain', cls: 'desc-cell' }, { key: 'used', label: 'Powers', cls: 'desc-cell' }],
      CUBES.map(([name, grain, used]) => ({ name, grain, used, kb: SIZES[name] != null ? SIZES[name] / 1000 : null })), { sort: 'name', dir: 1 });

    // Dictionary
    table($('#qDictEl'), [{ key: 'field', label: 'Field', fmt: v => `<span class="mono">${esc(v)}</span>` }, { key: 'description', label: 'Description', cls: 'desc-cell' }], META.dictionary, { sort: 'field', dir: 1, search: true });

    // Live reconciliation
    const checks = await Promise.all(['cube_main', 'cube_fin', 'cube_dow', 'cube_daily', 'cube_od', 'cube_mix'].map(async t => {
      const [r] = await q(`SELECT sum(n)::DOUBLE n, count(*)::DOUBLE nrows FROM ${t}`); return { t, ...r };
    }));
    const [dist] = await q(`SELECT sum(n)::DOUBLE n FROM cube_dist WHERE k = 'dur'`);
    checks.push({ t: 'cube_dist (duration histogram)', n: dist.n, nrows: null });
    const [rv] = await q(`SELECT (SELECT sum(rev) FROM cube_main)::DOUBLE a, (SELECT sum(rev) FROM cube_fin)::DOUBLE b, (SELECT sum(rev) FROM cube_od)::DOUBLE c`);
    $('#qReconEl').innerHTML = `<div class="tbl-wrap"><table><thead><tr><th>Cube</th><th class="num">Rows</th><th class="num">Σ trips</th><th>Check</th></tr></thead><tbody>
      ${checks.map(c => `<tr><td class="mono">${c.t}</td><td class="num">${c.nrows == null ? '–' : fmt.int(c.nrows)}</td><td class="num">${fmt.int(c.n)}</td><td>${c.n === META.total_clean ? '<span style="color:var(--good)">✓ matches</span>' : `<span style="color:var(--critical)">✗ off by ${fmt.int(c.n - META.total_clean)}</span>`}</td></tr>`).join('')}
      <tr><td class="mono">revenue: main = fin = od</td><td class="num">–</td><td class="num">${fmt.usd(rv.a / 100, 2)}</td><td>${Math.max(Math.abs(rv.a - rv.b), Math.abs(rv.a - rv.c)) <= Math.max(100, rv.a * 1e-6) ? '<span style="color:var(--good)">✓ matches (within cent rounding)</span>' : `<span style="color:var(--critical)">✗ ${fmt.usd(rv.a / 100)} / ${fmt.usd(rv.b / 100)} / ${fmt.usd(rv.c / 100)}</span>`}</td></tr>
      </tbody></table></div><p class="sub" style="margin-top:8px">Clean total from the pipeline: <b>${fmt.int(META.total_clean)}</b> trips.</p>`;
  },
};
