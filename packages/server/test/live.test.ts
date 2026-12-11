// Live AI adapter (ADR 0005): proves nothing reaches the AI without the Founder's approval,
// and that every limit holds. Uses fake CLIs only; nothing here can reach Google.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { UsageReading } from '@acc/shared';
import { LIVE_LIMITS } from '@acc/shared';
import { setup } from './helpers.ts';
import { runCommand, type LiveGate } from '../src/commands.ts';
import { LIVE_AGENT, LiveRunner } from '../src/live/session.ts';
import { AntigravityCli, parseUsage, runArgs, SCRUBBED_ENV, scrubbedEnv, type LiveCli, type RunResult } from '../src/live/antigravity.ts';
import { privacyCheck } from '../src/live/privacy.ts';
import { createApp } from '../src/http.ts';

class FakeCli implements LiveCli {
  readonly name = 'fake';
  calls: string[] = [];
  usageCalls = 0;
  readings: UsageReading[] = [];
  result: Partial<RunResult> = {};
  hang = false;
  usage() { this.usageCalls++; return Promise.resolve(this.readings.shift() ?? { status: 'reported' as const, summary: 'Lowest remaining: 50 (provider-reported)' }); }
  run(prompt: string) {
    this.calls.push(prompt);
    let fin!: (x: Partial<RunResult>) => void;
    const done = new Promise<RunResult>((resolve) => { fin = (x) => resolve({ exitCode: 0, stdout: 'Five public bullets.', stderr: '', timedOut: false, stopped: false, overflow: false, missing: false, ...this.result, ...x }); });
    if (!this.hang) setImmediate(() => fin({}));
    return { done, stop: () => fin({ stopped: true, exitCode: null }) };
  }
}

function liveSetup(opts: { mode?: 'off' | 'antigravity'; cli?: FakeCli } = {}) {
  const base = setup();
  const cli = opts.cli ?? new FakeCli();
  const dataDir = mkdtempSync(join(tmpdir(), 'acc-live-test-'));
  const runner = new LiveRunner(base.store, { mode: opts.mode ?? 'antigravity', cli, dataDir });
  runner.start();
  const gate: LiveGate = { on: runner.on, agentId: runner.agentId, privacy: privacyCheck, stop: (r) => runner.stop(r) };
  const cmd = (c: Parameters<typeof runCommand>[1]) => runCommand(base.store, c, 'automated-check', undefined, undefined, gate);
  const newTask = (title = 'Summarise public Antigravity docs') => {
    const r = cmd({ type: 'create_task', projectId: base.store.state.projectOrder[0], title, kind: 'research', priority: 'normal' });
    assert.ok(r.ok, (r as { error?: string }).error);
    return base.store.state.taskOrder.at(-1)!;
  };
  const request = (taskId: string, prompt = 'Summarise in five bullets what Google’s public Antigravity docs say about headless mode.') => {
    const r = cmd({ type: 'request_live_session', taskId, prompt });
    assert.ok(r.ok, (r as { error?: string }).error);
    return base.store.state.approvalOrder.at(-1)!;
  };
  const settle = async () => { await new Promise((r) => setImmediate(r)); await runner.idle; };
  return { ...base, cli, runner, gate, cmd, newTask, request, settle, dataDir };
}

const approve = (x: ReturnType<typeof liveSetup>, id: string) => x.cmd({ type: 'resolve_approval', approvalId: id, decision: 'approved' });

test('the live switch is off by default: no live agent, requests refused, the CLI is never called', async () => {
  const x = liveSetup({ mode: 'off' });
  assert.equal(x.runner.on, false);
  assert.equal(x.store.state.agents[LIVE_AGENT.id], undefined, 'no live agent registered while off');
  const t = x.newTask();
  const r = x.cmd({ type: 'request_live_session', taskId: t, prompt: 'Hello' });
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /switched off/);
  assert.match(String(await x.runner.launch('anything')), /switch is off/);
  // "antigravity" without a CLI is still off.
  assert.equal(new LiveRunner(x.store, { mode: 'antigravity', dataDir: x.dataDir }).on, false);
  assert.equal(x.cli.calls.length + x.cli.usageCalls, 0);
});

