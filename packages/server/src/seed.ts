// First-run seed. Runs only when the journal is empty; everything is journaled
// like any other event, so the seed is part of the auditable history.
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Agent, EventDraft, Priority, Project, WorkKind } from '@acc/shared';
import type { Store } from './store.ts';

const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../seed/${name}`, import.meta.url), 'utf8'));

export interface TaskTemplate { projectId: string; title: string; kind: WorkKind; priority: Priority; requiresApproval: boolean }

export const loadTaskPool = (): TaskTemplate[] => load('task-pool.json');

export function taskDraft(t: TaskTemplate, actor: EventDraft['actor'], ts = new Date().toISOString()): EventDraft {
  return {
    type: 'task.created', source: 'simulated', actor,
    payload: {
      task: {
        id: `T-${randomUUID().slice(0, 6).toUpperCase()}`,
        projectId: t.projectId, title: t.title, description: '', kind: t.kind,
        priority: t.priority, requiresApproval: t.requiresApproval,
        createdAt: ts, updatedAt: ts, source: 'simulated',
      },
    },
  };
}

export function seedIfEmpty(store: Store): boolean {
  if (store.journal.count() > 0) return false;
  const agents = load<Omit<Agent, 'source' | 'enabled' | 'quota' | 'costPerRequestUsd'>[]>('agents.json');
  const drafts: EventDraft[] = [];
  for (const a of agents) {
    drafts.push({
      type: 'agent.registered', source: 'simulated', actor: 'system',
      payload: { agent: { ...a, source: 'simulated', enabled: true, quota: { kind: 'unknown' }, costPerRequestUsd: 0 } },
    });
  }
  for (const p of load<Project[]>('projects.json')) {
    drafts.push({ type: 'project.created', source: 'simulated', actor: 'system', payload: { project: p } });
  }
  for (const t of load<TaskTemplate[]>('tasks.json')) drafts.push(taskDraft(t, 'system'));
  const r = store.dispatch(drafts);
  if (!r.ok) throw new Error(`seed failed: ${r.error}`);
  return true;
}

/**
 * Keeps registered agents in step with seed/agents.json (names, real names, roles, colours).
 * Changes are appended as new agent.registered events from "system"; enabled state, quota and
 * history are kept. Running it twice writes nothing the second time.
 */
export function syncAgentProfiles(store: Store): number {
  const drafts: EventDraft[] = [];
  for (const def of load<Omit<Agent, 'source' | 'enabled' | 'quota' | 'costPerRequestUsd'>[]>('agents.json')) {
    const cur = store.state.agents[def.id];
    if (!cur) continue;
    const next: Agent = { ...cur, ...def };
    if (JSON.stringify(next) !== JSON.stringify(cur)) {
      drafts.push({ type: 'agent.registered', source: cur.source, actor: 'system', payload: { agent: next } });
    }
  }
  if (!drafts.length) return 0;
  const r = store.dispatch(drafts);
  if (!r.ok) throw new Error(`agent profile sync failed: ${r.error}`);
  return drafts.length;
}
