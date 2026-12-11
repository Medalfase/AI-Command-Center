// Founder commands → validated journal events. Each returns a DispatchResult;
// a refused command never touches the journal. Founder actions are real actions,
// so their events carry source "live" even when they act on simulated tasks.
import { randomUUID } from 'node:crypto';
import type { EventDraft, TaskStatus } from '@acc/shared';
import { TASK_STATUSES } from '@acc/shared';
import type { DispatchResult, Store } from './store.ts';

export type Command =
  | { type: 'move_task'; taskId: string; to: TaskStatus }
  | { type: 'resolve_approval'; approvalId: string; decision: 'approved' | 'rejected'; note?: string }
  | { type: 'pause_all'; reason?: string }
  | { type: 'resume_all' }
  | { type: 'set_agent_enabled'; agentId: string; enabled: boolean }
  | { type: 'message_team'; text: string };

const fail = (error: string): DispatchResult => ({ ok: false, error });

/** `actor` is 'founder' for the real app; test harnesses run with 'automated-check' so they never act as the Founder. */
export type CommandActor = 'founder' | 'automated-check';

export function runCommand(store: Store, cmd: Command, actor: CommandActor = 'founder'): DispatchResult {
  const s = store.state;
  switch (cmd?.type) {
    case 'move_task': {
      const task = s.tasks[cmd.taskId];
      if (!task) return fail('Unknown task');
      if (!TASK_STATUSES.includes(cmd.to)) return fail('Unknown column');
      return store.dispatch([
        { type: 'task.moved', source: 'live', actor, payload: { taskId: task.id, from: task.status, to: cmd.to, reason: cmd.to === 'blocked' ? (actor === 'founder' ? 'Blocked by the Founder' : 'Blocked by an automated check') : undefined } },
      ]);
    }
    case 'resolve_approval': {
      const a = s.approvals[cmd.approvalId];
      if (!a) return fail('Unknown approval');
      if (cmd.decision !== 'approved' && cmd.decision !== 'rejected') return fail('Decision must be approved or rejected');
      const drafts: EventDraft[] = [
        { type: 'approval.resolved', source: 'live', actor, payload: { approvalId: a.id, decision: cmd.decision, note: cmd.note } },
      ];
      const task = a.taskId ? s.tasks[a.taskId] : undefined;
      if (task && a.kind === 'task_completion' && task.status === 'awaiting_approval') {
        drafts.push({
          type: 'task.moved', source: 'live', actor,
          payload: cmd.decision === 'approved'
            ? { taskId: task.id, from: 'awaiting_approval', to: 'completed' }
            : { taskId: task.id, from: 'awaiting_approval', to: 'in_progress', reason: cmd.note || 'Changes requested by the Founder' },
        });
        if (cmd.decision === 'rejected') {
          drafts.push({ type: 'task.progress', source: 'live', actor, payload: { taskId: task.id, progress: 60 } });
        }
      }
      return store.dispatch(drafts);
    }
    case 'pause_all':
      if (s.paused) return fail('Already paused');
      return store.dispatch([{ type: 'system.paused', source: 'live', actor, payload: { reason: cmd.reason } }]);
    case 'resume_all':
      if (!s.paused) return fail('Not paused');
      return store.dispatch([{ type: 'system.resumed', source: 'live', actor, payload: {} }]);
    case 'set_agent_enabled': {
      const a = s.agents[cmd.agentId];
      if (!a) return fail('Unknown agent');
      return store.dispatch([{ type: 'agent.enabled', source: 'live', actor, payload: { agentId: a.id, enabled: !!cmd.enabled } }]);
    }
    case 'message_team': {
      const text = String(cmd.text ?? '').trim().slice(0, 1000);
      if (!text) return fail('Message is empty');
      return store.dispatch([{ type: 'message.sent', source: 'live', actor, payload: { message: { id: randomUUID(), ts: new Date().toISOString(), from: actor, to: 'team', text, source: 'live' } } }]);
    }
    default:
      return fail('Unknown command');
  }
}