test('the HTTP server reports the switch as off when no live runner is given', async () => {
  const { store } = setup();
  const server = createApp(store, undefined).listen(0);
  const port = (server.address() as { port: number }).port;
  const live = await (await fetch(`http://127.0.0.1:${port}/api/live`)).json();
  assert.equal(live.mode, 'off');
  const r = await (await fetch(`http://127.0.0.1:${port}/api/commands`, { method: 'POST', body: JSON.stringify({ type: 'request_live_session', taskId: 'x', prompt: 'hi' }) })).json();
  assert.equal(r.ok, false);
  server.close();
});

test('requesting is not running: nothing is sent until the Founder approves, then exactly one run with his exact prompt', async () => {
  const x = liveSetup();
  const t = x.newTask();
  const ap = x.request(t);
  const a = x.store.state.approvals[ap];
  assert.equal(a.kind, 'background_session');
  assert.equal(a.status, 'pending');
  assert.equal(a.liveSession?.runs, 1);
  assert.equal(a.liveSession?.timeLimitSec, LIVE_LIMITS.timeLimitSec);
  await x.settle();
  assert.equal(x.cli.calls.length, 0, 'not run while pending');
  assert.equal(x.cli.usageCalls, 0, 'not even usage is read while pending');

  assert.ok(approve(x, ap).ok);
  await x.settle();
  assert.deepEqual(x.cli.calls, [a.liveSession!.prompt]);
  const s = x.store.state;
  const ls = s.liveSessions[s.liveSessionOrder[0]];
  assert.equal(ls.status, 'completed');
  assert.equal(ls.usageBefore.status, 'reported');
  assert.equal(ls.usageAfter?.status, 'reported');
  const task = s.tasks[t];
  assert.equal(task.status, 'awaiting_approval', 'the Founder still accepts the result');
  const verified = task.evidence.find((e) => e.label === 'VERIFIED')!;
  assert.equal(verified.by, 'system');
  assert.equal(verified.source, 'live');
  assert.ok(task.evidence.some((e) => e.label === 'UNTESTED' && e.by === 'agent:gemini-live'), "the answer is the agent's own claim");
  assert.equal(s.usage[LIVE_AGENT.id].costUsd, 0);
  assert.equal(s.spentUsd, 0);
  // Evidence on disk, in the data folder.
  for (const f of ['prompt.txt', 'output.txt', 'stderr.txt', 'usage-before.json', 'usage-after.json', 'meta.json']) assert.ok(existsSync(join(x.dataDir, ls.evidenceDir, f)), f);
  assert.equal(readFileSync(join(x.dataDir, ls.evidenceDir, 'prompt.txt'), 'utf8'), a.liveSession!.prompt);
  // Every live event is marked live; nothing from the session is marked simulated.
  const liveEvents = x.store.journal.since(0).filter((e) => e.actor === 'agent:gemini-live' || e.type.startsWith('live.'));
  assert.ok(liveEvents.length >= 5);
  assert.ok(liveEvents.every((e) => e.source === 'live'));
});

test('one approval is one run: it cannot be used again, by the runner or by writing the event directly', async () => {
  const x = liveSetup();
  const t = x.newTask();
  const ap = x.request(t);
  approve(x, ap);
  await x.settle();
  assert.equal(x.cli.calls.length, 1);
  assert.match(String(await x.runner.launch(ap)), /already used/);
  const first = x.store.state.liveSessions[x.store.state.liveSessionOrder[0]];
  const r = x.store.dispatch([{ type: 'live.session_started', source: 'live', actor: 'system', payload: { session: { ...first, id: 'LS-again' } } }]);
  assert.equal(r.ok, false);
  assert.equal(x.cli.calls.length, 1);
});

