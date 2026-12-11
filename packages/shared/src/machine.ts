// Task state machine and command validation. The server validates every event
// with these rules before it is journaled; the client uses them to pre-check drags.
import { checkLiveStart, LIVE_LIMITS, runningSessionFor } from './live.ts';
import type { Actor, AgentHealth, AgentScope, ApprovalKind, EventDraft, State, TaskStatus, WorkKind } from './types.ts';

export const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  backlog: ['planned'],
  planned: ['in_progress', 'blocked', 'backlog'],
  in_progress: ['in_review', 'blocked', 'planned'],
  in_review: ['in_progress', 'awaiting_approval', 'completed', 'blocked'],
  awaiting_approval: ['completed', 'in_progress'],
  completed: [],
  blocked: ['planned', 'in_progress', 'in_review'],
};

export const isAgent = (a: Actor): boolean => a.startsWith('agent:');
/** Actors allowed to use the Founder's controls: the Founder, or a test harness labeled as such. */
export const isFounderControl = (a: Actor): boolean => a === 'founder' || a === 'automated-check';
export const agentIdOf = (a: Actor): string | undefined => (isAgent(a) ? a.slice(6) : undefined);

export function spendCeiling(state: State): number {
  let ceiling = state.baseSpendCeilingUsd;
  for (const id of state.approvalOrder) {
    const a = state.approvals[id];
    if (a.kind === 'spending' && a.status === 'approved') ceiling += a.amountUsd ?? 0;
  }
  return ceiling;
}

export function pendingApprovalFor(state: State, taskId: string) {
  return state.approvalOrder
    .map((id) => state.approvals[id])
    .find((a) => a.taskId === taskId && a.kind === 'task_completion' && a.status === 'pending');
}

export function approvedCompletionFor(state: State, taskId: string) {
  return state.approvalOrder
    .map((id) => state.approvals[id])
    .find((a) => a.taskId === taskId && a.kind === 'task_completion' && a.status === 'approved');
}

/** Dependencies that are not Completed yet. */
export function unfinishedDeps(state: State, taskId: string) {
  return (state.tasks[taskId]?.dependsOn ?? []).map((id) => state.tasks[id]).filter((d) => d && d.status !== 'completed');
}

/** Why a task cannot start yet, or null. */
export function waitingReason(state: State, taskId: string): string | null {
  const open = unfinishedDeps(state, taskId);
  if (!open.length) return null;
  return `Waiting on ${open.map((d) => `“${d.title}” (${d.status.replace('_', ' ')})`).join(', ')}`;
}

/** Would `taskId` depending on `deps` create a loop? */
export function makesCycle(state: State, taskId: string, deps: string[]): boolean {
  const seen = new Set<string>();
  const stack = [...deps];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(state.tasks[id]?.dependsOn ?? []));
  }
  return false;
}

/** Check whether a task may move. Returns a human-readable reason when it may not. */
export function checkMove(state: State, taskId: string, to: TaskStatus, actor: Actor): string | null {
  const task = state.tasks[taskId];
  if (!task) return `Unknown task ${taskId}`;
  if (task.status === to) return 'Task is already in that column';
  if (!TRANSITIONS[task.status].includes(to)) {
    return `A task cannot move from ${task.status.replace('_', ' ')} to ${to.replace('_', ' ')}`;
  }
  if (to === 'awaiting_approval' && !pendingApprovalFor(state, taskId)) {
    return 'Only an open approval request puts a task in Awaiting Founder Approval';
  }
  if (to === 'in_progress' && (task.status === 'planned' || task.status === 'blocked')) {
    const wait = waitingReason(state, taskId);
    if (wait) return wait;
  }
  if (to === 'completed') {
    if (!task.evidence.length) return 'A task needs at least one evidence record before it can be completed';
    if (task.requiresApproval && !approvedCompletionFor(state, taskId)) {
      return 'This task needs the Founder’s approval before it can be completed';
    }
  }
  if (task.status === 'awaiting_approval' && to === 'in_progress' && !isFounderControl(actor) && actor !== 'system') {
    return 'Only the Founder can send a task back from approval';
  }
  return null;
}

