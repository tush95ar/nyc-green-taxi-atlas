// Minimal Chrome DevTools Protocol driver (Node 22+ built-in WebSocket, no npm packages).
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);

export async function launch({ width = 1440, height = 1000 } = {}) {
  const bin = CANDIDATES.find(p => existsSync(p));
  if (!bin) throw new Error('Chrome not found; set CHROME_PATH');
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(bin, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'gta-'))}`,
    `--window-size=${width},${height}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--no-sandbox',
    'about:blank',
  ], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 100; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find(t => t.type === 'page')) break; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  const page = targets.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return {
    send, evaluate,
    goto: url => send('Page.navigate', { url }),
    /** Wait until the app has booted and no query or table load is in flight for `quiet` ms. */
    async ready(timeout = 60000, quiet = 600) {
      const t0 = Date.now(); let idleSince = null;
      while (Date.now() - t0 < timeout) {
        const s = await evaluate(`({ booted: !document.getElementById('loader') && !!document.querySelector('#page .card'), busy: document.documentElement.dataset.busy })`).catch(() => ({}));
        if (s.booted && s.busy === '0') { idleSince ??= Date.now(); if (Date.now() - idleSince >= quiet) return true; } else idleSince = null;
        await new Promise(r => setTimeout(r, 150));
      }
      throw new Error('Timed out waiting for the dashboard to settle');
    },
    async screenshot() { return Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data, 'base64'); },
    close() { try { ws.close(); } catch (e) {} proc.kill(); },
  };
}