test('no session without an approved request: pending, rejected or forged approvals never run', async () => {
  const x = liveSetup();
  const t = x.newTask();
  const ap = x.request(t);
  assert.match(String(await x.runner.launch(ap)), /approval first/);
  const forged = x.store.dispatch([{ type: 'live.session_started', source: 'live', actor: 'system', payload: { session: { id: 'LS-forged', agentId: LIVE_AGENT.id, taskId: t, approvalId: ap, startedAt: new Date().toISOString(), day: '2026-12-11', usageBefore: { status: 'reported', summary: 'x' }, evidenceDir: 'x' } } }]);
  assert.equal(forged.ok, false);
  x.cmd({ type: 'resolve_approval', approvalId: ap, decision: 'rejected' });
  await x.settle();
  assert.equal(x.cli.calls.length, 0);
  // Only the system may start one, even with an approved request.
  const t2 = x.newTask('Second');
  const ap2 = x.request(t2);
  x.runner.dispose(); // stop the runner listening so the approval alone does not start it
  approve(x, ap2);
  const asFounder = x.store.dispatch([{ type: 'live.session_started', source: 'live', actor: 'founder', payload: { session: { id: 'LS-f', agentId: LIVE_AGENT.id, taskId: t2, approvalId: ap2, startedAt: new Date().toISOString(), day: '2026-12-11', usageBefore: { status: 'reported', summary: 'x' }, evidenceDir: 'x' } } }]);
  assert.equal(asFounder.ok, false);
  assert.equal(x.cli.calls.length, 0);
});

test('only the Founder can request a live session; an agent cannot, and a live agent cannot act outside a session', () => {
  const x = liveSetup();
  const t = x.newTask();
  const byAgent = x.store.dispatch([{ type: 'approval.requested', source: 'simulated', actor: 'agent:researcher', payload: { approval: { id: 'AP-x', kind: 'background_session', title: 'x', rationale: 'x', taskId: t, liveSession: { agentId: LIVE_AGENT.id, prompt: 'hi', timeLimitSec: 60, runs: 1 }, requestedBy: 'agent:researcher', requestedAt: new Date().toISOString(), source: 'simulated' } } }]);
  assert.equal(byAgent.ok, false);
  const act = x.store.dispatch([{ type: 'agent.activity', source: 'live', actor: 'agent:gemini-live', payload: { agentId: LIVE_AGENT.id, activity: 'researching' } }]);
  assert.equal(act.ok, false);
  assert.match((act as { error: string }).error, /only act during a live session/);
});

test('Pause All stops a running session at once and no new session starts while paused', async () => {
  const cli = new FakeCli();
  cli.hang = true;
  const x = liveSetup({ cli });
  const t = x.newTask();
  const ap = x.request(t);
  approve(x, ap);
  for (let i = 0; i < 50 && !x.runner.running; i++) await sleep(2);
  for (let i = 0; i < 50 && !x.store.state.liveSessionOrder.length; i++) await sleep(2);
  assert.equal(x.store.state.liveSessions[x.store.state.liveSessionOrder[0]].status, 'running');
  assert.ok(x.cmd({ type: 'pause_all' }).ok);
  await x.runner.idle;
  const ls = x.store.state.liveSessions[x.store.state.liveSessionOrder[0]];
  assert.equal(ls.status, 'stopped');
  assert.match(ls.reason!, /Pause All/);
  assert.equal(x.runner.running, undefined);
  // While paused: cannot request, and an approved request cannot start.
  const t2 = x.newTask('Another');
  const r = x.cmd({ type: 'request_live_session', taskId: t2, prompt: 'Hello there' });
  assert.equal(r.ok, false);
  x.cmd({ type: 'resume_all' });
  const ap2 = x.request(t2);
  x.runner.dispose();
  approve(x, ap2);
  x.cmd({ type: 'pause_all' });
  const runner2 = new LiveRunner(x.store, { mode: 'antigravity', cli, dataDir: x.dataDir });
  assert.match(String(await runner2.launch(ap2)), /Paused/);
  assert.equal(cli.calls.length, 1);
});

