// Refresh the README screenshots (or capture any view) with headless Chrome.
//   node tools/shoot.mjs                       → docs/overview.jpg, docs/geo.jpg, docs/time.jpg, docs/profile.jpg
//   node tools/shoot.mjs out/dir "time?boro=2" name [--dark] [--full] [--width=1440]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './cdp.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:8765/';
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flags = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? true]; }));
const SHOTS = args.length ? [[args[1], args[2] || 'shot']] : [
  ['overview', 'overview'], ['geo?zone=74&boro=1&metric=n', 'geo'], ['time', 'time'], ['overview?zone=74&boro=1&prof=74', 'profile'],
];
const outDir = args.length ? args[0] : 'docs';
mkdirSync(outDir, { recursive: true });

const width = +(flags.width || 1440);
const b = await launch({ width, height: 1000 });
for (const [route, name] of SHOTS) {
  await b.goto(`${BASE}#/${route}`);
  await b.evaluate(`localStorage.setItem('gta-theme', '${flags.dark ? 'dark' : 'light'}'); localStorage.setItem('gta-filters', 'open'); location.reload()`).catch(() => {});
  await b.ready();
  await new Promise(r => setTimeout(r, 1500)); // let map tiles finish
  if (flags.full) {
    const h = await b.evaluate('document.documentElement.scrollHeight');
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: Math.min(h, 6000), deviceScaleFactor: 1, mobile: false });
    await b.ready(); await new Promise(r => setTimeout(r, 1200));
  }
  writeFileSync(join(outDir, `${name}.jpg`), await b.screenshot());
  if (flags.full) await b.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  console.log('saved', join(outDir, `${name}.jpg`));
}
b.close();
