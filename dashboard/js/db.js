// DuckDB-WASM bootstrap + query helper. All dashboard numbers come from SQL over the Parquet cubes.
// Cubes load lazily: each page declares the tables it needs and only those are fetched.
import * as duckdb from 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.29.0/+esm';

let conn = null, db = null;

export const SIZES = {}; // table -> bytes fetched (shown on the Data Quality page)
const loading = new Map(); // table -> Promise

export async function initDB(onProgress = () => {}) {
  onProgress('Starting DuckDB-WASM…', 0.05);
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const workerUrl = URL.createObjectURL(new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(workerUrl);
  conn = await db.connect();
  return conn;
}

function loadTable(t) {
  if (!loading.has(t)) {
    const p = (async () => {
      const res = await fetch(`data/${t}.parquet`);
      if (!res.ok) throw new Error(`Could not load data/${t}.parquet (${res.status})`);
      const buf = new Uint8Array(await res.arrayBuffer());
      SIZES[t] = buf.byteLength;
      await db.registerFileBuffer(`${t}.parquet`, buf);
      await conn.query(`CREATE TABLE ${t} AS SELECT * FROM '${t}.parquet'`);
    })();
    p.catch(() => loading.delete(t));
    loading.set(t, p);
  }
  return loading.get(t);
}

/** Make sure the given tables are loaded. onProgress(msg, fraction) reports each table as it lands. */
export async function need(tables, onProgress) {
  const todo = tables.filter(t => !loading.has(t));
  let done = 0;
  if (todo.length) busy(+1);
  try {
    await Promise.all(tables.map(t => loadTable(t).then(() => {
      if (todo.includes(t)) { done++; onProgress && onProgress(`Loaded ${t.replace('cube_', '')} (${done}/${todo.length})`, done / todo.length); }
    })));
  } finally { if (todo.length) busy(-1); }
}
export const loaded = t => loading.has(t);

export async function registerZones(zones) {
  const values = zones.map(z => `(${z.id}, '${z.borough.replace(/'/g, "''")}', '${z.zone.replace(/'/g, "''")}', '${z.service_zone.replace(/'/g, "''")}', ${z.boro})`).join(',');
  await conn.query(`CREATE OR REPLACE TABLE zones(id SMALLINT, borough VARCHAR, zone VARCHAR, sz VARCHAR, boro TINYINT); INSERT INTO zones VALUES ${values}`);
}

// ---------- In-flight tracking (drives the "updating" state and the smoke test's ready signal) ----------
let inflight = 0;
const idleFns = new Set();
function busy(d) {
  inflight += d;
  document.documentElement.dataset.busy = inflight > 0 ? '1' : '0';
  if (inflight === 0) setTimeout(() => { if (inflight === 0) idleFns.forEach(fn => fn()); }, 0);
}
export const onIdle = fn => idleFns.add(fn);
export const isBusy = () => inflight > 0;

// Run SQL and return plain JS objects; BigInt → Number.
const cache = new Map();
export async function q(sql) {
  if (cache.has(sql)) return cache.get(sql);
  busy(+1);
  const p = conn.query(sql).then(tbl => tbl.toArray().map(r => {
    const o = r.toJSON();
    for (const k in o) if (typeof o[k] === 'bigint') o[k] = Number(o[k]);
    return o;
  }));
  cache.set(sql, p);
  if (cache.size > 600) cache.delete(cache.keys().next().value);
  try { return await p; } catch (e) { cache.delete(sql); console.error(sql); throw e; } finally { busy(-1); }
}