// ------------------------------------------------------------------ health

const WORKING = ['planning', 'coding', 'researching', 'designing', 'reviewing'];

/** The agent's honest state, from the journal only. */
export function healthOf(state: State, agentId: string): AgentHealth {
  const a = state.agents[agentId];
  if (!a) return 'UNKNOWN';
  if (!a.enabled) return 'DISCONNECTED';
  if (state.paused) return 'PAUSED';
  if (state.stalled?.[agentId]) return 'STALLED';
  // A live agent is ACTIVE only while an approved session is observed running.
  if (a.source === 'live') return runningSessionFor(state, agentId) ? 'ACTIVE' : state.lastSeen?.[agentId] ? 'WAITING' : 'UNKNOWN';
  if (!state.lastSeen?.[agentId]) return 'UNKNOWN';
  return WORKING.includes(state.presence[agentId]?.activity ?? 'idle') ? 'ACTIVE' : 'WAITING';
}

export const HEALTH_HELP: Record<AgentHealth, string> = {
  ACTIVE: 'Working now.', WAITING: 'No work right now, or waiting on someone else.',
  STALLED: 'Has work but has shown no sign of life for too long.', PAUSED: 'Pause All is on.',
  DISCONNECTED: 'Disabled.', UNKNOWN: 'Nothing observed yet, or no way to ask.',
};

/**
 * Watchdog: agents with work in progress that have shown no sign of life for `stallMs`.
 * `watchingSince` is when the watchdog started, so a restart or a long pause is not a stall.
 * Returns the events to journal (as "system").
 */
export function detectStalls(state: State, now: number, stallMs: number, watchingSince: number): EventDraft[] {
  if (state.paused) return [];
  const out: EventDraft[] = [];
  const since = Math.max(watchingSince, state.resumedAt ? Date.parse(state.resumedAt) : 0);
  for (const id of state.agentOrder) {
    const a = state.agents[id];
    const stall = state.stalled?.[id];
    if (stall) {
      // Back to life (or no longer has work, or was disabled): journal the recovery.
      const seen = state.lastSeen?.[id];
      const working = state.taskOrder.some((t) => state.tasks[t].assignee === id && state.tasks[t].status === 'in_progress');
      if ((seen && seen > stall.since) || !working || !a.enabled) {
        out.push({ type: 'agent.health', source: a.source, actor: 'system', payload: { agentId: id, status: 'recovered', reason: !a.enabled ? 'Disabled' : !working ? 'No work in progress any more' : 'Acting again' } });
      }
      continue;
    }
    if (!a.enabled) continue;
    const working = state.taskOrder.some((t) => state.tasks[t].assignee === id && state.tasks[t].status === 'in_progress');
    if (!working) continue;
    const last = Math.max(since, state.lastSeen?.[id] ? Date.parse(state.lastSeen[id]) : 0);
    const quiet = now - last;
    if (quiet >= stallMs) {
      out.push({ type: 'agent.health', source: a.source, actor: 'system', payload: { agentId: id, status: 'stalled', reason: `No sign of life for ${Math.round(quiet / 1000)} s while it has work in progress` } });
    }
  }
  return out;
}

// ------------------------------------------------------------------ backpressure

/** Open approval requests at which simulated agents stop starting new work. */
export const DEFAULT_APPROVAL_CAP = 5;

export const openApprovals = (state: State) => state.approvalOrder.filter((id) => state.approvals[id].status === 'pending').length;

/** True when the Founder's inbox is full enough that agents should wait instead of adding to it. */
export const waitingForFounder = (state: State, cap = DEFAULT_APPROVAL_CAP) => cap > 0 && openApprovals(state) >= cap;

export const KIND_LABEL: Record<WorkKind, string> = { code: 'code', research: 'research', review: 'review', plan: 'planning', design: 'design' };

/** The agent's permissions: what the Founder set, or by default every kind it can do, every project, no vaults. */
export function scopeOf(state: State, agentId: string): AgentScope {
  const set = state.scopes?.[agentId];
  if (set) return set;
  return { kinds: [...(state.agents[agentId]?.capabilities ?? [])], projects: 'all', sources: [] };
}

