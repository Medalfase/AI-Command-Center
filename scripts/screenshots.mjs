// Captures UI screenshots into docs/screenshots using a locally installed Chrome
// over the DevTools protocol (no extra dependencies). Requires `npm run dev`.
// Usage: CHROME_PATH=/path/to/chrome node scripts/screenshots.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep, BASE } from './cdp.mjs';

const OUT = process.env.SHOTS_DIR || fileURLToPath(new URL('../docs/screenshots/', import.meta.url));

const SHOTS = [
  { name: 'office-desktop', hash: 'mission', w: 1440, h: 1000, mobile: false },
  { name: 'office-light-desktop', hash: 'mission', w: 1440, h: 1000, mobile: false, theme: 'light' },
  { name: 'office-phone', hash: 'mission', w: 390, h: 844, mobile: true },
  { name: 'professional-mode-desktop', hash: 'mission', w: 1440, h: 1100, mobile: false, mode: 'professional' },
  { name: 'professional-mode-phone', hash: 'mission', w: 390, h: 844, mobile: true, full: true, mode: 'professional' },
  // Opens the dialog only; nothing is submitted, so the demo journal is untouched.
  { name: 'give-a-job-desktop', hash: 'mission', w: 1440, h: 900, mobile: false, js: "document.querySelector('.office-bot[data-bot=designer] .bot-hit').click(); setTimeout(() => document.querySelector('.give-job').click(), 300)" },
  { name: 'give-a-job-phone', hash: 'mission', w: 390, h: 844, mobile: true, js: "document.querySelector('.office-bot[data-bot=designer] .bot-hit').click(); setTimeout(() => document.querySelector('.give-job').click(), 300)" },
  // Knowledge screenshots are taken by `npm run check:ui` from made-up vaults, never real ones.
  { name: 'kanban-desktop', hash: 'board', w: 1440, h: 1000, mobile: false },
  { name: 'task-drawer-desktop', hash: 'board', w: 1440, h: 1100, mobile: false, js: "document.querySelector('.col-in_progress .card-hit, .col-planned .card-hit').click()" },
  { name: 'settings-desktop', hash: 'settings', w: 1440, h: 1400, mobile: false },
  { name: 'settings-phone', hash: 'settings', w: 390, h: 844, mobile: true },
  { name: 'usage-desktop', hash: 'usage', w: 1440, h: 1300, mobile: false },
  { name: 'usage-phone', hash: 'usage', w: 390, h: 844, mobile: true },
  { name: 'workplace-desktop', hash: 'workplace', w: 1440, h: 900, mobile: false },
  { name: 'workplace-phone', hash: 'workplace', w: 390, h: 844, mobile: true },
  { name: 'inbox-desktop', hash: 'inbox', w: 1440, h: 900, mobile: false },
  { name: 'history-desktop', hash: 'history', w: 1440, h: 900, mobile: false },
  { name: 'kanban-phone', hash: 'board', w: 390, h: 844, mobile: true },
];
// Optional filter: node scripts/screenshots.mjs office-desktop office-phone
const ONLY = process.argv.slice(2);

mkdirSync(OUT, { recursive: true });
const { send, close } = await launch();
try {
  for (const s of SHOTS.filter((x) => !ONLY.length || ONLY.includes(x.name))) {
    await send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: 2, mobile: s.mobile });
    await send('Page.navigate', { url: `${BASE}/${s.query ?? ''}#${s.hash}` });
    await sleep(800);
    await send('Runtime.evaluate', { expression: `localStorage.setItem('acc.theme', '${s.theme ?? 'dark'}'); localStorage.setItem('acc.mode', '${s.mode ?? 'lively'}'); location.reload();` });
    await sleep(4500);
    if (s.js) { await send('Runtime.evaluate', { expression: s.js }); await sleep(900); }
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
  await send('Runtime.evaluate', { expression: "localStorage.setItem('acc.theme','dark'); localStorage.setItem('acc.mode','lively')" });
} finally {
  await close();
}