test('the Founder can stop a running session, and disabling the agent stops it too', async () => {
  for (const how of ['stop', 'disable'] as const) {
    const cli = new FakeCli();
    cli.hang = true;
    const x = liveSetup({ cli });
    approve(x, x.request(x.newTask()));
    for (let i = 0; i < 100 && !(x.store.state.liveSessionOrder.length && x.runner.running); i++) await sleep(2);
    if (how === 'stop') assert.ok(x.cmd({ type: 'stop_live_session' }).ok);
    else assert.ok(x.cmd({ type: 'set_agent_enabled', agentId: LIVE_AGENT.id, enabled: false }).ok);
    await x.runner.idle;
    const ls = x.store.state.liveSessions[x.store.state.liveSessionOrder[0]];
    assert.equal(ls.status, 'stopped', how);
    assert.match(ls.reason!, how === 'stop' ? /automated check/ : /disabled/);
  }
});

test('usage protection: a used-up quota refuses to start; credits reported after a run pause everything', async () => {
  const cli = new FakeCli();
  cli.readings = [{ status: 'exhausted', summary: 'Quota used up (provider-reported)' }];
  const x = liveSetup({ cli });
  const ap = x.request(x.newTask());
  approve(x, ap);
  await x.settle();
  assert.equal(cli.calls.length, 0, 'never run on an exhausted quota');
  assert.equal(x.store.state.liveSessionOrder.length, 0);

  const cli2 = new FakeCli();
  cli2.readings = [{ status: 'reported', summary: 'ok', creditsUsed: 0 }, { status: 'reported', summary: 'ok', creditsUsed: 2 }];
  const y = liveSetup({ cli: cli2 });
  approve(y, y.request(y.newTask()));
  await y.settle();
  const ls = y.store.state.liveSessions[y.store.state.liveSessionOrder[0]];
  assert.equal(ls.status, 'alert');
  assert.equal(y.store.state.paused, true, 'everything paused on a credit alert');
  assert.equal(y.store.state.spentUsd, 0);
});

test('a live agent can never record a cost above $0', () => {
  const x = liveSetup();
  const r = x.store.dispatch([{ type: 'usage.recorded', source: 'live', actor: 'system', payload: { agentId: LIVE_AGENT.id, requests: 1, durationMs: 1, tokens: null, costUsd: 0.01 } }]);
  assert.equal(r.ok, false);
});

test('timeouts and failures are journaled honestly and never VERIFIED', async () => {
  for (const [result, outcome] of [[{ timedOut: true, exitCode: null }, 'timeout'], [{ exitCode: 2 }, 'failed'], [{ missing: true, exitCode: null }, 'failed'], [{ overflow: true, exitCode: null }, 'failed'], [{ stdout: '' }, 'failed']] as const) {
    const cli = new FakeCli();
    cli.result = result;
    const x = liveSetup({ cli });
    const t = x.newTask();
    approve(x, x.request(t));
    await x.settle();
    const ls = x.store.state.liveSessions[x.store.state.liveSessionOrder[0]];
    assert.equal(ls.status, outcome, JSON.stringify(result));
    assert.ok(!x.store.state.tasks[t].evidence.some((e) => e.label === 'VERIFIED'));
    assert.notEqual(x.store.state.tasks[t].status, 'completed');
  }
});

