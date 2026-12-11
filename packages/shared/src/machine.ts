// Task state machine and command validation. The server validates every event
// with these rules before it is journaled; the client uses them to pre-check drags.
import type { Actor, EventDraft, State, TaskStatus, WorkKind } from './types.ts';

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
  if (to === 'completed') {
    if (task.requiresApproval && !approvedCompletionFor(state, taskId)) {
      return 'This task needs the Founder’s approval before it can be completed';
    }
  }
  if (task.status === 'awaiting_approval' && to === 'in_progress' && !isFounderControl(actor) && actor !== 'system') {
    return 'Only the Founder can send a task back from approval';
  }
  return null;
}

export const KIND_LABEL: Record<WorkKind, string> = { code: 'code', research: 'research', review: 'review', plan: 'planning', design: 'design' };

/**
 * Can this agent take this kind of work? Returns null when yes, otherwise a plain reason.
 * Used by the Founder's "Assign to…" and by the validator, so the UI and the journal agree.
 */
export function canTake(state: State, agentId: string, kind: WorkKind): string | null {
  const a = state.agents[agentId];
  if (!a) return 'Unknown agent';
  const who = a.realName ? `${a.realName} (${a.name})` : a.name;
  if (!a.enabled) return `${who} is disabled`;
  if (!a.capabilities.includes(kind)) {
    return `${who} can’t take ${KIND_LABEL[kind]} work: it does ${a.capabilities.map((k) => KIND_LABEL[k]).join(' and ')}`;
  }
  return null;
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
  }

  switch (e.type) {
    case 'task.moved': {
      const task = state.tasks[e.payload.taskId];
      if (task && task.status !== e.payload.from) return 'Task has moved since this was requested';
      return checkMove(state, e.payload.taskId, e.payload.to, e.actor);
    }
    case 'approval.resolved': {
      if (!isFounderControl(e.actor)) return 'Only the Founder can resolve approvals';
      const a = state.approvals[e.payload.approvalId];
      if (!a) return 'Unknown approval';
      if (a.status !== 'pending') return 'Approval was already resolved';
      return null;
    }
    case 'approval.requested': {
      if (state.approvals[e.payload.approval.id]) return 'Duplicate approval id';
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
        return canTake(state, e.payload.assignee, t.kind);
      }
      return null;
    }
    case 'knowledge.access':
      if (!isFounderControl(e.actor)) return 'Only the Founder can connect or revoke a knowledge source';
      if (!['none', 'preview', 'read'].includes(e.payload.access)) return 'Unknown access level';
      return null;
    case 'journal.annotated':
      if (e.actor !== 'system') return 'Only the system can append journal corrections';
      if (!e.payload.seqs.length || e.payload.seqs.some((n) => !Number.isInteger(n) || n < 1 || n > state.seq)) return 'Corrections must point at existing events';
      return null;
    default:
      return null;
  }
}
