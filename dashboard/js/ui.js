// Small DOM helpers: cards, notes about ignored filters, sortable/exportable tables.
import { esc, hashFor } from './state.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Card markup. link = page id the title deep-links to (keeps filters). */
export function card({ id, title, sub = '', cls = 'c6', body = '', link, tools = '', lens = '' }) {
  const t = link ? `<a href="${hashFor({}, link)}" title="Open the ${link} page with these filters">${esc(title)} ↗</a>` : esc(title);
  return `<section class="card ${cls}" id="${id}" ${lens ? `data-lens="${lens}"` : ''} aria-labelledby="${id}-t">
    <div class="card-head"><div><h2 id="${id}-t">${t}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
    <div class="card-tools">${tools}<span class="ign" data-for="${id}"></span></div></div>
    ${body}
  </section>`;
}

/** Show which active filters a panel cannot honour. */
export function setIgnored(id, ign) {
  const el = document.querySelector(`.ign[data-for="${id}"]`);
  if (!el) return;
  const u = [...new Set(ign)];
  el.innerHTML = u.length ? `<span class="note" title="This panel's cube does not carry these dimensions, so these active filters are not applied here.">not filtered by: ${u.map(esc).join(', ')}</span>` : '';
}

/** Order cards by lens: data-lens="exec:1,ops:5" → CSS order. */
export function applyLens(lens) {
  $$('[data-lens]').forEach(el => {
    const m = Object.fromEntries(el.dataset.lens.split(',').map(p => p.split(':')));
    el.style.order = m[lens] ?? 50;
  });
}

/**
 * Sortable table with CSV export.
 * cols: [{key, label, num?, fmt?}] rows: objects. opts.onRow(row) click handler, opts.rowAttr(row) -> attrs.
 */
export function table(el, cols, rows, opts = {}) {
  let sortKey = opts.sort || cols[cols.length - 1].key, dir = opts.dir || -1;
  const filterBox = opts.search ? `<input type="search" placeholder="Search…" aria-label="Search table" class="tbl-search" style="margin-bottom:8px;width:220px">` : '';
  el.innerHTML = `${filterBox}<div class="tbl-wrap"><table><thead><tr>${cols.map(c => `<th class="${c.num ? 'num' : ''}" data-k="${c.key}" tabindex="0" scope="col">${esc(c.label)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>`;
  const tbody = el.querySelector('tbody');
  let term = '';
  function render() {
    let r = rows;
    if (term) r = r.filter(x => cols.some(c => String(x[c.key] ?? '').toLowerCase().includes(term)));
    r = [...r].sort((a, b) => {
      const va = a[sortKey], vb = b[sortKey];
      if (typeof va === 'number' || typeof vb === 'number') return ((va ?? -Infinity) - (vb ?? -Infinity)) * dir;
      return String(va ?? '').localeCompare(String(vb ?? '')) * dir;
    });
    const lim = opts.limit || 400;
    tbody.innerHTML = r.slice(0, lim).map(x => `<tr data-i="${rows.indexOf(x)}" ${opts.rowAttr ? opts.rowAttr(x) : ''}>${cols.map(c => `<td class="${c.num ? 'num' : ''} ${c.cls || ''}">${c.fmt ? c.fmt(x[c.key], x) : esc(x[c.key])}</td>`).join('')}</tr>`).join('')
      + (r.length > lim ? `<tr><td colspan="${cols.length}" style="color:var(--muted)">… ${r.length - lim} more rows (export CSV for all)</td></tr>` : '')
      + (!r.length ? `<tr><td colspan="${cols.length}" style="color:var(--muted)">No rows match.</td></tr>` : '');
    el.querySelectorAll('th').forEach(th => th.setAttribute('aria-sort', th.dataset.k === sortKey ? (dir > 0 ? 'ascending' : 'descending') : 'none'));
  }
  el.querySelectorAll('th').forEach(th => {
    const go = () => { if (sortKey === th.dataset.k) dir = -dir; else { sortKey = th.dataset.k; dir = -1; } render(); };
    th.addEventListener('click', go);
    th.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
  const s = el.querySelector('.tbl-search');
  if (s) s.addEventListener('input', () => { term = s.value.trim().toLowerCase(); render(); });
  if (opts.onRow) tbody.addEventListener('click', e => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    opts.onRow(rows[+tr.dataset.i]);
  });
  render();
  return { exportCSV: (name) => downloadCSV(name, cols, rows) };
}

export function downloadCSV(name, cols, rows) {
  const q = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.map(c => q(c.label)).join(','), ...rows.map(r => cols.map(c => q(r[c.key])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function skeleton(h = 300) { return `<div class="skeleton" style="height:${h}px"></div>`; }
