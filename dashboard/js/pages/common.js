// Shared page pieces: compare strip, map metric picker, zone click semantics, compare-series helpers.
import { state, setState, ZONE, fmt, esc, cmpTarget, cmpOpts, cmpLabel, sideALabel, cmpZone } from '../state.js';
import { kpis, KPI_DEFS, METRICS, metricFor } from '../metrics.js';
import { css } from '../charts.js';

export function onZoneClick(id, ev) {
  if (ev && (ev.shiftKey || ev.metaKey || ev.altKey)) {
    if (id === state.zone) return;
    return setState({ cmp: state.cmp === 'z' + id ? null : 'z' + id });
  }
  if (state.zone === id) return setState({ zone: null, prof: null });
  // Selecting a zone also opens its profile drawer when one is already open.
  setState({ zone: id, boro: ZONE[id]?.boro ?? state.boro, prof: state.prof ? id : null });
}

/** Side-by-side KPIs: side A (current filters) vs side B (compare target). Hidden when not comparing. */
export async function compareStrip(el, alive) {
  if (!el) return;
  const o = cmpOpts();
  if (!o) { el.innerHTML = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  const [a, b] = await Promise.all([kpis(), kpis(o)]);
  if (!alive()) return;
  const cols = KPI_DEFS;
  const diff = (d) => {
    if (a[d.k] == null || b[d.k] == null || !a[d.k]) return '';
    const ch = d.k === 'tipPct' ? (b[d.k] - a[d.k]) * 100 : b[d.k] / a[d.k] - 1;
    return `<span class="cdiff">${d.k === 'tipPct' ? (ch >= 0 ? '+' : '') + ch.toFixed(1) + ' pts' : fmt.dpct(ch)}</span>`;
  };
  const cell = (r, d, i, extra = '') => `<div class="${i > 2 ? 'hide-sm' : ''}">${d.f(r[d.k])}${extra}</div>`;
  el.innerHTML = `<div class="h">Compare</div>${cols.map((d, i) => `<div class="h ${i > 2 ? 'hide-sm' : ''}">${d.label}</div>`).join('')}
    <div class="rowlbl"><span class="dot" style="background:${css('--s1')}"></span>${esc(sideALabel())}</div>${cols.map((d, i) => cell(a, d, i)).join('')}
    <div class="rowlbl"><span class="dot" style="background:${css('--s2')}"></span>${esc(cmpLabel())}</div>${cols.map((d, i) => cell(b, d, i, diff(d))).join('')}`;
}

/** Series names for compare overlays. */
export const sideNames = () => [sideALabel(), cmpLabel()];
export { cmpOpts, cmpTarget, cmpZone };

export function metricPicker(id, current) {
  return `<select id="${id}" aria-label="Map metric">${Object.entries(METRICS).map(([k, m]) => `<option value="${k}" ${k === current ? 'selected' : ''}>${m.label}</option>`).join('')}</select>`;
}
export function wireMetricPicker(id) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('change', () => setState({ metric: el.value }));
}
export { metricFor, fmt };
