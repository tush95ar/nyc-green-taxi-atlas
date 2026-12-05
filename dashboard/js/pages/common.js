// Shared page pieces: compare strip, map metric picker, zone click semantics.
import { state, setState, ZONE, fmt, esc, geoLabel } from '../state.js';
import { kpis, KPI_DEFS, METRICS, metricFor } from '../metrics.js';
import { css } from '../charts.js';

export function onZoneClick(id, ev) {
  if (ev && (ev.shiftKey || ev.metaKey || ev.altKey)) {
    if (id === state.zone) return;
    return setState({ cz: state.cz === id ? null : id });
  }
  if (state.zone === id) return setState({ zone: null });
  setState({ zone: id, boro: ZONE[id]?.boro ?? state.boro });
}

/** Side-by-side KPIs: current geography vs the compare zone. Renders nothing when no compare zone. */
export async function compareStrip(el, alive) {
  if (!el) return;
  if (!state.cz) { el.innerHTML = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  const [a, b] = await Promise.all([kpis(), kpis({ zoneOverride: state.cz })]);
  if (!alive()) return;
  const cols = KPI_DEFS;
  const cell = (r, d, i) => `<div class="${i > 2 ? 'hide-sm' : ''}">${d.f(r[d.k])}</div>`;
  el.innerHTML = `<div class="h">Compare</div>${cols.map((d, i) => `<div class="h ${i > 2 ? 'hide-sm' : ''}">${d.label}</div>`).join('')}
    <div class="rowlbl"><span class="dot" style="background:${css('--s1')}"></span>${esc(geoLabel())}</div>${cols.map((d, i) => cell(a, d, i)).join('')}
    <div class="rowlbl"><span class="dot" style="background:${css('--s2')}"></span>${esc(ZONE[state.cz]?.zone)}</div>${cols.map((d, i) => cell(b, d, i)).join('')}`;
}

export function metricPicker(id, current) {
  return `<select id="${id}" aria-label="Map metric">${Object.entries(METRICS).map(([k, m]) => `<option value="${k}" ${k === current ? 'selected' : ''}>${m.label}</option>`).join('')}</select>`;
}
export function wireMetricPicker(id) {
  const el = document.getElementById(id);
  if (el) el.addEventListener('change', () => setState({ metric: el.value }));
}
export { metricFor, fmt };
