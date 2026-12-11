import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRANSITIONS, TASK_STATUSES, checkMove } from '@acc/shared';
import { setup } from './helpers.ts';

test('every status has a transition entry and completed is terminal', () => {
  for (const s of TASK_STATUSES) assert.ok(Array.isArray(TRANSITIONS[s]), s);
  assert.deepEqual(TRANSITIONS.completed, []);
});

test('Blocked is reachable from planned, in progress and in review only', () => {
  const from = TASK_STATUSES.filter((s) => TRANSITIONS[s].includes('blocked'));
  assert.deepEqual(from.sort(), ['in_progress', 'in_review', 'planned']);
});

test('illegal moves are refused with a reason and never journaled', () => {
  const { store } = setup();
  const t = store.state.tasks[store.state.taskOrder[0]];
  assert.equal(t.status, 'backlog');
  const before = store.journal.count();
  const r = store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'backlog', to: 'completed' } }]);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /cannot move/);
  assert.equal(store.journal.count(), before);
});

test('a legal path backlog → planned → in progress → in review → completed works for a task without approval', () => {
  const { store } = setup();
  const t = Object.values(store.state.tasks).find((t) => !t.requiresApproval)!;
  const path = ['backlog', 'planned', 'in_progress', 'in_review', 'completed'] as const;
  for (let i = 1; i < path.length; i++) {
    if (path[i] === 'completed') {
      // Not without evidence.
      const no = store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'in_review', to: 'completed' } }]);
      assert.match((no as { error: string }).error, /evidence/);
      assert.ok(store.dispatch([{ type: 'evidence.added', source: 'live', actor: 'founder', payload: { taskId: t.id, evidence: { id: 'e1', label: 'DOCUMENTED ONLY', summary: 'notes', by: 'founder', ts: new Date().toISOString(), source: 'live' } } }]).ok);
    }
    const r = store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: path[i - 1], to: path[i] } }]);
    assert.ok(r.ok, (r as { error?: string }).error);
  }
  assert.equal(store.state.tasks[t.id].status, 'completed');
});

test('a stale move (task moved since) is refused', () => {
  const { store } = setup();
  const t = store.state.tasks[store.state.taskOrder[0]];
  const r = store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'planned', to: 'in_progress' } }]);
  assert.equal(r.ok, false);
});

test('batches are atomic: one invalid event rejects the whole batch', () => {
  const { store } = setup();
  const [a, b] = store.state.taskOrder;
  const before = store.journal.count();
  const r = store.dispatch([
    { type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: a, from: 'backlog', to: 'planned' } },
    { type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: b, from: 'backlog', to: 'completed' } },
  ]);
  assert.equal(r.ok, false);
  assert.equal(store.journal.count(), before);
  assert.equal(store.state.tasks[a].status, 'backlog');
});

test('checkMove explains why Awaiting Founder Approval cannot be dragged into', () => {
  const { store } = setup();
  const t = Object.values(store.state.tasks)[0];
  store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'backlog', to: 'planned' } }]);
  store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'planned', to: 'in_progress' } }]);
  store.dispatch([{ type: 'task.moved', source: 'simulated', actor: 'founder', payload: { taskId: t.id, from: 'in_progress', to: 'in_review' } }]);
  assert.match(checkMove(store.state, t.id, 'awaiting_approval', 'founder')!, /approval request/);
});
