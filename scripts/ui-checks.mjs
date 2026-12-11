// Automated UI checks. They never touch the demo journal: the script builds the client,
// starts its own server on a throwaway journal in a temp folder, and that server records
// every command as "automated-check", never as the Founder. Checks:
//   1. reduced motion: with prefers-reduced-motion emulated, no animation keeps running
//   2. keyboard-only: reach every screen, every office bot/room/door, open a card, move it, approve, search
//      (plus: Pause All freezes the office)
//   3. accessibility: axe-core on every screen in dark and light themes
// Exits non-zero when a check fails. Usage: npm run check:ui (no dev server needed)
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';
import { makeVault, makeNotesVault } from '../packages/server/test/vault-fixture.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore' });
const dataDir = mkdtempSync(join(tmpdir(), 'acc-check-'));
// The Knowledge screen reads a made-up vault, never a real one.
const vault = makeVault();
const notesVault = makeNotesVault();
const leakyVault = makeNotesVault({ secret: 'key' });
const fixtureDirs = [join(vault.root, '..'), join(notesVault.root, '..'), join(leakyVault.root, '..')];
writeFileSync(join(dataDir, 'sources.json'), JSON.stringify([
  { id: 'fixture-mci', name: 'Music Central (made-up fixture)', kind: 'mci', path: vault.root, access: 'read', officialBranch: 'main' },
  { id: 'fixture-notes', name: 'Ideas vault (made-up fixture)', kind: 'notes', path: notesVault.root, access: 'read', officialBranch: 'main' },
  { id: 'fixture-nested', name: 'Nested vault (made-up fixture)', kind: 'notes', path: notesVault.nested, access: 'read', officialBranch: 'main' },
  { id: 'fixture-leaky', name: 'Leaky vault (made-up fixture)', kind: 'notes', path: leakyVault.root, access: 'read', officialBranch: 'main' },
]));
const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'packages/server/src/main.ts'], {
  cwd: ROOT, stdio: 'ignore',
  env: { ...process.env, ACC_DB: join(dataDir, 'journal.db'), PORT: String(PORT), ACC_COMMAND_ACTOR: 'automated-check', ACC_TICK_MS: '250', ACC_STALL_MS: '3000', ACC_STALL_CHANCE: '0.02', ACC_STALL_FOR_MS: '6000', ACC_KNOWLEDGE_CONFIG: join(dataDir, 'sources.json'), ACC_GITHUB: 'fixture' },
});
const stopServer = () => { server.kill(); rmSync(dataDir, { recursive: true, force: true }); for (const d of fixtureDirs) rmSync(d, { recursive: true, force: true }); };
for (let i = 0; i < 50; i++) { try { await fetch(`${BASE}/api/state`); break; } catch { await sleep(200); } }

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const results = { ranAt: new Date().toISOString(), journal: 'throwaway (temp folder, deleted after the run)', commandActor: 'automated-check', reducedMotion: {}, keyboard: [], axe: {} };
let failed = false;
const check = (name, ok, detail = '') => {
  results.keyboard.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed = true;
};