test('privacy guard: secrets, personal data, local paths and vault links never reach the AI', async () => {
  const x = liveSetup();
  const t = x.newTask();
  for (const bad of [
    'Email me at someone@example.com', 'Call 555-123-4567', 'Read /Users/gustavo/notes.md', 'See [[My private note]]',
    'key sk-ant-abcdefghijklmnopqrstuvwxyz123456', 'Check http://localhost:8787', 'api_key = abcdefgh12345678', 'x'.repeat(LIVE_LIMITS.promptChars + 1),
  ]) {
    const r = x.cmd({ type: 'request_live_session', taskId: t, prompt: bad });
    assert.equal(r.ok, false, bad);
  }
  assert.equal(privacyCheck('Summarise the public Antigravity headless docs in five bullets.'), null);
  // A live agent may not be given a vault during the pilot.
  x.cmd({ type: 'set_agent_scope', agentId: LIVE_AGENT.id, scope: { kinds: ['research'], projects: 'all', sources: ['vault-a'] } });
  const ap = x.request(t);
  approve(x, ap);
  await x.settle();
  assert.equal(x.cli.calls.length, 0);
});

test('a simulated task cannot be sent to the live AI', () => {
  const x = liveSetup();
  const sim = x.store.state.taskOrder.find((id) => x.store.state.tasks[id].source === 'simulated')!;
  const r = x.cmd({ type: 'request_live_session', taskId: sim, prompt: 'Hello' });
  assert.equal(r.ok, false);
});

test(`caps: at most ${LIVE_LIMITS.perDay} sessions a day and ${LIVE_LIMITS.pilotTotal} in the whole pilot`, async () => {
  const x = liveSetup();
  for (let i = 0; i < LIVE_LIMITS.perDay; i++) { approve(x, x.request(x.newTask(`T${i}`))); await x.settle(); }
  assert.equal(x.cli.calls.length, LIVE_LIMITS.perDay);
  const r = x.cmd({ type: 'request_live_session', taskId: x.newTask('one more'), prompt: 'Hello' });
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /Today/);

  // Pilot total, across days.
  const y = setup();
  const cli = new FakeCli();
  let day = 1;
  const runner = new LiveRunner(y.store, { mode: 'antigravity', cli, dataDir: mkdtempSync(join(tmpdir(), 'acc-live-')), now: () => new Date(2026, 11, day, 12) });
  runner.start();
  const gate: LiveGate = { on: true, agentId: runner.agentId, privacy: privacyCheck, stop: (s) => runner.stop(s) };
  const ids: string[] = [];
  for (let i = 0; i < LIVE_LIMITS.pilotTotal + 1; i++) {
    runCommand(y.store, { type: 'create_task', projectId: y.store.state.projectOrder[0], title: `P${i}`, kind: 'research', priority: 'normal' }, 'automated-check');
    const r2 = runCommand(y.store, { type: 'request_live_session', taskId: y.store.state.taskOrder.at(-1)!, prompt: 'Hello' }, 'automated-check', undefined, undefined, gate);
    if (r2.ok) ids.push(y.store.state.approvalOrder.at(-1)!);
  }
  runner.dispose();
  for (const id of ids) { runCommand(y.store, { type: 'resolve_approval', approvalId: id, decision: 'approved' }, 'automated-check'); day++; await runner.launch(id); }
  assert.equal(cli.calls.length, LIVE_LIMITS.pilotTotal);
});

test('a session still marked running after a restart is recorded as cut off, never resumed', async () => {
  const cli = new FakeCli();
  cli.hang = true;
  const x = liveSetup({ cli });
  approve(x, x.request(x.newTask()));
  for (let i = 0; i < 100 && !(x.store.state.liveSessionOrder.length && x.runner.running); i++) await sleep(2);
  // Simulate a crash: a new runner on the same journal, the old one gone.
  const fresh = new LiveRunner(x.store, { mode: 'antigravity', cli: new FakeCli(), dataDir: x.dataDir });
  fresh.start();
  const ls = x.store.state.liveSessions[x.store.state.liveSessionOrder[0]];
  assert.equal(ls.status, 'failed');
  assert.match(ls.reason!, /restarted/);
  x.runner.stop('cleanup');
  await x.runner.idle;
});