const whoOf = (state: State, agentId: string) => {
  const a = state.agents[agentId];
  return a ? (a.realName ? `${a.realName} (${a.name})` : a.name) : agentId;
};

/**
 * Can this agent take this kind of work (in this project)? Returns null when yes, otherwise a plain reason.
 * Checks what it can do (capabilities) and what the Founder allows (scope).
 * Used by the Founder's "Assign to…", the simulation and the validator, so all three agree.
 */
export function canTake(state: State, agentId: string, kind: WorkKind, projectId?: string): string | null {
  const a = state.agents[agentId];
  if (!a) return 'Unknown agent';
  const who = whoOf(state, agentId);
  if (!a.enabled) return `${who} is disabled`;
  if (!a.capabilities.includes(kind)) {
    return `${who} can’t take ${KIND_LABEL[kind]} work: it does ${a.capabilities.map((k) => KIND_LABEL[k]).join(' and ')}`;
  }
  const scope = scopeOf(state, agentId);
  if (!scope.kinds.includes(kind)) return `${who} is not allowed ${KIND_LABEL[kind]} work (Settings → Permissions)`;
  if (projectId && scope.projects !== 'all' && !scope.projects.includes(projectId)) {
    return `${who} is not allowed to work on ${state.projects[projectId]?.name ?? projectId} (Settings → Permissions)`;
  }
  return null;
}

/** May this agent read this knowledge source? Null when yes. */
export function canRead(state: State, agentId: string, sourceId: string): string | null {
  if (!state.agents[agentId]) return 'Unknown agent';
  return scopeOf(state, agentId).sources.includes(sourceId) ? null : `${whoOf(state, agentId)} is not allowed to read “${sourceId}” (Settings → Permissions)`;
}

/** True when `next` allows anything `prev` did not. Widening permissions is a risky action. */
export function widens(prev: AgentScope, next: AgentScope): boolean {
  if (next.kinds.some((k) => !prev.kinds.includes(k))) return true;
  if (next.sources.some((x) => !prev.sources.includes(x))) return true;
  if (prev.projects === 'all') return false;
  if (next.projects === 'all') return true;
  return next.projects.some((p) => !(prev.projects as string[]).includes(p));
}

/** Checks a scope against the registry. Null when it is valid. */
export function checkScope(state: State, agentId: string, scope: AgentScope): string | null {
  const a = state.agents[agentId];
  if (!a) return 'Unknown agent';
  if (!scope || !Array.isArray(scope.kinds) || !Array.isArray(scope.sources) || !(scope.projects === 'all' || Array.isArray(scope.projects))) return 'Malformed permissions';
  const cannot = scope.kinds.filter((k) => !a.capabilities.includes(k));
  if (cannot.length) return `${whoOf(state, agentId)} can’t do ${cannot.map((k) => KIND_LABEL[k]).join(' or ')} work, so it can’t be allowed it`;
  if (scope.projects !== 'all' && scope.projects.some((p) => !state.projects[p])) return 'Unknown project';
  return null;
}

/**
 * Which risky class an event belongs to, if any. Agents may never emit these directly;
 * they must request a typed approval, and only the Founder's approval carries them out.
 */
export function riskOf(state: State, e: EventDraft): ApprovalKind | null {
  switch (e.type) {
    case 'project.created': return 'new_project';
    case 'agent.scope_set': return widens(scopeOf(state, e.payload.agentId), e.payload.scope) ? 'permission' : null;
    case 'usage.recorded': return e.payload.costUsd > 0 ? 'spending' : null;
    default: return null;
  }
}

/** Only work that has not started can be given to someone else. */
export const ASSIGNABLE: TaskStatus[] = ['backlog', 'planned'];

/**
 * Validate an event draft against the current state. Returns null when valid,
 * otherwise the reason it is refused. This is the single gate for every writer
 * (Founder commands, the simulation engine, and future live adapters).
 */
