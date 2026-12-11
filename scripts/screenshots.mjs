// Captures UI screenshots into docs/screenshots using a locally installed Chrome
// over the DevTools protocol (no extra dependencies). Requires `npm run dev`.
// Usage: CHROME_PATH=/path/to/chrome node scripts/screenshots.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.ACC_URL ?? 'http://127.0.0.1:5173';
const OUT = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const PORT = 9333;

const SHOTS = [
  { name: 'mission-control-desktop', hash: 'mission', w: 1440, h: 1100, mobile: false },
  { name: 'kanban-desktop', hash: 'board', w: 1920, h: 1080, mobile: false },
  { name: 'inbox-desktop', hash: 'inbox', w: 1440, h: 900, mobile: false },
  { name: 'history-desktop', hash: 'history', w: 1440, h: 900, mobile: false },
  { name: 'mission-control-light-desktop', hash: 'mission', w: 1440, h: 1100, mobile: false, theme: 'light' },
  { name: 'mission-control-phone', hash: 'mission', w: 390, h: 844, mobile: true, full: true },
  { name: 'kanban-phone', hash: 'board', w: 390, h: 844, mobile: true },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'acc-shots-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', 'about:blank'], { stdio: 'ignore' });

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch { await sleep(200); }
  }
  if (!target) throw new Error('Chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  for (const s of SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 2, mobile: s.mobile });
    await send('Page.navigate', { url: `${BASE}/#${s.hash}` });
    await sleep(800);
    await send('Runtime.evaluate', { expression: `localStorage.setItem('acc.theme', '${s.theme ?? 'dark'}'); localStorage.setItem('acc.mode', 'lively'); location.reload();` });
    await sleep(4500);
    let clip;
    if (s.full) {
      const r = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true });
      const h = Math.min(r.result.result.value, 3200);
      await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: h, deviceScaleFactor: 2, mobile: s.mobile });
      await sleep(600);
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', clip });
    writeFileSync(join(OUT, `${s.name}.png`), Buffer.from(shot.result.data, 'base64'));
    console.log('saved', s.name);
  }
  await send('Runtime.evaluate', { expression: "localStorage.setItem('acc.theme','dark')" });
  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
