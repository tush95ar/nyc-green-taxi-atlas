// Smoke test: load every page under a set of filter combinations in headless Chrome and fail on any
// JavaScript error, any panel left empty where data should exist, or any panel stuck "updating".
//   node tools/smoke.mjs [baseUrl]      (default http://localhost:8765/)
import { launch } from './cdp.mjs';

const BASE = (process.argv[2] || 'http://localhost:8765/').replace(/\/?$/, '/');
const ROUTES = [
  'overview', 'geo', 'time', 'finance', 'ops', 'mix', 'quality',
  'overview?y0=201901&y1=201912', 'overview?kc=prev&y0=201906&y1=201908', 'overview?kc=span',
  'geo?zone=74&boro=1', 'geo?metric=net', 'time?cal=fis&y0=201802&y1=201901', 'time?boro=2&wk=we',
  'finance?pay=1', 'ops?zone=7&boro=3', 'mix?tt=1', 'overview?hb0=2&hb1=3&wk=wd',
  // compare modes
  'overview?cmp=b2', 'time?zone=74&boro=1&cmp=z75', 'finance?y0=201901&y1=201912&cmp=p201801-201812', 'ops?cmp=b3',
  // zone profile drawer
  'overview?zone=74&boro=1&prof=74', 'geo?zone=82&boro=3&prof=82&cmp=b3',
];
// Panels that may legitimately be empty for a given filter (e.g. no airport trips in a zone).
const MAY_BE_EMPTY = new Set(['oAir', 'mCong']);

const b = await launch();
let failed = 0;
for (const r of ROUTES) {
  const t0 = Date.now();
  await b.goto(`${BASE}#/${r}`);
  await b.evaluate('location.reload()').catch(() => {});
  try {
    await b.ready();
    const res = await b.evaluate(`({
      errs: window.__errs || [],
      cards: document.querySelectorAll('#page .card').length,
      empty: [...document.querySelectorAll('#page .card .empty')].map(e => e.closest('.card').id),
      busy: [...document.querySelectorAll('#page .card.busy')].map(c => c.id),
      drawer: !document.getElementById('drawer').hidden,
      drawerEmpty: [...document.querySelectorAll('#drawer .empty')].length,
      kpi: document.querySelector('.kpi .val')?.textContent,
    })`);
    const empty = res.empty.filter(id => !MAY_BE_EMPTY.has(id));
    const wantDrawer = r.includes('prof=');
    const ok = !res.errs.length && !empty.length && !res.busy.length && res.cards > 0 && (!wantDrawer || (res.drawer && !res.drawerEmpty));
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.padEnd(58)} ${String(Date.now() - t0).padStart(5)}ms cards=${res.cards}` +
      (res.errs.length ? ` errors=${JSON.stringify(res.errs)}` : '') + (empty.length ? ` empty=${empty}` : '') +
      (res.busy.length ? ` stuck=${res.busy}` : '') + (wantDrawer && !res.drawer ? ' drawer-missing' : '') + (res.drawerEmpty ? ` drawerEmpty=${res.drawerEmpty}` : ''));
  } catch (e) { failed++; console.log(`FAIL ${r}  ${e.message}`); }
}
b.close();
console.log(failed ? `\n${failed} route(s) failed` : `\nAll ${ROUTES.length} routes passed`);
process.exit(failed ? 1 : 0);
