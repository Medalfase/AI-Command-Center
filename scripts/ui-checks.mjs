// Automated UI checks against the running app (`npm run dev` first):
//   1. reduced motion: with prefers-reduced-motion emulated, no animation keeps running
//   2. keyboard-only: reach every screen, open a card, move it, approve, search, all without a mouse
//   3. accessibility: axe-core on every screen in dark and light themes
// Exits non-zero when a check fails. Usage: npm run check:ui
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { launch, sleep, BASE } from './cdp.mjs';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const results = { ranAt: new Date().toISOString(), reducedMotion: {}, keyboard: [], axe: {} };
let failed = false;
const check = (name, ok, detail = '') => {
  results.keyboard.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed = true;
};

const api = async (path, body) => (await fetch(`${BASE}${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)).json();

const b = await launch();
const { send, evaluate, key } = b;
const go = async (hash, { theme = 'dark', settle = 2500 } = {}) => {
  await send('Page.navigate', { url: `${BASE}/#${hash}` });
  await sleep(500);
  await evaluate(`localStorage.setItem('acc.theme','${theme}'); localStorage.setItem('acc.mode','lively'); location.reload()`);
  await sleep(settle);
};
const tab = (shift = false) => key('Tab', 'Tab', 9, shift ? 8 : 0);
const focused = () => evaluate(`(() => { const e = document.activeElement; return e ? (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 80) : '' })()`);
/** Press Tab until the focused element matches, return how many presses (or -1). */
const tabTo = async (pred, max = 80) => {
  for (let i = 1; i <= max; i++) { await tab(); if (await evaluate(`(() => { const e = document.activeElement; return !!e && (${pred})(e) })()`)) return i; }
  return -1;
};

try {
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // ------------------------------------------------------------ 1. reduced motion
  const running = `document.getAnimations().filter(a => a.playState === 'running').length`;
  await go('mission');
  const normal = await evaluate(running);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await go('mission');
  await sleep(1500);
  const reduced = await evaluate(running);
  const mq = await evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`);
  results.reducedMotion = { runningAnimationsNormal: normal, runningAnimationsReduced: reduced, mediaQueryMatched: mq };
  console.log(`reduced motion: ${normal} running animations normally, ${reduced} with reduce emulated`);
  if (!(mq && normal > 0 && reduced === 0)) { failed = true; console.log('✘ reduced motion check failed'); } else console.log('✔ animations stop under prefers-reduced-motion');
  await send('Emulation.setEmulatedMedia', { features: [] });

  // ------------------------------------------------------------ 2. keyboard-only
  await go('mission');
  const skip = await tabTo('e => e.matches(".skip-link")', 2);
  check('Skip link is the first Tab stop', skip === 1);
  for (const [hash, label] of [['board', 'Board'], ['inbox', 'Inbox'], ['history', 'History'], ['mission', 'Mission Control']]) {
    await go('mission', { settle: 1500 });
    const n = await tabTo(`e => e.matches('.sidebar a[href="#${hash}"]')`);
    if (n > 0) { await key('Enter', 'Enter', 13); await sleep(400); }
    check(`Reach ${label} by keyboard`, n > 0 && (await evaluate('location.hash')) === `#${hash}`, `${n} Tab presses`);
  }
  await go('mission', { settle: 1500 });
  check('Pause All reachable by keyboard', (await tabTo('e => e.classList.contains("pause-btn")')) > 0);

  // Board: open a card and move it without drag and drop. The simulation is paused
  // (a normal Founder action) so the engine cannot move the card during the check.
  const wasPaused = (await api('/api/state')).state.paused;
  if (!wasPaused) await api('/api/commands', { type: 'pause_all', reason: 'UI keyboard check' });
  const st = (await api('/api/state')).state;
  const TARGET = { backlog: 'Planned', planned: 'Backlog', in_progress: 'Planned' };
  const movable = st.taskOrder.map((id) => st.tasks[id]).find((t) => t.status in TARGET);
  if (!movable) check('Board: a backlog or planned task exists to move', false, 'none available right now');
  else {
    await go('board', { settle: 1500 });
    const n = await tabTo(`e => e.classList.contains('card-hit') && e.getAttribute('aria-label') === ${JSON.stringify('Open ' + movable.title)}`, 120);
    check('Board: reach a card by keyboard', n > 0, `${n} Tab presses`);
    await key('Enter', 'Enter', 13); await sleep(500);
    const dialog = await evaluate(`!!document.querySelector('[role=dialog]') && document.querySelector('[role=dialog]').contains(document.activeElement)`);
    check('Board: Enter opens the task with focus inside the dialog', dialog);
    const target = TARGET[movable.status];
    const m = await tabTo(`e => e.classList.contains('move-btn') && e.textContent.trim() === '${target}'`, 20);
    if (m > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
    const after = (await api('/api/state')).state.tasks[movable.id].status;
    check('Board: move a card with the keyboard only', m > 0 && after !== movable.status, `${movable.status} → ${after}`);
    await key('Escape', 'Escape', 27); await sleep(300);
    const back = await evaluate(`!document.querySelector('[role=dialog]') && document.activeElement?.classList.contains('card-hit')`);
    check('Board: Escape closes the dialog and returns focus to the card', back);
  }

  if (!wasPaused) await api('/api/commands', { type: 'resume_all' });

  // Inbox: approve with the keyboard.
  const pendingBefore = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length;
  await go('inbox', { settle: 1500 });
  if (!pendingBefore) check('Inbox: an approval is pending to test with', false, 'none pending right now');
  else {
    const n = await tabTo(`e => e.textContent.trim() === 'Approve'`);
    if (n > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
    const pendingAfter = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length;
    check('Inbox: approve with the keyboard', n > 0 && pendingAfter < pendingBefore, `${pendingBefore} → ${pendingAfter} pending`);
  }

  // History: search with the keyboard.
  await go('history', { settle: 1500 });
  const s = await tabTo(`e => e.tagName === 'INPUT'`);
  for (const ch of 'approval') await key(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
  await sleep(900);
  const rows = await evaluate(`[...document.querySelectorAll('.journal-row')].length`);
  check('History: search the journal by keyboard', s > 0 && rows > 0 && (await evaluate(`document.activeElement.value`)) === 'approval', `${rows} rows`);

  // Visible focus indicator on a focused control.
  await go('mission', { settle: 1500 });
  await tabTo('e => e.classList.contains("pause-btn")');
  const outline = await evaluate(`getComputedStyle(document.activeElement).outlineStyle`);
  check('Focused controls show a visible focus ring', outline !== 'none', outline);

  // ------------------------------------------------------------ 3. axe-core
  // Contrast is judged on settled UI: cards that arrive live fade in over 0.35 s, and axe
  // would otherwise measure them half-transparent. Reduced motion makes entry instant.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const views = ['mission', 'board', 'inbox', 'history'];
  for (const theme of ['dark', 'light']) {
    for (const v of views) {
      await go(v, { theme, settle: 2500 });
      await evaluate(AXE);
      const r = await evaluate(`axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(1, 2).join(' ')) })))`);
      results.axe[`${theme}/${v}`] = r;
      const serious = r.filter((x) => x.impact === 'serious' || x.impact === 'critical');
      if (serious.length) failed = true;
      console.log(`axe ${theme}/${v}: ${r.length} violations (${serious.length} serious/critical)${r.length ? ' — ' + r.map((x) => `${x.id}[${x.impact}]×${x.nodes}`).join(', ') : ''}`);
      for (const x of serious) for (const smp of x.sample) console.log(`    ${x.id}: ${smp}`);
    }
  }
} finally {
  await b.close();
}

const out = fileURLToPath(new URL('../docs/evidence/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(`${out}ui-checks.json`, JSON.stringify(results, null, 2));
console.log(failed ? '\nUI checks FAILED' : '\nAll UI checks passed');
process.exit(failed ? 1 : 0);
