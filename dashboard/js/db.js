// DuckDB-WASM bootstrap + query helper. All dashboard numbers come from SQL over the Parquet cubes.
import * as duckdb from 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.29.0/+esm';

let conn = null;

const TABLES = ['cube_main', 'cube_fin', 'cube_dow', 'cube_daily', 'cube_od', 'cube_mix', 'cube_dist', 'calendar'];

export async function initDB(onProgress = () => {}) {
  onProgress('Starting DuckDB-WASM…', 0.03);
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const workerUrl = URL.createObjectURL(new Blob([`importScripts("${bundle.mainWorker}");`], { type: 'text/javascript' }));
  const worker = new Worker(workerUrl);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(workerUrl);
  conn = await db.connect();

  let done = 0;
  await Promise.all(TABLES.map(async (t) => {
    const res = await fetch(`data/${t}.parquet`);
    if (!res.ok) throw new Error(`Could not load data/${t}.parquet (${res.status})`);
    const buf = new Uint8Array(await res.arrayBuffer());
    await db.registerFileBuffer(`${t}.parquet`, buf);
    await conn.query(`CREATE TABLE ${t} AS SELECT * FROM '${t}.parquet'`);
    done++;
    onProgress(`Loaded ${t.replace('cube_', '')} (${done}/${TABLES.length})`, 0.1 + 0.85 * done / TABLES.length);
  }));
  return conn;
}

export async function registerZones(zones) {
  const values = zones.map(z => `(${z.id}, '${z.borough.replace(/'/g, "''")}', '${z.zone.replace(/'/g, "''")}', '${z.service_zone.replace(/'/g, "''")}', ${z.boro})`).join(',');
  await conn.query(`CREATE OR REPLACE TABLE zones(id SMALLINT, borough VARCHAR, zone VARCHAR, sz VARCHAR, boro TINYINT); INSERT INTO zones VALUES ${values}`);
}

// Run SQL and return plain JS objects; BigInt → Number.
const cache = new Map();
export async function q(sql) {
  if (cache.has(sql)) return cache.get(sql);
  const p = conn.query(sql).then(tbl => tbl.toArray().map(r => {
    const o = r.toJSON();
    for (const k in o) {
      const v = o[k];
      if (typeof v === 'bigint') o[k] = Number(v);
      else if (v instanceof Date) o[k] = v;
    }
    return o;
  }));
  cache.set(sql, p);
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  try { return await p; } catch (e) { cache.delete(sql); console.error(sql); throw e; }
}