const api = async (path, body) => (await fetch(`${BASE}${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)).json();

const b = await launch();
const { send, evaluate, key } = b;
const go = async (hash, { theme = 'dark', settle = 2500, mode = 'lively' } = {}) => {
  await send('Page.navigate', { url: `${BASE}/#${hash}` });
  await sleep(500);
  await evaluate(`localStorage.setItem('acc.theme','${theme}'); localStorage.setItem('acc.mode','${mode}'); location.reload()`);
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
  // "Running" = a visible animation: longer than 1 ms or looping. Under reduced motion, CSS
  // shortens every animation to 0.001 ms once, so a just-arrived card can't count as motion.
  const running = `document.getAnimations().filter(a => { const t = a.effect?.getComputedTiming?.(); return a.playState === 'running' && t && (t.iterations === Infinity || t.duration > 1); }).length`;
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
  for (const [hash, label] of [['board', 'Board'], ['inbox', 'Inbox'], ['workplace', 'Workplace'], ['history', 'History'], ['knowledge', 'Knowledge'], ['github', 'GitHub'], ['usage', 'Usage & Operations'], ['settings', 'Settings'], ['mission', 'Mission Control']]) {
    await go('mission', { settle: 1500 });
    const n = await tabTo(`e => e.matches('.sidebar a[href="#${hash}"]')`);
    if (n > 0) { await key('Enter', 'Enter', 13); await sleep(400); }
    check(`Reach ${label} by keyboard`, n > 0 && (await evaluate('location.hash')) === `#${hash}`, `${n} Tab presses`);
  }
  await go('mission', { settle: 1500 });
  check('Pause All reachable by keyboard', (await tabTo('e => e.classList.contains("pause-btn")')) > 0);

  // Virtual office: every bot and the Founder's door are real buttons.
  await go('mission', { settle: 2000 });
  const botCount = await evaluate(`document.querySelectorAll('.office-bot').length`);
  const agentCount = (await api('/api/state')).state.agentOrder.length;
  check('Office: one bot per registered agent', botCount === agentCount && botCount > 0, `${botCount} bots, ${agentCount} agents`);
  // Real names first: every name tag starts with the real AI's name (nickname second).
  const roster = (await api('/api/state')).state;
  const tags = await evaluate(`JSON.stringify(Object.fromEntries([...document.querySelectorAll('.office-bot')].map(b => [b.dataset.bot, b.querySelector('.nametag').textContent])))`).then(JSON.parse);
  const named = roster.agentOrder.every((id) => { const a = roster.agents[id]; return tags[id]?.startsWith(a.realName ?? a.name) && tags[id].includes(a.name); });
  check('Office: name tags show the real AI name first, nickname second', named, roster.agentOrder.map((id) => tags[id]).join(' / '));
  const nb = await tabTo(`e => e.classList.contains('bot-hit')`);
  const botName = nb > 0 ? await evaluate(`document.activeElement.getAttribute('aria-label').split(',')[0]`) : '';
  if (nb > 0) { await key('Enter', 'Enter', 13); await sleep(400); }
  const panel = await evaluate(`document.querySelector('.office-side h3')?.dataset.agent ?? ''`);
  check('Office: open a bot\'s panel with the keyboard', nb > 0 && panel === botName, `${nb} Tab presses, panel shows "${panel}"`);
  const nr = await tabTo(`e => e.classList.contains('room-sign')`);
  if (nr > 0) { await key('Enter', 'Enter', 13); await sleep(300); }
  check('Office: rooms are reachable by keyboard', nr > 0 && (await evaluate(`!!document.querySelector('.room-sign[aria-pressed="true"]')`)));
  // Stall detection: the check server makes a simulated agent go quiet now and then; the watchdog
  // must notice and the office must show that bot stalled at the help desk.
  let stalledBot = null;
  for (let i = 0; i < 120 && !stalledBot; i++) {
    // Agents stop starting work once the open approvals reach the cap, and an agent with no work
    // cannot stall. Clear the simulated requests now and then so the team keeps working.
    if (i % 16 === 0) await api('/api/commands', { type: 'reject_simulated_approvals', note: 'UI check: keep the team working so a stall can be seen' });
    stalledBot = await evaluate(`(() => { const b = document.querySelector('.office-bot[data-activity="stalled"]'); return b ? { zone: b.dataset.zone, label: b.querySelector('.bot-hit').getAttribute('aria-label') } : null })()`);
    if (!stalledBot) await sleep(500);
  }
  const healthEv = (await api('/api/events?q=agent.health&limit=20')).events.filter((e) => e.type === 'agent.health');
  check('Office: the watchdog notices a stalled agent and it waits at the help desk', !!stalledBot && stalledBot.zone === 'blocked' && /Stalled/.test(stalledBot.label) && healthEv.some((e) => e.payload.status === 'stalled' && e.actor === 'system'), stalledBot?.label ?? 'none seen in 60 s');
  const nd = await tabTo(`e => e.classList.contains('founder-door')`);
  if (nd > 0) { await key('Enter', 'Enter', 13); await sleep(400); }
  check("Office: the Founder's door opens the Inbox", nd > 0 && (await evaluate('location.hash')) === '#inbox');

  // Pause All freezes every bot where it stands, mid-walk included.
  await go('mission', { settle: 1500 });
  await api('/api/commands', { type: 'pause_all', reason: 'UI office freeze check' });
  await sleep(600);
  const pos = `JSON.stringify([...document.querySelectorAll('.office-bot')].map(b => getComputedStyle(b).transform))`;
  const p1 = await evaluate(pos); await sleep(2000); const p2 = await evaluate(pos);
  const moving = await evaluate(`document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('.office')).length`);
  check('Office: Pause All freezes the bots', p1 === p2 && moving === 0, `${moving} office animations running while paused`);
  await api('/api/commands', { type: 'resume_all' });

  // Give a job from the office, keyboard only: bot → panel → "Give … a job" → type a title → Create.
  await go('mission', { settle: 1500 });
  const jb = await tabTo(`e => e.classList.contains('bot-hit') && e.closest('.office-bot').dataset.bot === 'designer'`);
  if (jb > 0) { await key('Enter', 'Enter', 13); await sleep(400); }
  const gj = await tabTo(`e => e.classList.contains('give-job')`, 30);
  if (gj > 0) { await key('Enter', 'Enter', 13); await sleep(500); }
  const dlg = await evaluate(`document.querySelector('[role=dialog]')?.getAttribute('aria-labelledby') === 'new-task-title' && document.activeElement?.tagName === 'INPUT'`);
  const jobTitle = 'Keyboard job check';
  for (const ch of jobTitle) await key(ch, ch === ' ' ? 'Space' : `Key${ch.toUpperCase()}`, ch === ' ' ? 32 : ch.toUpperCase().charCodeAt(0));
  const cr = await tabTo(`e => e.type === 'submit'`, 20);
  if (cr > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
  const made = Object.values((await api('/api/state')).state.tasks).find((t) => t.title === jobTitle);
  check('Office: give a bot a job with the keyboard (New task dialog, assignee preset)', dlg && !!made && made.assignee === 'designer', made ? `${made.id} → ${made.assignee}, ${made.status}` : 'no task created');
  const jobEvents = (await api(`/api/events?q=${encodeURIComponent(jobTitle)}&limit=20`)).events.filter((e) => e.type === 'task.created');
  check('New task is journaled as the check harness (the Founder in real use), source live', jobEvents.length === 1 && jobEvents[0].actor === 'automated-check' && jobEvents[0].source === 'live');

  // Assign refuses an agent that can't do the work, with the reason shown, and accepts one that can.
  await api('/api/commands', { type: 'pause_all', reason: 'UI assign check' });
  const r1 = await api('/api/commands', { type: 'create_task', projectId: 'command-center', title: 'Assign check', kind: 'research', priority: 'normal' });
  const st2 = (await api('/api/state')).state;
  const at = Object.values(st2.tasks).find((t) => t.title === 'Assign check');
  await go('board', { settle: 1500 });
  const oc = at ? await tabTo(`e => e.classList.contains('card-hit') && e.dataset.task === '${at.id}'`, 150) : -1;
  if (oc > 0) { await key('Enter', 'Enter', 13); await sleep(500); }
  const sel = await tabTo(`e => e.tagName === 'SELECT' && e.getAttribute('aria-label') === 'Assign to'`, 20);
  // Pick options by typing their first letter (works on a closed <select> on every platform):
  // "P" = Prism (design/code: can't take research), then "G" = Gemini (research: can).
  let reason = '', okAgent = '';
  if (sel > 0) {
    await key('P', 'KeyP', 80); await sleep(250);
    const why = await evaluate(`document.getElementById('assign-why').textContent`);
    const disabled = await evaluate(`document.querySelector('.assign-btn').disabled`);
    if (/can’t take/.test(why) && disabled) reason = why;
    await sleep(1200); // let the type-ahead buffer reset
    await key('G', 'KeyG', 71); await sleep(250);
    const v = await evaluate(`document.activeElement.value`);
    if (v && !(await evaluate(`document.querySelector('.assign-btn').disabled`))) okAgent = v;
  }
  check('Assign: an agent that can’t do the work is refused with a reason', r1.ok && !!reason, reason || `no reason shown (create ${r1.ok}, card ${oc}, select ${sel})`);
  let assigned = false;
  if (okAgent) {
    const ab = await tabTo(`e => e.classList.contains('assign-btn')`, 5);
    if (ab > 0) { await key('Enter', 'Enter', 13); await sleep(700); }
    assigned = (await api('/api/state')).state.tasks[at.id].assignee === okAgent;
  }
  check('Assign: give a task to a capable agent with the keyboard', assigned, okAgent ? `→ ${okAgent}` : 'no capable agent reached');
  await key('Escape', 'Escape', 27); await sleep(200);
  await api('/api/commands', { type: 'resume_all' });

  // Knowledge: read-only, honest about freshness, never shows var/ or files outside the vault.
  await go('knowledge', { settle: 1500 });
  const kn = await evaluate(`JSON.stringify({ warn: document.querySelector('.ks-warning')?.textContent ?? '', cards: document.querySelectorAll('.ks-project').length, ro: !!document.querySelector('.tag-readonly'), text: document.body.innerText })`).then(JSON.parse);
  check('Knowledge: warns that the copy is behind main and not on the vault branch', /not current/.test(kn.warn) && /not on the vault’s branch “main”/.test(kn.warn) && /newer commit/.test(kn.warn), kn.warn.slice(0, 90));
  check('Knowledge: shows the project cards, marked read-only, with nothing from var/ or outside', kn.cards === 3 && kn.ro && !/MUST NOT BE READ|SECRET OUTSIDE/.test(kn.text), `${kn.cards} cards`);
  const kr = await tabTo(`e => e.classList.contains('ks-refresh')`, 40);
  check('Knowledge: "Read again" reachable by keyboard', kr > 0);
  const panels = await evaluate(`JSON.stringify([...document.querySelectorAll('.ks')].map(p => ({ h: p.querySelector('h2').textContent, notes: p.querySelectorAll('.ks-notes li').length, stopped: !!p.querySelector('.ks-stop'), text: p.innerText })))`).then(JSON.parse);
  check('Knowledge: each vault is its own panel, Music Central first', panels.length === 4 && /Music Central/.test(panels[0].h), panels.map((p) => p.h).join(' / '));
  const leaky = panels.find((p) => /Leaky/.test(p.h));
  check('Knowledge: a vault with a secret-looking note is stopped and shows no notes', !!leaky && leaky.stopped && leaky.notes === 0 && !/sk-ant/.test(leaky.text));
  const ideas = panels.find((p) => /Ideas/.test(p.h));
  check('Knowledge: the nested vault is listed once', !!ideas && !/Inner note/.test(ideas.text) && /nested-vault/.test(ideas.text) && /Inner note/.test(panels.find((p) => /Nested/.test(p.h)).text));
  // Revoke the Ideas vault with the keyboard, then connect it again.
  const rv = await tabTo(`e => e.classList.contains('ks-revoke') && e.closest('.ks').querySelector('h2').textContent.includes('Ideas')`, 80);
  if (rv > 0) { await key('Enter', 'Enter', 13); await sleep(900); }
  const afterRevoke = await evaluate(`[...document.querySelectorAll('.ks')].find(p => p.querySelector('h2').textContent.includes('Ideas'))?.innerText ?? ''`);
  const kev = (await api('/api/events?q=knowledge.access&limit=20')).events.filter((e) => e.type === 'knowledge.access');
  check('Knowledge: revoke a vault by keyboard; it is journaled and its notes disappear', rv > 0 && /Not connected/i.test(afterRevoke) && !/Chord ideas/.test(afterRevoke) && kev.length === 1 && kev[0].actor === 'automated-check', `${kev.length} access events`);
  const cn = await tabTo(`e => e.classList.contains('ks-connect') && e.closest('.ks').querySelector('h2').textContent.includes('Ideas')`, 80);
  if (cn > 0) { await key('Enter', 'Enter', 13); await sleep(1200); }
  check('Knowledge: connect it again by keyboard', cn > 0 && /Chord ideas/.test(await evaluate(`document.body.innerText`)));

  // Screenshots of the Knowledge screen come from these made-up vaults only.
  const shotsDir = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
  for (const [name, w, h, mobile] of [['knowledge-desktop', 1440, 1400, false], ['knowledge-phone', 390, 844, true]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
    await go('knowledge', { settle: 1500 });
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // GitHub: read-only, made-up repositories only (ACC_GITHUB=fixture). Connect one by keyboard,
  // see it LIVE in Projects, revoke it again. Every event is recorded as an automated check.
  await go('github', { settle: 1500 });
  const ghText = await evaluate('document.body.innerText');
  check('GitHub: lists the repositories as a preview, marked read-only, none connected', /READ-ONLY/.test(ghText) && /No repository is connected yet/.test(ghText) && (await evaluate(`document.querySelectorAll('.gh-row').length`)) === 5);
  const gc = await tabTo(`e => e.classList.contains('gh-connect') && e.getAttribute('aria-label').includes('command-center-demo')`, 80);
  if (gc > 0) { await key('Enter', 'Enter', 13); await sleep(1500); }
  const ghCard = await evaluate(`document.querySelector('.gh-card')?.innerText ?? ''`);
  check('GitHub: connect a repository by keyboard; its real status shows, marked LIVE', gc > 0 && /LIVE/.test(ghCard) && /Checks passing/.test(ghCard) && /Add read-only GitHub panel/.test(ghCard), ghCard.slice(0, 60).replace(/\n/g, ' '));
  const gc2 = await tabTo(`e => e.classList.contains('gh-connect') && e.getAttribute('aria-label').includes('beat-lab')`, 80);
  if (gc2 > 0) { await key('Enter', 'Enter', 13); await sleep(1500); }
  await go('mission', { settle: 2000, mode: 'professional' });
  const projText = await evaluate(`document.querySelector('[aria-label=Projects]')?.innerText ?? ''`);
  check('Projects: connected repositories show LIVE with their status, apart from the simulated demo projects', /LIVE/.test(projText) && /command-center-demo/.test(projText) && /Checks failing/.test(projText) && /SIMULATED/.test(projText));
  const shotsDir0 = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
  for (const [name, hash, w, h, mobile, mode] of [['github-desktop', 'github', 1440, 1200, false, 'lively'], ['github-phone', 'github', 390, 844, true, 'lively'], ['projects-live-desktop', 'mission', 1440, 1100, false, 'professional']]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
    await go(hash, { settle: 2000, mode });
    if (hash === 'mission') await evaluate(`document.querySelector('[aria-label=Projects]').scrollIntoView({ block: 'center' })`);
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotsDir0, `${name}.png`), Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await go('github', { settle: 1500 });
  const gr = await tabTo(`e => e.classList.contains('ks-revoke') && e.getAttribute('aria-label') === 'Revoke example-founder/beat-lab'`, 80);
  if (gr > 0) { await key('Enter', 'Enter', 13); await sleep(1200); }
  const gev = (await api('/api/events?type=github.repo_access&limit=20')).events;
  check('GitHub: revoke by keyboard; every access change is journaled as an automated check with only the repository name',
    gr > 0 && gev.length === 3 && gev.every((e) => e.actor === 'automated-check' && Object.keys(e.payload).sort().join() === 'access,repo') && (await evaluate(`document.querySelectorAll('.gh-card').length`)) === 1, `${gev.length} access events`);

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
    const m = await tabTo(`e => e.classList.contains('move-btn') && e.textContent.trim() === '${target}'`, 40);
    if (m > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
    const after = (await api('/api/state')).state.tasks[movable.id].status;
    check('Board: move a card with the keyboard only', m > 0 && after !== movable.status, `${movable.status} → ${after}`);
    const ct = await tabTo(`e => e.tagName === 'TEXTAREA' && e.getAttribute('aria-label') === 'Comment'`, 60);
    for (const ch of 'ok') await key(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
    const cb = await tabTo(`e => e.classList.contains('comment-btn')`, 3);
    if (cb > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
    const cm = (await api('/api/state')).state.tasks[movable.id].comments ?? [];
    check('Board: comment on a task with the keyboard; journaled as automated-check', ct > 0 && cm.length === 1 && cm[0].text === 'ok' && cm[0].by === 'automated-check', `${cm.length} comments`);
    await key('Escape', 'Escape', 27); await sleep(300);
    const back = await evaluate(`!document.querySelector('[role=dialog]') && document.activeElement?.classList.contains('card-hit')`);
    check('Board: Escape closes the dialog and returns focus to the card', back);
  }

  // Dependencies: a task that waits on an unfinished one says so on the Board and cannot start.
  {
    const s0 = (await api('/api/state')).state;
    const p0 = s0.projectOrder[0];
    for (const title of ['Dep check first', 'Dep check second']) await api('/api/commands', { type: 'create_task', projectId: p0, title, kind: 'research', priority: 'low' });
    const s1 = (await api('/api/state')).state;
    const [d1, d2] = ['Dep check first', 'Dep check second'].map((t) => Object.values(s1.tasks).find((x) => x.title === t));
    await api('/api/commands', { type: 'set_dependencies', taskId: d2.id, dependsOn: [d1.id] });
    await api('/api/commands', { type: 'move_task', taskId: d2.id, to: 'planned' });
    const start = await api('/api/commands', { type: 'move_task', taskId: d2.id, to: 'in_progress' });
    await go('board', { settle: 1500 });
    const shown = await evaluate(`[...document.querySelectorAll('.card')].find(c => c.textContent.includes('Dep check second'))?.querySelector('.waiting-reason')?.textContent ?? ''`);
    check('Board: a task waiting on another shows why and cannot start', start.ok === false && /Waiting on/.test(start.error) && /Dep check first/.test(shown), shown);
  }

  // Inbox: approve with the keyboard. Wait for the fresh simulation to request an approval,
  // then pause again so a new request can't land while we count.
  if (!wasPaused) await api('/api/commands', { type: 'resume_all' });
  for (let i = 0; i < 120; i++) { if (Object.values((await api('/api/state')).state.approvals).some((a) => a.status === 'pending')) break; await sleep(500); }
  await api('/api/commands', { type: 'pause_all', reason: 'UI keyboard check' });
  const pendingBefore = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length;
  await go('inbox', { settle: 1500 });
  if (!pendingBefore) check('Inbox: an approval is pending to test with', false, 'none pending right now');
  else {
    const n = await tabTo(`e => e.textContent.trim() === 'Approve'`);
    if (n > 0) { await key('Enter', 'Enter', 13); await sleep(800); }
    const pendingAfter = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length;
    check('Inbox: approve with the keyboard', n > 0 && pendingAfter < pendingBefore, `${pendingBefore} → ${pendingAfter} pending`);
  }
  // Backpressure: wait for the simulation to fill the inbox to the cap; it must stop there, and the office says why.
  await api('/api/commands', { type: 'resume_all' });
  const cap = (await api('/api/state')).engine.approvalCap;
  let open = 0;
  for (let i = 0; i < 160; i++) { open = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length; if (open >= cap) break; await sleep(500); }
  await sleep(4000);
  open = Object.values((await api('/api/state')).state.approvals).filter((a) => a.status === 'pending').length;
  await go('mission', { settle: 2000 });
  const banner = await evaluate(`document.querySelector('.founder-wait-banner')?.textContent ?? ''`);
  check('Backpressure: open requests stop at the cap and the office says the team is waiting', open === cap && /waiting for you/.test(banner), `${open} open, cap ${cap}`);
  // Inbox grouped by project and type; reject all simulated requests with two keyboard presses.
  await api('/api/commands', { type: 'pause_all', reason: 'UI keyboard check' });
  await go('inbox', { settle: 1500 });
  const heads = await evaluate(`document.querySelectorAll('.inbox-group-head').length`);
  const br = await tabTo(`e => e.classList.contains('bulk-reject-btn')`, 30);
  if (br > 0) { await key('Enter', 'Enter', 13); await sleep(400); await key('Enter', 'Enter', 13); await sleep(1200); }
  const after = (await api('/api/state')).state;
  const leftSim = Object.values(after.approvals).filter((a) => a.status === 'pending' && a.source === 'simulated').length;
  const rej = (await api('/api/events?q=Rejected%20in%20bulk&limit=50')).events.filter((e) => e.type === 'approval.resolved');
  check('Inbox: grouped by project and type; "Reject all simulated requests" by keyboard, journaled as automated-check', heads > 0 && br > 0 && leftSim === 0 && rej.length > 0 && rej.every((e) => e.actor === 'automated-check' && e.payload.decision === 'rejected'), `${heads} groups, ${rej.length} rejected`);
  await api('/api/commands', { type: 'resume_all' });

  // History: search with the keyboard.
  await go('history', { settle: 1500 });
  const s = await tabTo(`e => e.tagName === 'INPUT'`);
  for (const ch of 'approval') await key(ch, `Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0));
  await sleep(900);
  const rows = await evaluate(`[...document.querySelectorAll('.journal-row')].length`);
  check('History: search the journal by keyboard', s > 0 && rows > 0 && (await evaluate(`document.activeElement.value`)) === 'approval', `${rows} rows`);

  // Settings: take code work away from Prism with the keyboard only, then save.
  await go('settings', { settle: 1500 });
  const pc = await tabTo(`e => e.type === 'checkbox' && e.closest('.perm-card')?.querySelector('h3')?.textContent.includes('Prism') && e.parentElement.textContent.trim().startsWith('code')`, 120);
  if (pc > 0) await key(' ', 'Space', 32);
  const ps = await tabTo(`e => e.classList.contains('perm-save') && e.closest('.perm-card')?.querySelector('h3')?.textContent.includes('Prism')`, 40);
  if (ps > 0) { await key('Enter', 'Enter', 13); await sleep(900); }
  const permState = (await api('/api/state')).state;
  const scopeEv = (await api('/api/events?q=agent.scope_set&limit=10')).events.filter((e) => e.type === 'agent.scope_set');
  check('Settings: change an agent\'s permissions by keyboard; journaled as automated-check', pc > 0 && ps > 0 && permState.scopes?.designer && !permState.scopes.designer.kinds.includes('code') && scopeEv[0]?.actor === 'automated-check', JSON.stringify(permState.scopes?.designer ?? null));
  await api('/api/commands', { type: 'create_task', projectId: permState.projectOrder[0], title: 'Permission check task', kind: 'code', priority: 'low' });
  const codeTask = Object.values((await api('/api/state')).state.tasks).find((t) => t.title === 'Permission check task');
  const refused = await api('/api/commands', { type: 'assign_task', taskId: codeTask?.id ?? 'none', assignee: 'designer' });
  check('Settings: the server then refuses that work with a reason', refused.ok === false && /not allowed code work/.test(refused.error), refused.error);

  // Backups: "Back up now" by keyboard writes a file and journals it.
  await go('settings', { settle: 1500 });
  const bk = await tabTo(`e => e.classList.contains('backup-btn')`, 200);
  if (bk > 0) { await key('Enter', 'Enter', 13); await sleep(1200); }
  const backups = await api('/api/backups');
  const bev = (await api('/api/events?q=backup.created&limit=5')).events.filter((e) => e.type === 'backup.created');
  check('Settings: back up by keyboard; the file is in the data folder and the backup is journaled', bk > 0 && backups.backups.length === 1 && bev[0]?.actor === 'automated-check', backups.backups[0]?.file ?? 'none');

  // Usage & Operations: $0 spent, a $0 ceiling, UNKNOWN quota for every agent, counts from the journal.
  await go('usage', { settle: 2500 });
  const u = await evaluate(`JSON.stringify({ spent: document.querySelector('.t-money .tile-v')?.textContent, ceiling: document.querySelector('.t-lock .tile-v')?.textContent, unknown: [...document.querySelectorAll('.usage-table .unknown')].filter(e => e.textContent === 'UNKNOWN').length, rows: document.querySelectorAll('.usage-table tbody tr').length, types: document.querySelectorAll('.type-counts li').length })`).then(JSON.parse);
  check('Usage: $0 spent, hard $0 ceiling, every quota UNKNOWN, counts by type shown', u.spent === '$0.00' && /^\$0\.00/.test(u.ceiling) && u.unknown === u.rows && u.rows === 4 && u.types > 3, JSON.stringify(u));

  // Workplace: pick an agent's conversation with the keyboard; every message is marked SIMULATION.
  await go('workplace', { settle: 2000 });
  const wc = await tabTo(`e => e.classList.contains('wp-ch') && e.textContent.includes('Atlas')`, 40);
  if (wc > 0) { await key('Enter', 'Enter', 13); await sleep(600); }
  const wp = await evaluate(`JSON.stringify({ title: document.querySelector('.wp-title')?.textContent, msgs: document.querySelectorAll('.wp-msg').length, sim: document.querySelectorAll('.wp-msg .tag-sim').length })`).then(JSON.parse);
  check('Workplace: open an agent\'s conversation by keyboard; every message is labeled SIMULATION', wc > 0 && /Atlas/.test(wp.title) && wp.msgs > 0 && wp.sim === wp.msgs, JSON.stringify(wp));

  // Visible focus indicator on a focused control.
  await go('mission', { settle: 1500 });
  await tabTo('e => e.classList.contains("pause-btn")');
  const outline = await evaluate(`getComputedStyle(document.activeElement).outlineStyle`);
  check('Focused controls show a visible focus ring', outline !== 'none', outline);

  // ------------------------------------------------------------ 3. axe-core
  // Contrast is judged on settled UI: cards that arrive live fade in over 0.35 s, and axe
  // would otherwise measure them half-transparent. Reduced motion makes entry instant.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const views = ['mission', 'mission:professional', 'board', 'inbox', 'workplace', 'history', 'knowledge', 'github', 'usage', 'settings'];
  for (const theme of ['dark', 'light']) {
    for (const v of views) {
      const [hash, mode = 'lively'] = v.split(':');
      await go(hash, { theme, mode, settle: 2500 });
      await evaluate(AXE);
      const r = await evaluate(`axe.run(document, { resultTypes: ['violations'] }).then(r => r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\\n').slice(1, 2).join(' ')) })))`);
      results.axe[`${theme}/${v}`] = r;
      const serious = r.filter((x) => x.impact === 'serious' || x.impact === 'critical');
      if (serious.length) failed = true;
      console.log(`axe ${theme}/${v}: ${r.length} violations (${serious.length} serious/critical)${r.length ? ' — ' + r.map((x) => `${x.id}[${x.impact}]×${x.nodes}`).join(', ') : ''}`);
      for (const x of serious) for (const smp of x.sample) console.log(`    ${x.id}: ${smp}`);
    }
  }
  // Prove the run left nothing attributed to the Founder.
  // (search matches actor, type and payload text; keep only exact actor matches)
  const founderEvents = (await api('/api/events?q=founder&limit=500')).events.filter((e) => e.actor === 'founder').length;
  const checkEvents = (await api('/api/events?q=automated-check&limit=500')).events.filter((e) => e.actor === 'automated-check').length;
  Object.assign(results, { founderEventsWritten: founderEvents, automatedCheckEventsWritten: checkEvents });
  check('No event in the check journal is attributed to the Founder', founderEvents === 0 && checkEvents > 0, `${checkEvents} events recorded as automated-check, ${founderEvents} as Founder`);
} finally {
  await b.close();
  stopServer();
}

const out = fileURLToPath(new URL('../docs/evidence/', import.meta.url));
mkdirSync(out, { recursive: true });
writeFileSync(`${out}ui-checks.json`, JSON.stringify(results, null, 2));
console.log(failed ? '\nUI checks FAILED' : '\nAll UI checks passed');
process.exit(failed ? 1 : 0);
