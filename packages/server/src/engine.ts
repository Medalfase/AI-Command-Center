// Simulation engine. It emits exactly the same typed events a live adapter will
// emit, through the same validated store.dispatch(), with source "simulated".
// It never runs while Pause All is on: the timer stops and agent events are refused.
import { randomUUID } from 'node:crypto';
import type { Actor, Agent, AgentActivity, EventDraft, State, Task, WorkKind } from '@acc/shared';
import { canTake, DEFAULT_APPROVAL_CAP, waitingForFounder, waitingReason } from '@acc/shared';
import type { Store } from './store.ts';
import { loadTaskPool, taskDraft, type TaskTemplate } from './seed.ts';

export type Rng = () => number;

/** Small deterministic PRNG so tests can replay the same simulation. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACTIVITY_FOR: Record<WorkKind, AgentActivity> = {
  code: 'coding', research: 'researching', design: 'designing', plan: 'planning', review: 'reviewing',
};

const BLOCK_REASONS = [
  'Waiting on a decision about scope',
  'Dependency not ready: upstream task in review',
  'Needs a sample file the Founder has not provided',
];

const PROGRESS_LINES: Record<WorkKind, string[]> = {
  code: ['Scaffolded the component and wired props', 'Edge cases handled; tidying up', 'Refactored for readability'],
  research: ['Collected three candidate sources', 'Comparing licences and maintenance activity', 'Summarising trade-offs'],
  design: ['Blocked out layout and spacing', 'Trying two colour treatments', 'Polishing states and motion'],
  plan: ['Breaking the goal into steps', 'Estimating effort per step', 'Ordering by dependency'],
  review: ['Reading through the checklist', 'Checking contrast and focus order', 'Writing up findings'],
};

export interface EngineOptions { tickMs?: number; rng?: Rng; taskPool?: TaskTemplate[]; log?: (m: string) => void; stallChance?: number; stallForMs?: number; approvalCap?: number }

interface Candidate { weight: number; agents: string[]; drafts: () => EventDraft[] }

export class SimulationEngine {
  readonly store: Store;
  readonly tickMs: number;
  #rng: Rng;
  #pool: TaskTemplate[];
  #timer: ReturnType<typeof setInterval> | undefined;
  #log: (m: string) => void;
  #unsub: () => void;

  constructor(store: Store, opts: EngineOptions = {}) {
    this.store = store;
    this.tickMs = opts.tickMs ?? 2200;
    this.#rng = opts.rng ?? Math.random;
    this.#pool = opts.taskPool ?? loadTaskPool();
    this.#log = opts.log ?? (() => {});
    this.stallChance = opts.stallChance ?? 0;
    this.approvalCap = opts.approvalCap ?? DEFAULT_APPROVAL_CAP;
    this.stallForMs = opts.stallForMs ?? 75_000;
    this.#unsub = store.subscribe((e) => {
      if (e.type === 'system.paused') this.#stopTimer();
      if (e.type === 'system.resumed' && this.#wanted) this.#startTimer();
    });
  }

  /** Agents the simulation has made go quiet (a simulated crash), until a time. Not journaled: the watchdog must notice. */
  #silentUntil = new Map<string, number>();
  /** Chance per step that a working agent goes quiet (0 in tests unless asked for). */
  stallChance: number;
  /** Open approval requests at which agents stop starting new work (0 = no limit). */
  approvalCap: number;
  stallForMs: number;

  /** Makes an agent go quiet for a while, as if it had crashed. */
  simulateStall(agentId: string, ms = this.stallForMs) { this.#silentUntil.set(agentId, Date.now() + ms); }
  #silent(id: string) { const t = this.#silentUntil.get(id); if (t && t > Date.now()) return true; if (t) this.#silentUntil.delete(id); return false; }

  #wanted = false;
  get running() { return this.#timer !== undefined; }

  start() { this.#wanted = true; if (!this.store.state.paused) this.#startTimer(); }
  stop() { this.#wanted = false; this.#stopTimer(); }
  dispose() { this.stop(); this.#unsub(); }

  #startTimer() { if (!this.#timer) this.#timer = setInterval(() => this.step(), this.tickMs); }
  #stopTimer() { if (this.#timer) { clearInterval(this.#timer); this.#timer = undefined; } }

  // ------------------------------------------------------------ one step

  /** Performs at most one simulated action. Returns the number of events written. */
  step(): number {
    const s = this.store.state;
    if (s.paused) return 0;
    if (this.stallChance > 0 && this.#rng() < this.stallChance) {
      const working = s.taskOrder.map((id) => s.tasks[id]).filter((t) => t.status === 'in_progress' && t.assignee && !this.#silent(t.assignee));
      if (working.length) this.simulateStall(this.#pickOne(working).assignee!);
    }
    const candidates = this.#candidates(s).filter((c) => !c.agents.some((id) => this.#silent(id)));
    if (!candidates.length) return this.#commit(this.#settle(s, new Set()));
    const pick = this.#weighted(candidates);
    const drafts = pick.drafts();
    return this.#commit([...this.#settle(s, new Set(pick.agents)), ...drafts]);
  }

  #commit(drafts: EventDraft[]): number {
    if (!drafts.length) return 0;
    const r = this.store.dispatch(drafts);
    if (!r.ok) { this.#log(`simulation step refused: ${r.error}`); return 0; }
    return r.events.length;
  }

  #weighted(cs: Candidate[]): Candidate {
    const total = cs.reduce((n, c) => n + c.weight, 0);
    let x = this.#rng() * total;
    for (const c of cs) { if ((x -= c.weight) < 0) return c; }
    return cs[cs.length - 1];
  }

  #pickOne<T>(xs: T[]): T { return xs[Math.floor(this.#rng() * xs.length)]; }

  // Agents that finished their step drift back to idle (a real event, not a timer in the UI).
  #settle(s: State, involved: Set<string>): EventDraft[] {
    const out: EventDraft[] = [];
    for (const id of s.agentOrder) {
      const a = s.agents[id];
      if (!a.enabled || a.source !== 'simulated' || involved.has(id) || this.#silent(id)) continue;
      const p = s.presence[id];
      const working = Object.values(s.tasks).find((t) => t.assignee === id && t.status === 'in_progress');
      if (working) continue;
      const blocked = Object.values(s.tasks).find((t) => t.assignee === id && t.status === 'blocked');
      const want: AgentActivity = blocked ? 'blocked' : 'idle';
      if (p?.activity !== want) out.push(this.#d(a, 'agent.activity', { agentId: id, activity: want, taskId: blocked?.id }));
    }
    return out;
  }

  #d<K extends EventDraft['type']>(agent: Agent, type: K, payload: Extract<EventDraft, { type: K }>['payload']): EventDraft {
    return { type, source: 'simulated', actor: `agent:${agent.id}` as Actor, payload } as EventDraft;
  }

  #msg(agent: Agent, text: string, taskId?: string, to = 'team'): EventDraft {
    return this.#d(agent, 'message.sent', {
      message: { id: randomUUID(), ts: new Date().toISOString(), from: `agent:${agent.id}`, to, text, taskId, source: 'simulated' },
    });
  }

  #usage(agent: Agent, projectId?: string): EventDraft {
    return this.#d(agent, 'usage.recorded', {
      agentId: agent.id, projectId, requests: 1, durationMs: 400 + Math.floor(this.#rng() * 2000), tokens: null, costUsd: agent.costPerRequestUsd,
    });
  }

  #candidates(s: State): Candidate[] {
    const agents = s.agentOrder.map((id) => s.agents[id]).filter((a) => a.enabled && a.source === 'simulated');
    const tasks = s.taskOrder.map((id) => s.tasks[id]);
    const busy = new Set(tasks.filter((t) => t.status === 'in_progress' && t.assignee).map((t) => t.assignee!));
    const can = (k: WorkKind) => agents.filter((a) => a.capabilities.includes(k));
    const planner = can('plan')[0];
    const out: Candidate[] = [];
    const agentOk = (id?: string) => !!id && !!s.agents[id]?.enabled;
    // Backpressure: with the Founder's inbox full, nobody starts new work or adds a request.
    const full = waitingForFounder(s, this.approvalCap);

    // Review
    for (const t of tasks.filter((t) => t.status === 'in_review' && agentOk(t.reviewer) && !(full && t.requiresApproval))) {
      out.push({ weight: 3, agents: [t.reviewer!], drafts: () => this.#review(s, t) });
    }
    // Work
    for (const t of tasks.filter((t) => t.status === 'in_progress' && agentOk(t.assignee))) {
      out.push({ weight: 4, agents: [t.assignee!], drafts: () => this.#work(s, t) });
    }
    // Unblock
    for (const t of tasks.filter((t) => t.status === 'blocked' && !(t.assignee && waitingReason(s, t.id)))) {
      const who = agentOk(t.assignee) ? s.agents[t.assignee!] : planner;
      if (who) out.push({ weight: 0.8, agents: [who.id], drafts: () => this.#unblock(t, who) });
    }
    if (planner && !full) {
      // Start planned work
      for (const t of tasks.filter((t) => t.status === 'planned' && !waitingReason(s, t.id))) {
        // A task the Founder assigned waits for that agent; otherwise any free agent who can do it.
        // Only agents the Founder allows this work in this project.
        const allowed = (id: string) => canTake(s, id, t.kind, t.projectId) === null;
        const free = t.assignee
          ? (agents.some((a) => a.id === t.assignee) && !busy.has(t.assignee) && allowed(t.assignee) ? [s.agents[t.assignee]] : [])
          : can(t.kind).filter((a) => !busy.has(a.id) && allowed(a.id));
        if (free.length) out.push({ weight: 3, agents: [planner.id, free[0].id], drafts: () => this.#start(s, t, planner, this.#pickOne(free), agents) });
      }
      // Plan backlog
      const planned = tasks.filter((t) => t.status === 'planned').length;
      if (planned < 3) {
        for (const t of tasks.filter((t) => t.status === 'backlog').slice(0, 2)) {
          out.push({ weight: 2, agents: [planner.id], drafts: () => this.#plan(t, planner) });
        }
      }
      // Replenish the backlog so the demo keeps flowing
      const open = tasks.filter((t) => t.status === 'backlog' || t.status === 'planned').length;
      // Work waiting on the Founder does not stop the team from picking up new work.
      const active = tasks.filter((t) => ['in_progress', 'in_review', 'blocked'].includes(t.status)).length;
      if (open < 2 && active < 5 && this.#pool.length) {
        out.push({ weight: 1, agents: [planner.id], drafts: () => this.#replenish(tasks, planner) });
      }
    }
    return out;
  }

  #review(s: State, t: Task): EventDraft[] {
    const r = s.agents[t.reviewer!];
    const passes = this.#rng() < 0.75;
    const d: EventDraft[] = [this.#d(r, 'agent.activity', { agentId: r.id, activity: 'reviewing', taskId: t.id }), this.#usage(r, t.projectId)];
    if (!passes) {
      d.push(
        this.#msg(r, `Requested changes on “${t.title}”: one acceptance check is not met yet.`, t.id),
        this.#d(r, 'task.moved', { taskId: t.id, from: 'in_review', to: 'in_progress', reason: 'Changes requested in review' }),
        this.#d(r, 'task.progress', { taskId: t.id, progress: 70 }),
      );
      return d;
    }
    d.push(
      this.#d(r, 'evidence.added', { taskId: t.id, evidence: { id: randomUUID(), label: 'SIMULATED', summary: `${r.name} ran a simulated review: checklist passed. Nothing was actually executed.`, by: `agent:${r.id}`, ts: new Date().toISOString(), source: 'simulated' } }),
    );
    if (t.requiresApproval) {
      const assignee = t.assignee ? s.agents[t.assignee] : r;
      d.push(
        this.#d(r, 'approval.requested', {
          approval: {
            id: `A-${randomUUID().slice(0, 6).toUpperCase()}`, kind: 'task_completion',
            title: `Mark “${t.title}” as completed`,
            rationale: `${assignee?.name ?? 'The assignee'} finished the work and ${r.name} reviewed it. All evidence is SIMULATED: no real code, research or tests were run.`,
            taskId: t.id, projectId: t.projectId, requestedBy: `agent:${r.id}`, requestedAt: new Date().toISOString(), source: 'simulated',
          },
        }),
        this.#d(r, 'task.moved', { taskId: t.id, from: 'in_review', to: 'awaiting_approval' }),
        this.#msg(r, `Review passed on “${t.title}”. Sent to the Founder for approval.`, t.id),
      );
    } else {
      d.push(
        this.#d(r, 'task.moved', { taskId: t.id, from: 'in_review', to: 'completed' }),
        this.#msg(r, `Review passed. “${t.title}” is complete (simulated).`, t.id),
      );
    }
    return d;
  }

  #work(s: State, t: Task): EventDraft[] {
    const a = s.agents[t.assignee!];
    const d: EventDraft[] = [this.#d(a, 'agent.activity', { agentId: a.id, activity: ACTIVITY_FOR[t.kind], taskId: t.id }), this.#usage(a, t.projectId)];
    if (this.#rng() < 0.05) {
      const reason = this.#pickOne(BLOCK_REASONS);
      d.push(
        this.#d(a, 'task.moved', { taskId: t.id, from: 'in_progress', to: 'blocked', reason }),
        this.#d(a, 'agent.activity', { agentId: a.id, activity: 'blocked', taskId: t.id }),
        this.#msg(a, `Blocked on “${t.title}”: ${reason}.`, t.id),
      );
      return d;
    }
    const progress = Math.min(100, t.progress + 15 + Math.floor(this.#rng() * 25));
    d.push(this.#d(a, 'task.progress', { taskId: t.id, progress }));
    if (progress >= 100) {
      const reviewer = t.reviewer ? s.agents[t.reviewer] : undefined;
      d.push(
        this.#d(a, 'evidence.added', { taskId: t.id, evidence: { id: randomUUID(), label: 'UNTESTED', summary: `${a.name} reports the work is done. This is the agent's own claim; no check has run.`, by: `agent:${a.id}`, ts: new Date().toISOString(), source: 'simulated' } }),
      );
      if (reviewer) d.push(this.#d(a, 'artifact.handoff', { taskId: t.id, from: a.id, to: reviewer.id, artifact: t.kind === 'research' ? 'a findings note' : t.kind === 'design' ? 'a design draft' : 'a change set' }));
      d.push(
        this.#d(a, 'task.moved', { taskId: t.id, from: 'in_progress', to: 'in_review' }),
        this.#d(a, 'agent.activity', { agentId: a.id, activity: 'waiting', taskId: t.id }),
        this.#msg(a, `“${t.title}” is ready for review${reviewer ? `, @${reviewer.name}` : ''}.`, t.id),
      );
    } else if (this.#rng() < 0.45) {
      d.push(this.#msg(a, this.#pickOne(PROGRESS_LINES[t.kind]) + ` (${progress}%)`, t.id));
    }
    return d;
  }

  #unblock(t: Task, who: Agent): EventDraft[] {
    const to = t.assignee ? 'in_progress' : 'planned';
    return [
      this.#d(who, 'task.moved', { taskId: t.id, from: 'blocked', to, reason: 'Dependency resolved' }),
      this.#msg(who, `Unblocked “${t.title}”; picking it back up.`, t.id),
    ];
  }

  #start(s: State, t: Task, planner: Agent, worker: Agent, agents: Agent[]): EventDraft[] {
    const reviewers = agents.filter((a) => a.id !== worker.id && canTake(s, a.id, 'review', t.projectId) === null);
    const reviewer = reviewers.length ? this.#pickOne(reviewers) : undefined;
    return [
      this.#d(planner, 'agent.activity', { agentId: planner.id, activity: 'planning', taskId: t.id }),
      this.#usage(planner, t.projectId),
      this.#d(planner, 'task.assigned', { taskId: t.id, assignee: worker.id, reviewer: reviewer?.id }),
      this.#d(planner, 'task.moved', { taskId: t.id, from: 'planned', to: 'in_progress' }),
      this.#d(worker, 'agent.activity', { agentId: worker.id, activity: ACTIVITY_FOR[t.kind], taskId: t.id }),
      this.#msg(planner, `@${worker.name}, please take “${t.title}”${reviewer ? `; ${reviewer.name} will review` : ''}.`, t.id),
    ];
  }

  #plan(t: Task, planner: Agent): EventDraft[] {
    return [
      this.#d(planner, 'agent.activity', { agentId: planner.id, activity: 'planning', taskId: t.id }),
      this.#usage(planner, t.projectId),
      this.#d(planner, 'task.moved', { taskId: t.id, from: 'backlog', to: 'planned' }),
      this.#msg(planner, `Planned “${t.title}” with acceptance criteria.`, t.id),
    ];
  }

  #replenish(tasks: Task[], planner: Agent): EventDraft[] {
    // Pick the next template, numbering repeats so two cards never share a title.
    const base = this.#pool[tasks.length % this.#pool.length];
    const round = tasks.filter((t) => t.title === base.title || t.title.startsWith(`${base.title} · pass `)).length;
    const tmpl = round ? { ...base, title: `${base.title} · pass ${round + 1}` } : base;
    return [taskDraft(tmpl, `agent:${planner.id}`), this.#msg(planner, `Added “${tmpl.title}” to the backlog (inside an approved project).`)];
  }
}
