// Runs one Founder-approved live AI session and turns it into journal events (ADR 0005).
//
// Nothing here starts by itself: a session starts only when the Founder approves a live-session
// request while this server runs with the live switch on (ACC_LIVE=antigravity). The default is off,
// and then this runner does not even listen. The shared validator re-checks every rule
// (approved, unused, not paused, one at a time, daily and pilot caps) before anything is journaled.
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Agent, EventDraft, JournalEvent, LiveOutcome, UsageReading } from '@acc/shared';
import { checkLiveStart, LIVE_LIMITS, localDay, runningSession } from '@acc/shared';
import type { Store } from '../store.ts';
import type { LiveCli, RunHandle, RunResult } from './antigravity.ts';
import { privacyCheck } from './privacy.ts';
import { sensitiveKinds } from '../knowledge.ts';

export type LiveMode = 'off' | 'antigravity';

export const LIVE_AGENT: Agent = {
  id: 'gemini-live', name: 'Gemini (live)', realName: 'Gemini', provider: 'Google Antigravity CLI on your Gemini Pro plan',
  roleLabel: 'Research · LIVE pilot', capabilities: ['research', 'plan', 'review'], color: '#4C8DF6',
  source: 'live', enabled: true, quota: { kind: 'unknown' }, costPerRequestUsd: 0,
  limitations: [
    'LIVE: a real AI. Runs only when you approve one session; one approval is one run.',
    `At most ${LIVE_LIMITS.perDay} sessions a day and ${LIVE_LIMITS.pilotTotal} in the pilot, ${LIVE_LIMITS.timeLimitSec / 60} minutes each, $0.`,
    'Receives only the prompt you write. No vaults, no private repositories, no files.',
  ],
};

export interface LiveOptions {
  mode: LiveMode;
  cli?: LiveCli;
  /** The git-ignored data folder; transcripts go to <dataDir>/live-sessions/<id>/. */
  dataDir: string;
  now?: () => Date;
  log?: (m: string) => void;
}

interface Current { id: string; handle?: RunHandle; stopReason?: string }

export class LiveRunner {
  readonly mode: LiveMode;
  readonly agentId = LIVE_AGENT.id;
  #store: Store;
  #opts: LiveOptions;
  #unsub?: () => void;
  #current?: Current;
  /** Settles when the session in progress has been fully journaled (tests wait on it). */
  idle: Promise<void> = Promise.resolve();

  constructor(store: Store, opts: LiveOptions) {
    this.#store = store;
    this.#opts = opts;
    this.mode = opts.mode === 'antigravity' && opts.cli ? 'antigravity' : 'off';
  }