export function validate(state: State, e: EventDraft): string | null {
  const agentId = agentIdOf(e.actor);
  if (agentId) {
    const agent = state.agents[agentId];
    if (!agent) return `Unknown agent ${agentId}`;
    if (!agent.enabled) return `${agent.name} is disabled`;
    if (state.paused) return 'Paused: agents cannot act while Pause All is on';
    if (agent.source !== e.source) return 'Event source does not match the agent’s source';
    // A live agent can only act inside a session the Founder approved, while it runs.
    if (agent.source === 'live' && !runningSessionFor(state, agentId)) return `${agent.name} can only act during a live session the Founder approved`;
  }

  if (agentId) {
    const risk = riskOf(state, e);
    if (risk && risk !== 'spending') return `Agents cannot do this directly (${risk.replace('_', ' ')}): request a Founder approval instead`;
  }

  switch (e.type) {
    case 'task.moved': {
      const task = state.tasks[e.payload.taskId];
      if (task && task.status !== e.payload.from) return 'Task has moved since this was requested';
      const why = checkMove(state, e.payload.taskId, e.payload.to, e.actor);
      if (why) return why;
      // An agent starting work must be allowed that work in that project.
      if (agentId && task && e.payload.to === 'in_progress' && task.assignee) return canTake(state, task.assignee, task.kind, task.projectId);
      return null;
    }
    case 'agent.scope_set': {
      if (!isFounderControl(e.actor)) return 'Only the Founder can change an agent’s permissions';
      return checkScope(state, e.payload.agentId, e.payload.scope);
    }
    case 'approval.resolved': {
      if (!isFounderControl(e.actor)) return 'Only the Founder can resolve approvals';
      const a = state.approvals[e.payload.approvalId];
      if (!a) return 'Unknown approval';
      if (a.status !== 'pending') return 'Approval was already resolved';
      return null;
    }
    case 'approval.requested': {
      const ap = e.payload.approval;
      if (state.approvals[ap.id]) return 'Duplicate approval id';
      if (ap.kind === 'permission') {
        if (!ap.scopeChange) return 'A permission request must say which permissions it asks for';
        const bad = checkScope(state, ap.scopeChange.agentId, ap.scopeChange.scope);
        if (bad) return bad;
      }
      if (ap.liveSession) {
        const ls = ap.liveSession;
        if (ap.kind !== 'background_session') return 'A live session is requested as a background session approval';
        if (!isFounderControl(e.actor)) return 'Only the Founder writes and requests a live session';
        if (state.agents[ls.agentId]?.source !== 'live') return 'Only a live agent can run a live session';
        if (ls.runs !== 1) return 'One approval is one run';
        if (!(ls.timeLimitSec > 0 && ls.timeLimitSec <= LIVE_LIMITS.timeLimitSec)) return `The time limit is at most ${LIVE_LIMITS.timeLimitSec / 60} minutes`;
        if (!ls.prompt.trim() || ls.prompt.length > LIVE_LIMITS.promptChars) return `The prompt must be 1 to ${LIVE_LIMITS.promptChars} characters`;
        const t = ap.taskId ? state.tasks[ap.taskId] : undefined;
        if (!t) return 'A live session needs a task';
        if (t.source !== 'live') return 'A live session can only work on a task the Founder created';
      }
      return null;
    }
    case 'evidence.added': {
      const ev = e.payload.evidence;
      if (!state.tasks[e.payload.taskId]) return 'Unknown task';
      if (ev.label === 'VERIFIED') {
        if (e.actor !== 'system' || !ev.proof) {
          return 'VERIFIED can only be set by an automatic check the system observed';
        }
        if (ev.proof.exitCode !== 0) return 'A failing check cannot verify evidence';
        if (ev.source === 'simulated') return 'Simulated work cannot be VERIFIED';
      }
      if (ev.source === 'simulated' && ev.label !== 'SIMULATED' && ev.label !== 'UNTESTED') {
        return 'Simulated evidence must be labeled SIMULATED or UNTESTED';
      }
      return null;
    }
    case 'usage.recorded': {
      const cost = e.payload.costUsd;
      if (cost > 0 && state.agents[e.payload.agentId]?.source === 'live') return 'Refused: the live pilot is $0, so a live agent can never record a cost';
      if (cost > 0 && state.spentUsd + cost > spendCeiling(state) + 1e-9) {
        return `Refused: $${cost.toFixed(4)} would exceed the approved spending ceiling of $${spendCeiling(state).toFixed(2)}`;
      }
      return null;
    }
    case 'agent.registered':
    case 'agent.enabled':
    case 'system.paused':
    case 'system.resumed':
    case 'project.created':
      if (agentId) return 'Agents cannot change the system configuration';
      return null;
    case 'task.created': {
      const t = e.payload.task;
      if (state.tasks[t.id]) return 'Duplicate task id';
      if (!t.title.trim()) return 'A task needs a title';
      if (!state.projects[t.projectId]) return 'Unknown project';
      return null;
    }
    case 'task.assigned': {
      const t = state.tasks[e.payload.taskId];
      if (!t) return 'Unknown task';
      if (e.payload.assignee) {
        if (!ASSIGNABLE.includes(t.status) && isFounderControl(e.actor)) return 'Only tasks in Backlog or Planned can be assigned; this one has already started';
        return canTake(state, e.payload.assignee, t.kind, t.projectId);
      }
      return null;
    }
    case 'task.commented': {
      if (!state.tasks[e.payload.taskId]) return 'Unknown task';
      if (!e.payload.comment.text.trim()) return 'A comment needs text';
      return null;
    }
    case 'task.dependencies_set': {
      const t = state.tasks[e.payload.taskId];
      if (!t) return 'Unknown task';
      if (!isFounderControl(e.actor)) return 'Only the Founder can set dependencies';
      if (e.payload.dependsOn.some((d) => !state.tasks[d])) return 'Unknown task in dependencies';
      if (e.payload.dependsOn.includes(t.id) || makesCycle(state, t.id, e.payload.dependsOn)) return 'That would make tasks wait on each other in a loop';
      return null;
    }
    case 'task.updated': {
      if (!state.tasks[e.payload.taskId]) return 'Unknown task';
      if (!isFounderControl(e.actor)) return 'Only the Founder can change priority or deadline';
      if (e.payload.due && !/^\d{4}-\d{2}-\d{2}$/.test(e.payload.due)) return 'A deadline is a date (YYYY-MM-DD)';
      return null;
    }
    case 'knowledge.access':
      if (!isFounderControl(e.actor)) return 'Only the Founder can connect or revoke a knowledge source';
      if (!['none', 'preview', 'read'].includes(e.payload.access)) return 'Unknown access level';
      return null;
    case 'agent.health':
      if (e.actor !== 'system') return 'Only the watchdog reports agent health';
      if (!state.agents[e.payload.agentId]) return 'Unknown agent';
      return null;
    case 'backup.created':
      if (!isFounderControl(e.actor)) return 'Only the Founder makes backups';
      return null;
    case 'live.session_started': {
      if (e.actor !== 'system' || e.source !== 'live') return 'Only the system starts a live session';
      const ls = e.payload.session;
      if (state.liveSessions?.[ls.id]) return 'Duplicate session id';
      const why = checkLiveStart(state, ls.approvalId, ls.day);
      if (why) return why;
      const a = state.approvals[ls.approvalId];
      if (a.liveSession!.agentId !== ls.agentId || a.taskId !== ls.taskId) return 'The session does not match what the Founder approved';
      if (ls.usageBefore.status === 'exhausted') return 'The provider reports the quota is used up: wait for it to reset';
      return null;
    }
    case 'live.session_finished': {
      if (e.actor !== 'system' || e.source !== 'live') return 'Only the system records how a live session ended';
      const ls = state.liveSessions?.[e.payload.sessionId];
      if (!ls) return 'Unknown session';
      if (ls.status !== 'running') return 'That session has already ended';
      return null;
    }
    case 'journal.annotated':
      if (e.actor !== 'system') return 'Only the system can append journal corrections';
      if (!e.payload.seqs.length || e.payload.seqs.some((n) => !Number.isInteger(n) || n < 1 || n > state.seq)) return 'Corrections must point at existing events';
      return null;
    default:
      return null;
  }
}
