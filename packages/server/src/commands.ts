// Founder commands → validated journal events. Each returns a DispatchResult;
// a refused command never touches the journal. Founder actions are real actions,
// so their events carry source "live" even when they act on simulated tasks.
import { randomUUID } from 'node:crypto';
import type { AgentScope, Command, EventDraft, Priority, WorkKind } from '@acc/shared';
export type { Command } from '@acc/shared';
import { ASSIGNABLE, canTake, checkScope, LIVE_LIMITS, localDay, runningSession, sessionsOnDay, TASK_STATUSES } from '@acc/shared';
import type { DispatchResult, Store } from './store.ts';
import { REPO_NAME } from './github.ts';


const KINDS: WorkKind[] = ['code', 'research', 'design', 'plan', 'review'];
const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];

const fail = (error: string): DispatchResult => ({ ok: false, error });

/** `actor` is 'founder' for the real app; test harnesses run with 'automated-check' so they never act as the Founder. */
export type CommandActor = 'founder' | 'automated-check';

/** Knowledge sources the server knows (from config/knowledge-sources.json), so commands can check ids. */
export type SourceLookup = (id: string) => { name: string } | undefined;

/** True when the repository was in the list GitHub returned to this server. */
export type RepoLookup = (fullName: string) => boolean;

/** What the live switch allows. Missing or `on: false` means live sessions are refused. */
export interface LiveGate { on: boolean; agentId: string; privacy: (text: string) => string | null; stop: (reason: string) => boolean }