test('the adapter: fixed arguments, paid-key variables removed, usage parsed defensively', () => {
  assert.deepEqual([...runArgs('a prompt; rm -rf /')], ['-p', 'a prompt; rm -rf /', '--output-format', 'text']);
  const env = scrubbedEnv({ PATH: '/bin', GEMINI_API_KEY: 'x', GOOGLE_API_KEY: 'x', ANTHROPIC_API_KEY: 'x', OPENAI_API_KEY: 'x', GH_TOKEN: 'x' });
  for (const k of SCRUBBED_ENV) assert.equal(env[k], undefined, k);
  assert.equal(env.PATH, '/bin');
  assert.equal(parseUsage('not json').status, 'unknown');
  assert.equal(parseUsage('{"limits":[{"name":"5h","remaining":0}]}').status, 'exhausted');
  assert.equal(parseUsage('{"limits":[{"name":"5h","remaining":40},{"name":"week","remaining":80}]}').status, 'reported');
  assert.equal(parseUsage('{"credits":{"used":3}}').creditsUsed, 3);
  // The shape agy 1.5.29 prints (2026-12-11). Only the Gemini group counts.
  const real = (gem: number, other: number) => JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [
    { name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 1, reset_time: '2026-12-18T14:59:23Z' }, { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: gem, reset_time: '2026-12-11T19:59:23Z' }] },
    { name: 'Claude and GPT models', buckets: [{ id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: other }] },
  ] } } });
  const full = parseUsage(real(1, 1));
  assert.equal(full.status, 'reported');
  assert.match(full.summary, /Gemini 100% left/);
  assert.match(parseUsage(real(0.42, 1)).summary, /42% left, Five Hour Limit Remaining resets/);
  assert.equal(parseUsage(real(0, 1)).status, 'exhausted');
  assert.equal(parseUsage(real(1, 0)).status, 'reported', 'another group running out does not block Gemini');
});

test('the real adapter against a fake agy program: env scrubbed, empty folder, timeout and stop work', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'acc-fake-agy-'));
  const bin = join(dir, 'agy');
  writeFileSync(bin, `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === 'usage') { console.log(JSON.stringify({ limits: [{ remaining: 7 }] })); process.exit(0); }
if (a[1] === 'sleep') { setTimeout(() => {}, 60000); }
else { console.log(JSON.stringify({ args: a, keys: ['GEMINI_API_KEY','GOOGLE_API_KEY','ANTHROPIC_API_KEY','OPENAI_API_KEY'].filter(k => process.env[k]), files: require('fs').readdirSync('.') })); }
`);
  chmodSync(bin, 0o755);
  process.env.GEMINI_API_KEY = 'should-not-pass';
  try {
    const cli = new AntigravityCli(bin);
    assert.equal((await cli.usage()).status, 'reported');
    const cwd = mkdtempSync(join(tmpdir(), 'acc-live-cwd-'));
    const ok = await cli.run('hello', { cwd, timeoutMs: 10_000, maxBytes: 10_000 }).done;
    assert.equal(ok.exitCode, 0);
    const seen = JSON.parse(ok.stdout);
    assert.deepEqual(seen.args, ['-p', 'hello', '--output-format', 'text']);
    assert.deepEqual(seen.keys, [], 'no paid-key variable reaches the CLI');
    assert.deepEqual(seen.files, [], 'it runs in an empty folder');
    const slow = await cli.run('sleep', { cwd, timeoutMs: 150, maxBytes: 10_000 }).done;
    assert.equal(slow.timedOut, true);
    const h = cli.run('sleep', { cwd, timeoutMs: 10_000, maxBytes: 10_000 });
    setTimeout(() => h.stop(), 100);
    const stopped = await h.done;
    assert.equal(stopped.stopped, true);
    const missing = await new AntigravityCli(join(dir, 'nope')).run('x', { cwd, timeoutMs: 1000, maxBytes: 100 }).done;
    assert.equal(missing.missing, true);
  } finally { delete process.env.GEMINI_API_KEY; }
});
