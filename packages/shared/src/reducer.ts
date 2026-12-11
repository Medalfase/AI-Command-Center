// Pure projection of journal events into state. Replaying the same journal
// always yields the same state, which is how the server survives restarts.
import type { JournalEvent, State, Task } from './types.ts';

export const MESSAGE_LIMIT = 300;

export function initialState(): State {
  return {
    seq: 0,
    agents: {},
    agentOrder: [],
    presence: {},
    projects: {},
    projectOrder: [],
    tasks: {},
    taskOrder: [],
    approvals: {},
    approvalOrder: [],
    messages: [],
    usage: {},
    usageByProject: {},
    scopes: {},
    lastSeen: {},
    stalled: {},
    paused: false,
    baseSpendCeilingUsd: 0,
    spentUsd: 0,
    annotations: {},
    knowledgeAccess: {},
    repoAccess: {},
    liveSessions: {},
    liveSessionOrder: [],
  };
}

const patchTask = (s: State, id: string, patch: Partial<Task>, ts: string): State => {
  const t = s.tasks[id];
  if (!t) return s;
  return { ...s, tasks: { ...s.tasks, [id]: { ...t, ...patch, updatedAt: ts } } };
};

export function reduce(state: State, e: JournalEvent): State {
  let s: State = { ...state, seq: e.seq };
  if (e.actor.startsWith('agent:')) {
    const id = e.actor.slice(6);
    s = { ...s, lastSeen: { ...(s.lastSeen ?? {}), [id]: e.ts } };
  }
  switch (e.type) {
    case 'agent.registered': {
      const a = e.payload.agent;
      return {
        ...s,
        agents: { ...s.agents, [a.id]: a },
        agentOrder: s.agentOrder.includes(a.id) ? s.agentOrder : [...s.agentOrder, a.id],
        presence: { ...s.presence, [a.id]: s.presence[a.id] ?? { activity: 'idle', since: e.ts } },
        usage: { ...s.usage, [a.id]: s.usage[a.id] ?? { requests: 0, durationMs: 0, tokens: null, costUsd: 0 } },
      };
    }
    case 'agent.enabled': {
      const a = s.agents[e.payload.agentId];
      if (!a) return s;
      return { ...s, agents: { ...s.agents, [a.id]: { ...a, enabled: e.payload.enabled } } };
    }
    case 'agent.health': {
      const { [e.payload.agentId]: _old, ...rest } = s.stalled ?? {};
      return { ...s, stalled: e.payload.status === 'stalled' ? { ...rest, [e.payload.agentId]: { since: e.ts, reason: e.payload.reason } } : rest };
    }
    case 'backup.created':
      return s;
    case 'agent.scope_set':
      return { ...s, scopes: { ...(s.scopes ?? {}), [e.payload.agentId]: e.payload.scope } };
    case 'agent.activity':
      return {
        ...s,
        presence: {
          ...s.presence,
          [e.payload.agentId]: { activity: e.payload.activity, taskId: e.payload.taskId, since: e.ts },
        },
      };
    case 'project.created': {
      const p = e.payload.project;
      return {
        ...s,
        projects: { ...s.projects, [p.id]: p },
        projectOrder: s.projectOrder.includes(p.id) ? s.projectOrder : [...s.projectOrder, p.id],
      };
    }
    case 'task.created': {
      const t: Task = { status: 'backlog', ...e.payload.task, progress: 0, evidence: [] };
      return { ...s, tasks: { ...s.tasks, [t.id]: t }, taskOrder: [...s.taskOrder, t.id] };
    }
    case 'task.assigned': {
      const patch: Partial<Task> = {};
      if (e.payload.assignee !== undefined) patch.assignee = e.payload.assignee;
      if (e.payload.reviewer !== undefined) patch.reviewer = e.payload.reviewer;
      return patchTask(s, e.payload.taskId, patch, e.ts);
    }
    case 'task.moved': {
      const to = e.payload.to;
      return patchTask(
        s,
        e.payload.taskId,
        { status: to, blockedReason: to === 'blocked' ? e.payload.reason : undefined },
        e.ts,
      );
    }
    case 'task.progress':
      return patchTask(s, e.payload.taskId, { progress: Math.max(0, Math.min(100, e.payload.progress)) }, e.ts);
    case 'task.commented': {
      const t = s.tasks[e.payload.taskId];
      if (!t) return s;
      return patchTask(s, t.id, { comments: [...(t.comments ?? []), e.payload.comment] }, e.ts);
    }
    case 'task.dependencies_set':
      return patchTask(s, e.payload.taskId, { dependsOn: e.payload.dependsOn }, e.ts);
    case 'task.updated': {
      const patch: Partial<Task> = {};
      if (e.payload.priority) patch.priority = e.payload.priority;
      if (e.payload.due !== undefined) patch.due = e.payload.due ?? undefined;
      return patchTask(s, e.payload.taskId, patch, e.ts);
    }
    case 'evidence.added': {
      const t = s.tasks[e.payload.taskId];
      if (!t) return s;
      return patchTask(s, t.id, { evidence: [...t.evidence, e.payload.evidence] }, e.ts);
    }
    case 'approval.requested': {
      const a = { ...e.payload.approval, status: 'pending' as const };
      return { ...s, approvals: { ...s.approvals, [a.id]: a }, approvalOrder: [...s.approvalOrder, a.id] };
    }
    case 'approval.resolved': {
      const a = s.approvals[e.payload.approvalId];
      if (!a) return s;
      return {
        ...s,
        approvals: {
          ...s.approvals,
          [a.id]: { ...a, status: e.payload.decision, resolvedAt: e.ts, note: e.payload.note },
        },
      };
    }
    case 'message.sent': {
      const messages = [...s.messages, e.payload.message];
      return { ...s, messages: messages.length > MESSAGE_LIMIT ? messages.slice(-MESSAGE_LIMIT) : messages };
    }
    case 'usage.recorded': {
      const u = s.usage[e.payload.agentId] ?? { requests: 0, durationMs: 0, tokens: null, costUsd: 0 };
      const tokens =
        e.payload.tokens === null ? u.tokens : (u.tokens ?? 0) + e.payload.tokens;
      const pid = e.payload.projectId;
      const pu = pid ? (s.usageByProject?.[pid] ?? { requests: 0, durationMs: 0, tokens: null, costUsd: 0 }) : undefined;
      const usageByProject = pid && pu ? { ...(s.usageByProject ?? {}), [pid]: {
        requests: pu.requests + e.payload.requests, durationMs: pu.durationMs + e.payload.durationMs,
        tokens: e.payload.tokens === null ? pu.tokens : (pu.tokens ?? 0) + e.payload.tokens, costUsd: pu.costUsd + e.payload.costUsd,
      } } : s.usageByProject;
      return {
        ...s,
        usageByProject,
        spentUsd: s.spentUsd + e.payload.costUsd,
        usage: {
          ...s.usage,
          [e.payload.agentId]: {
            requests: u.requests + e.payload.requests,
            durationMs: u.durationMs + e.payload.durationMs,
            tokens,
            costUsd: u.costUsd + e.payload.costUsd,
          },
        },
      };
    }
    case 'artifact.handoff':
      return s;
    case 'system.paused':
      return { ...s, paused: true, pausedAt: e.ts };
    case 'system.resumed':
      return { ...s, paused: false, pausedAt: undefined, resumedAt: e.ts };
    case 'journal.annotated': {
      const annotations = { ...s.annotations };
      for (const seq of e.payload.seqs) annotations[seq] = { attributedTo: e.payload.attributedTo, note: e.payload.note, bySeq: e.seq };
      return { ...s, annotations };
    }
    case 'knowledge.access':
      return { ...s, knowledgeAccess: { ...(s.knowledgeAccess ?? {}), [e.payload.sourceId]: { access: e.payload.access, at: e.ts, by: e.actor } } };
    case 'github.repo_access':
      return { ...s, repoAccess: { ...(s.repoAccess ?? {}), [e.payload.repo]: { access: e.payload.access, at: e.ts, by: e.actor } } };
    case 'live.session_started': {
      const ls = { ...e.payload.session, status: 'running' as const };
      return { ...s, liveSessions: { ...(s.liveSessions ?? {}), [ls.id]: ls }, liveSessionOrder: [...(s.liveSessionOrder ?? []), ls.id] };
    }
    case 'live.session_finished': {
      const ls = s.liveSessions?.[e.payload.sessionId];
      if (!ls) return s;
      const { sessionId: _id, outcome, ...rest } = e.payload;
      return { ...s, liveSessions: { ...s.liveSessions, [ls.id]: { ...ls, ...rest, status: outcome, finishedAt: e.ts } } };
    }
    default:
      return s;
  }
}

export const replay = (events: Iterable<JournalEvent>, from: State = initialState()): State => {
  let s = from;
  for (const e of events) s = reduce(s, e);
  return s;
};