  get on() { return this.mode !== 'off'; }
  get running() { return this.#current?.id; }

  /** Registers the live agent (once) and starts listening. Does nothing while the switch is off. */
  start() {
    if (!this.on || this.#unsub) return;
    if (!this.#store.state.agents[LIVE_AGENT.id]) {
      const r = this.#store.dispatch([{ type: 'agent.registered', source: 'live', actor: 'system', payload: { agent: LIVE_AGENT } }]);
      if (!r.ok) throw new Error(`live agent registration failed: ${r.error}`);
    }
    // A session the journal still shows running was cut off by a restart: record that honestly.
    const stale = runningSession(this.#store.state);
    if (stale) this.#store.dispatch([{ type: 'live.session_finished', source: 'live', actor: 'system', payload: { sessionId: stale.id, outcome: 'failed', exitCode: null, durationMs: Date.now() - Date.parse(stale.startedAt), reason: 'The server restarted during the session', usageAfter: { status: 'unknown', summary: 'Not read (server restarted)' } } }]);
    this.#unsub = this.#store.subscribe((e) => this.#onEvent(e));
  }

  dispose() { this.#unsub?.(); this.#unsub = undefined; this.stop('The server is shutting down'); }

  /** Stops the running session (Pause All, the agent disabled, or the Founder's Stop). */
  stop(reason: string): boolean {
    const c = this.#current;
    if (!c) return false;
    c.stopReason ??= reason;
    c.handle?.stop();
    return true;
  }

  #onEvent(e: JournalEvent) {
    if (e.type === 'system.paused') { this.stop('Stopped by Pause All'); return; }
    if (e.type === 'agent.enabled' && e.payload.agentId === this.agentId && !e.payload.enabled) { this.stop('Stopped: the agent was disabled'); return; }
    if (e.type === 'approval.resolved' && e.payload.decision === 'approved') {
      const a = this.#store.state.approvals[e.payload.approvalId];
      if (a?.liveSession && (e.actor === 'founder' || e.actor === 'automated-check')) {
        // After the Founder's dispatch has finished.
        setImmediate(() => { this.idle = this.launch(a.id).then((r) => { if (r) this.#opts.log?.(`live session not started: ${r}`); }); });
      }
    }
  }

  /** Runs one approved session. Returns why it did not start, or null once it has run and been journaled. */
  async launch(approvalId: string): Promise<string | null> {
    if (!this.on || !this.#opts.cli) return 'The live switch is off';
    if (this.#current) return 'Another live session is running: one at a time';
    const store = this.#store;
    const now = () => this.#opts.now?.() ?? new Date();
    const a = store.state.approvals[approvalId];
    const ls = a?.liveSession;
    if (!a || !ls) return 'Unknown live-session approval';
    const privacy = privacyCheck(ls.prompt);
    if (privacy) return privacy;
    const day = localDay(now());
    const pre = checkLiveStart(store.state, approvalId, day);
    if (pre) return pre;

    const id = `LS-${randomUUID().slice(0, 8)}`;
    const cur: Current = { id };
    this.#current = cur;
    try {
      const cli = this.#opts.cli;
      const usageBefore = await cli.usage();
      if (cur.stopReason) return cur.stopReason;
      const rel = join('live-sessions', id);
      const dir = join(this.#opts.dataDir, rel);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'prompt.txt'), ls.prompt);
      writeFileSync(join(dir, 'usage-before.json'), JSON.stringify(usageBefore, null, 2));
      const task = store.state.tasks[a.taskId!];
      const startedAt = now().toISOString();
      const actor = `agent:${this.agentId}` as const;
      const started = store.dispatch([
        { type: 'live.session_started', source: 'live', actor: 'system', payload: { session: { id, agentId: this.agentId, taskId: task.id, approvalId, startedAt, day, usageBefore, evidenceDir: rel } } },
        ...(task.status === 'planned' ? [{ type: 'task.moved', source: 'live', actor, payload: { taskId: task.id, from: 'planned', to: 'in_progress' } } as EventDraft] : []),
        { type: 'agent.activity', source: 'live', actor, payload: { agentId: this.agentId, activity: 'researching', taskId: task.id } },
      ]);
      if (!started.ok) { writeFileSync(join(dir, 'meta.json'), JSON.stringify({ refused: started.error }, null, 2)); return started.error; }

      const cwd = mkdtempSync(join(tmpdir(), 'acc-live-'));
      const t0 = Date.now();
      let result: RunResult;
      try {
        cur.handle = cli.run(ls.prompt, { cwd, timeoutMs: ls.timeLimitSec * 1000, maxBytes: LIVE_LIMITS.outputBytes });
        if (cur.stopReason) cur.handle.stop();
        result = await cur.handle.done;
      } finally { rmSync(cwd, { recursive: true, force: true }); }
      const durationMs = Date.now() - t0;
      const usageAfter = await cli.usage();
      writeFileSync(join(dir, 'output.txt'), result.stdout);
      writeFileSync(join(dir, 'stderr.txt'), result.stderr);
      writeFileSync(join(dir, 'usage-after.json'), JSON.stringify(usageAfter, null, 2));
      this.#finish(id, task.id, result, durationMs, usageBefore, usageAfter, cur.stopReason, rel);
      writeFileSync(join(dir, 'meta.json'), JSON.stringify(store.state.liveSessions[id], null, 2));
      return null;
    } finally {
      this.#current = undefined;
    }
  }

  #finish(id: string, taskId: string, r: RunResult, durationMs: number, before: UsageReading, after: UsageReading, stopReason: string | undefined, rel: string) {
    const store = this.#store;
    const credits = (after.creditsUsed ?? 0) > (before.creditsUsed ?? 0);
    let outcome: LiveOutcome, reason: string;
    if (credits) { outcome = 'alert'; reason = 'The provider reports AI credits were used: everything is paused. Check “AI Credit Overages: Never” in Antigravity'; }
    else if (stopReason) { outcome = 'stopped'; reason = stopReason; }
    else if (r.missing) { outcome = 'failed'; reason = 'The Antigravity CLI is not installed or could not start'; }
    else if (r.timedOut) { outcome = 'timeout'; reason = 'Stopped at the time limit'; }
    else if (r.overflow) { outcome = 'failed'; reason = 'Stopped: the output was larger than the limit'; }
    else if (r.exitCode !== 0) { outcome = 'failed'; reason = `The program exited with code ${r.exitCode}`; }
    else if (!r.stdout.trim()) { outcome = 'failed'; reason = 'The program exited normally but printed nothing'; }
    else { outcome = 'completed'; reason = 'The program ran and exited normally'; }

    const s = store.state;
    const task = s.tasks[taskId];
    const agentId = this.agentId;
    const actor = `agent:${agentId}` as const;
    const ts = new Date().toISOString();
    const facts: EventDraft[] = [
      { type: 'usage.recorded', source: 'live', actor: 'system', payload: { agentId, requests: 1, durationMs, tokens: null, costUsd: 0, projectId: task?.projectId } },
    ];
    if (outcome === 'completed') {
      facts.push({ type: 'evidence.added', source: 'live', actor: 'system', payload: { taskId, evidence: {
        id: randomUUID(), label: 'VERIFIED', by: 'system', ts, source: 'live',
        summary: 'Observed by the system: the live Antigravity session ran and exited normally. Transcript and usage readings saved. This verifies that it ran, not that the answer is right.',
        proof: { kind: 'check', command: 'agy -p (headless, one approved run)', exitCode: 0, artifact: `data/${rel}` },
      } } });
    }
    const finished: EventDraft = { type: 'live.session_finished', source: 'live', actor: 'system', payload: { sessionId: id, outcome, exitCode: r.exitCode, durationMs, reason, usageAfter: after } };

    // The agent's own voice, only for a normal run and only while not paused.
    const voice: EventDraft[] = [];
    if (task && !s.paused && task.status === 'in_progress') {
      voice.push({ type: 'agent.activity', source: 'live', actor, payload: { agentId, activity: 'idle' } });
      if (outcome === 'completed') {
        const clean = !sensitiveKinds(r.stdout).length;
        const excerpt = clean ? r.stdout.trim().slice(0, 600) : '(The answer contains something that looks like a secret, so it is kept only in the saved transcript.)';
        voice.push(
          { type: 'message.sent', source: 'live', actor, payload: { message: { id: randomUUID(), ts, from: actor, to: 'founder', text: `LIVE answer: ${excerpt}`, taskId, source: 'live' } } },
          { type: 'evidence.added', source: 'live', actor, payload: { taskId, evidence: { id: randomUUID(), label: 'UNTESTED', by: actor, ts, source: 'live', summary: `Gemini’s answer, its own claim (not checked). Full transcript: data/${rel}/output.txt` } } },
          { type: 'task.moved', source: 'live', actor, payload: { taskId, from: 'in_progress', to: 'in_review' } },
          { type: 'approval.requested', source: 'live', actor, payload: { approval: { id: `AP-${randomUUID().slice(0, 8)}`, kind: 'task_completion', title: `Accept Gemini’s live answer for “${task.title}”`, rationale: 'Read the answer in the task (or the saved transcript) and accept it, or send it back.', taskId, projectId: task.projectId, requestedBy: actor, requestedAt: ts, source: 'live' } } },
          { type: 'task.moved', source: 'live', actor, payload: { taskId, from: 'in_review', to: 'awaiting_approval' } },
        );
      }
    }
    const alertPause: EventDraft[] = outcome === 'alert' && !s.paused ? [{ type: 'system.paused', source: 'live', actor: 'system', payload: { reason } }] : [];
    let res = store.dispatch([...facts, ...voice, finished, ...alertPause]);
    // If the board changed meanwhile, the facts must still be journaled.
    if (!res.ok) res = store.dispatch([...facts, finished, ...alertPause]);
    if (!res.ok) res = store.dispatch([finished, ...alertPause]);
    if (!res.ok) this.#opts.log?.(`could not journal the end of live session ${id}: ${res.error}`);
  }
}