export function runCommand(store: Store, cmd: Command, actor: CommandActor = 'founder', sources?: SourceLookup, repos?: RepoLookup, live?: LiveGate): DispatchResult {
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
      // Approving a permission request applies exactly the permissions it asked for.
      if (a.kind === 'permission' && a.scopeChange && cmd.decision === 'approved') {
        drafts.push({ type: 'agent.scope_set', source: 'live', actor, payload: { agentId: a.scopeChange.agentId, scope: a.scopeChange.scope, approvalId: a.id } });
      }
      return store.dispatch(drafts);
    }
    case 'reject_simulated_approvals': {
      // The Founder's one click on simulated requests only. Each is rejected as a normal Founder decision.
      const note = (String(cmd.note ?? '').trim() || 'Rejected in bulk by the Founder: simulated request').slice(0, 300);
      const drafts: EventDraft[] = [];
      for (const id of s.approvalOrder) {
        const a = s.approvals[id];
        if (a.status !== 'pending' || a.source !== 'simulated') continue;
        drafts.push({ type: 'approval.resolved', source: 'live', actor, payload: { approvalId: a.id, decision: 'rejected', note } });
        const task = a.taskId ? s.tasks[a.taskId] : undefined;
        if (task && a.kind === 'task_completion' && task.status === 'awaiting_approval') {
          drafts.push({ type: 'task.moved', source: 'live', actor, payload: { taskId: task.id, from: 'awaiting_approval', to: 'in_progress', reason: note } });
        }
      }
      if (!drafts.length) return fail('No simulated requests are waiting');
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
    case 'create_task': {
      const title = String(cmd.title ?? '').trim().slice(0, 140);
      if (!title) return fail('Give the task a title');
      if (!s.projects[cmd.projectId]) return fail('Pick a project');
      if (!KINDS.includes(cmd.kind)) return fail('Pick a type of work');
      if (!PRIORITIES.includes(cmd.priority)) return fail('Pick a priority');
      if (cmd.assignee) { const why = canTake(s, cmd.assignee, cmd.kind, cmd.projectId); if (why) return fail(why); }
      const now = new Date().toISOString();
      const id = `T-${randomUUID().slice(0, 6).toUpperCase()}`;
      const drafts: EventDraft[] = [{
        type: 'task.created', source: 'live', actor,
        payload: { task: {
          id, projectId: cmd.projectId, title, kind: cmd.kind, priority: cmd.priority,
          description: String(cmd.acceptance ?? '').trim().slice(0, 2000),
          // The Founder approves the result of every task the Founder creates.
          requiresApproval: true, createdAt: now, updatedAt: now, source: 'live',
        } },
      }];
      if (cmd.assignee) {
        drafts.push(
          { type: 'task.assigned', source: 'live', actor, payload: { taskId: id, assignee: cmd.assignee } },
          { type: 'task.moved', source: 'live', actor, payload: { taskId: id, from: 'backlog', to: 'planned' } },
        );
      }
      return store.dispatch(drafts);
    }
    case 'assign_task': {
      const task = s.tasks[cmd.taskId];
      if (!task) return fail('Unknown task');
      if (!ASSIGNABLE.includes(task.status)) return fail('Only tasks in Backlog or Planned can be assigned; this one has already started');
      const why = canTake(s, cmd.assignee, task.kind, task.projectId);
      if (why) return fail(why);
      const drafts: EventDraft[] = [{ type: 'task.assigned', source: 'live', actor, payload: { taskId: task.id, assignee: cmd.assignee } }];
      if (task.status === 'backlog') drafts.push({ type: 'task.moved', source: 'live', actor, payload: { taskId: task.id, from: 'backlog', to: 'planned' } });
      return store.dispatch(drafts);
    }
    case 'comment_task': {
      const t = s.tasks[cmd.taskId];
      if (!t) return fail('Unknown task');
      const text = String(cmd.text ?? '').trim().slice(0, 2000);
      if (!text) return fail('Write a comment first');
      return store.dispatch([{ type: 'task.commented', source: 'live', actor, payload: { taskId: t.id, comment: { id: randomUUID(), by: actor, text, ts: new Date().toISOString(), source: 'live' } } }]);
    }
    case 'set_dependencies': {
      if (!s.tasks[cmd.taskId]) return fail('Unknown task');
      return store.dispatch([{ type: 'task.dependencies_set', source: 'live', actor, payload: { taskId: cmd.taskId, dependsOn: [...new Set(cmd.dependsOn ?? [])] } }]);
    }
    case 'update_task': {
      if (!s.tasks[cmd.taskId]) return fail('Unknown task');
      if (cmd.priority && !PRIORITIES.includes(cmd.priority)) return fail('Pick a priority');
      return store.dispatch([{ type: 'task.updated', source: 'live', actor, payload: { taskId: cmd.taskId, priority: cmd.priority, due: cmd.due } }]);
    }
    case 'add_evidence': {
      const t = s.tasks[cmd.taskId];
      if (!t) return fail('Unknown task');
      // VERIFIED only ever comes from an automatic check the system observed, never from a person.
      if (cmd.label !== 'DOCUMENTED ONLY' && cmd.label !== 'UNTESTED') return fail('You can add DOCUMENTED ONLY or UNTESTED evidence. VERIFIED comes only from an automatic check.');
      const summary = String(cmd.summary ?? '').trim().slice(0, 1000);
      if (!summary) return fail('Say what the evidence is');
      return store.dispatch([{ type: 'evidence.added', source: 'live', actor, payload: { taskId: t.id, evidence: { id: randomUUID(), label: cmd.label, summary, by: actor, ts: new Date().toISOString(), source: 'live' } } }]);
    }
    case 'set_agent_scope': {
      const scope: AgentScope = {
        kinds: [...new Set(cmd.scope?.kinds ?? [])], sources: [...new Set(cmd.scope?.sources ?? [])],
        projects: cmd.scope?.projects === 'all' ? 'all' : [...new Set(cmd.scope?.projects ?? [])],
      };
      const bad = checkScope(s, cmd.agentId, scope);
      if (bad) return fail(bad);
      if (sources && scope.sources.some((x) => !sources(x))) return fail('Unknown knowledge source');
      return store.dispatch([{ type: 'agent.scope_set', source: 'live', actor, payload: { agentId: cmd.agentId, scope } }]);
    }
    case 'set_knowledge_access': {
      const src = sources?.(cmd.sourceId);
      if (!src) return fail('Unknown knowledge source');
      if (!['none', 'preview', 'read'].includes(cmd.access)) return fail('Unknown access level');
      return store.dispatch([{ type: 'knowledge.access', source: 'live', actor, payload: { sourceId: cmd.sourceId, sourceName: src.name, access: cmd.access } }]);
    }
    case 'set_repo_access': {
      if (typeof cmd.repo !== 'string' || !REPO_NAME.test(cmd.repo)) return fail('Not a repository name');
      if (!['none', 'read'].includes(cmd.access)) return fail('Unknown access level');
      const current = s.repoAccess?.[cmd.repo]?.access ?? 'none';
      if (current === cmd.access) return fail(cmd.access === 'read' ? 'Already connected' : 'Not connected');
      // Revoking always works. Connecting needs the repository to be in the list GitHub returned.
      if (cmd.access === 'read' && !repos?.(cmd.repo)) return fail('Unknown repository: list your repositories first, then connect one from the list');
      return store.dispatch([{ type: 'github.repo_access', source: 'live', actor, payload: { repo: cmd.repo, access: cmd.access } }]);
    }
    case 'request_live_session': {
      if (!live?.on) return fail('Live AI is switched off on this server. Nothing was sent anywhere.');
      const t = s.tasks[cmd.taskId];
      if (!t) return fail('Unknown task');
      if (t.source !== 'live') return fail('A live session can only work on a task you created');
      const prompt = String(cmd.prompt ?? '').trim();
      if (!prompt) return fail('Write what Gemini should do');
      const why = live.privacy(prompt);
      if (why) return fail(why);
      if (s.paused) return fail('Pause All is on: resume first');
      if (s.liveSessionOrder.length >= LIVE_LIMITS.pilotTotal) return fail(`The pilot limit of ${LIVE_LIMITS.pilotTotal} sessions is used up`);
      if (sessionsOnDay(s, localDay()) >= LIVE_LIMITS.perDay) return fail(`Today’s limit of ${LIVE_LIMITS.perDay} live sessions is used up`);
      const drafts: EventDraft[] = [];
      if (t.assignee !== live.agentId) {
        if (!ASSIGNABLE.includes(t.status)) return fail('Only a task in Backlog or Planned can be given to the live agent');
        const no = canTake(s, live.agentId, t.kind, t.projectId);
        if (no) return fail(no);
        drafts.push({ type: 'task.assigned', source: 'live', actor, payload: { taskId: t.id, assignee: live.agentId } });
      }
      if (t.status === 'backlog') drafts.push({ type: 'task.moved', source: 'live', actor, payload: { taskId: t.id, from: 'backlog', to: 'planned' } });
      else if (t.status !== 'planned' && t.status !== 'in_progress') return fail('The task must be in Backlog, Planned or In Progress');
      const agent = s.agents[live.agentId];
      drafts.push({ type: 'approval.requested', source: 'live', actor, payload: { approval: {
        id: `AP-${randomUUID().slice(0, 8)}`, kind: 'background_session',
        title: `Run ${agent?.name ?? 'the live agent'} once on “${t.title}”`,
        rationale: `LIVE, not simulated. One run, up to ${LIVE_LIMITS.timeLimitSec / 60} minutes, $0 on your Gemini Pro plan. Only the prompt below is sent to Google, which may use and review it. Quota is read right before it starts; it will not start if Google reports it used up. Please make sure “AI Credit Overages” is still set to Never in Antigravity.`,
        taskId: t.id, projectId: t.projectId,
        liveSession: { agentId: live.agentId, prompt, timeLimitSec: LIVE_LIMITS.timeLimitSec, runs: 1 },
        requestedBy: actor, requestedAt: new Date().toISOString(), source: 'live',
      } } });
      return store.dispatch(drafts);
    }
    case 'stop_live_session': {
      if (!runningSession(s) || !live?.stop(actor === 'founder' ? 'Stopped by the Founder' : 'Stopped by an automated check')) return fail('No live session is running');
      return { ok: true, events: [] };
    }
    default:
      return fail('Unknown command');
  }
}
