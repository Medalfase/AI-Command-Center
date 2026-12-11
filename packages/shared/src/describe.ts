// Plain-language one-liners for events (activity stream and history).
import type { Agent, JournalEvent, State } from './types.ts';
import { STATUS_LABEL } from './types.ts';

export function actorName(state: State, actor: string): string {
  if (actor === 'founder') return 'Founder';
  if (actor === 'automated-check') return 'Automated check';
  if (actor === 'system') return 'System';
  const id = actor.startsWith('agent:') ? actor.slice(6) : actor;
  const a = state.agents[id];
  return a ? agentFullName(a) : id;
}

/** Real name first, nickname second: "Claude (Forge)". Agents with no real counterpart keep their nickname. */
export function agentFullName(a: Pick<Agent, 'name' | 'realName'>): string {
  return a.realName ? `${a.realName} (${a.name})` : a.name;
}

/** Who really did it: a later journal.annotated correction overrides the recorded actor. */
export function effectiveActor(state: State, e: JournalEvent): string {
  return state.annotations?.[e.seq]?.attributedTo ?? e.actor;
}

export function describeEvent(state: State, e: JournalEvent): string {
  const who = actorName(state, effectiveActor(state, e));
  const task = (id: string) => state.tasks[id]?.title ?? id;
  switch (e.type) {
    case 'agent.registered': return `${agentFullName(e.payload.agent)} registered as ${e.payload.agent.roleLabel}`;
    case 'agent.enabled': return `${actorName(state, 'agent:' + e.payload.agentId)} ${e.payload.enabled ? 'enabled' : 'disabled'} by ${who}`;
    case 'agent.scope_set': {
      const sc = e.payload.scope;
      return `${who} set permissions for ${actorName(state, 'agent:' + e.payload.agentId)}: ${sc.kinds.join(', ') || 'no'} work · ${sc.projects === 'all' ? 'all projects' : `${sc.projects.length} project${sc.projects.length === 1 ? '' : 's'}`} · ${sc.sources.length} vault${sc.sources.length === 1 ? '' : 's'}${e.payload.approvalId ? ` (approval ${e.payload.approvalId})` : ''}`;
    }
    case 'agent.activity': return `${actorName(state, 'agent:' + e.payload.agentId)} is ${e.payload.activity}${e.payload.taskId ? ` · ${task(e.payload.taskId)}` : ''}`;
    case 'project.created': return `Project “${e.payload.project.name}” created`;
    case 'task.created': return `${who} created “${e.payload.task.title}”`;
    case 'task.assigned': return `${who} assigned “${task(e.payload.taskId)}”${e.payload.assignee ? ` to ${actorName(state, 'agent:' + e.payload.assignee)}` : ''}${e.payload.reviewer ? ` · reviewer ${actorName(state, 'agent:' + e.payload.reviewer)}` : ''}`;
    case 'task.moved': return `${who} moved “${task(e.payload.taskId)}” → ${STATUS_LABEL[e.payload.to]}${e.payload.reason ? ` (${e.payload.reason})` : ''}`;
    case 'task.progress': return `“${task(e.payload.taskId)}” progress ${e.payload.progress}%`;
    case 'task.commented': return `${who} commented on “${task(e.payload.taskId)}”: ${e.payload.comment.text.slice(0, 120)}`;
    case 'task.dependencies_set': return `${who} set “${task(e.payload.taskId)}” to wait on ${e.payload.dependsOn.length ? e.payload.dependsOn.map((d) => `“${task(d)}”`).join(', ') : 'nothing'}`;
    case 'task.updated': return `${who} changed “${task(e.payload.taskId)}”:${e.payload.priority ? ` priority ${e.payload.priority}` : ''}${e.payload.due !== undefined ? ` deadline ${e.payload.due ?? 'cleared'}` : ''}`;
    case 'evidence.added': return `${who} attached ${e.payload.evidence.label} evidence to “${task(e.payload.taskId)}”`;
    case 'artifact.handoff': return `${who} handed ${e.payload.artifact} to ${actorName(state, 'agent:' + e.payload.to)}`;
    case 'approval.requested': return `${who} requested approval: ${e.payload.approval.title}`;
    case 'approval.resolved': return `${who} ${e.payload.decision} “${state.approvals[e.payload.approvalId]?.title ?? e.payload.approvalId}”`;
    case 'message.sent': return `${who}: ${e.payload.message.text}`;
    case 'usage.recorded': return `${actorName(state, 'agent:' + e.payload.agentId)} used ${e.payload.requests} request · $${e.payload.costUsd.toFixed(2)}`;
    case 'agent.health': return e.payload.status === 'stalled' ? `Watchdog: ${actorName(state, 'agent:' + e.payload.agentId)} stalled. ${e.payload.reason}` : `Watchdog: ${actorName(state, 'agent:' + e.payload.agentId)} is responding again`;
    case 'backup.created': return `${who} backed up ${e.payload.events} events to ${e.payload.file}`;
    case 'system.paused': return `${who} paused all agents`;
    case 'system.resumed': return `${who} resumed agents`;
    case 'knowledge.access': return `${who} ${e.payload.access === 'read' ? 'connected' : e.payload.access === 'preview' ? 'set to preview only' : 'revoked access to'} the vault “${e.payload.sourceName}” (read-only)`;
    case 'github.repo_access': return `${who} ${e.payload.access === 'read' ? 'connected' : 'revoked access to'} the GitHub repository “${e.payload.repo}” (read-only)`;
    case 'live.session_started': return `LIVE session started: ${actorName(state, 'agent:' + e.payload.session.agentId)} on “${task(e.payload.session.taskId)}” (approved by the Founder; quota before: ${e.payload.session.usageBefore.summary})`;
    case 'live.session_finished': return `LIVE session ${e.payload.outcome}: ${e.payload.reason} (${Math.round(e.payload.durationMs / 1000)} s, exit ${e.payload.exitCode ?? 'none'})`;
    case 'journal.annotated': return `Correction: ${e.payload.seqs.length} earlier event${e.payload.seqs.length === 1 ? '' : 's'} re-attributed to ${actorName(state, e.payload.attributedTo)}. ${e.payload.note}`;
  }
}
