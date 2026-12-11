// Captures UI screenshots into docs/screenshots using a locally installed Chrome
// over the DevTools protocol (no extra dependencies). Requires `npm run dev`.
// Usage: CHROME_PATH=/path/to/chrome node scripts/screenshots.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, BASE } from './cdp.mjs';

const OUT = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));

const SHOTS = [
  { name: 'mission-control-desktop', hash: 'mission', w: 1440, h: 1100, mobile: false },
  { name: 'kanban-desktop', hash: 'board', w: 1920, h: 1080, mobile: false },
  { name: 'inbox-desktop', hash: 'inbox', w: 1440, h: 900, mobile: false },
  { name: 'history-desktop', hash: 'history', w: 1440, h: 900, mobile: false },
  { name: 'mission-control-light-desktop', hash: 'mission', w: 1440, h: 1100, mobile: false, theme: 'light' },
  { name: 'mission-control-phone', hash: 'mission', w: 390, h: 844, mobile: true, full: true },
  { name: 'kanban-phone', hash: 'board', w: 390, h: 844, mobile: true },
];

mkdirSync(OUT, { recursive: true });
const { send, close } = await launch();
try {
  for (const s of SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 2, mobile: s.mobile });
    await send('Page.navigate', { url: `${BASE}/#${s.hash}` });
    await sleep(800);
    await send('Runtime.evaluate', { expression: `localStorage.setItem('acc.theme', '${s.theme ?? 'dark'}'); localStorage.setItem('acc.mode', 'lively'); location.reload();` });
    await sleep(4500);
    let clip;
    if (s.full) {
      const r = await send('Runtime.evaluate', { expression: 'document.documentElement.scrollHeight', returnByValue: true });
      const h = Math.min(r.result.value, 3200);
      await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: h, deviceScaleFactor: 2, mobile: s.mobile });
      await sleep(600);
    }
    const shot = await send('Page.captureScreenshot', { format: 'png', clip });
    writeFileSync(join(OUT, `${s.name}.png`), Buffer.from(shot.data, 'base64'));
    console.log('saved', s.name);
  }
  await send('Runtime.evaluate', { expression: "localStorage.setItem('acc.theme','dark')" });
} finally {
  await close();
}
