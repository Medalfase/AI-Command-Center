import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitingReason } from '@acc/shared';
import { runCommand } from '../src/commands.ts';
import { runUntil, setup } from './helpers.ts';

const err = (r: { ok: boolean }) => (r as unknown as { error: string }).error;

function twoTasks() {
  const env = setup();
  const p = env.store.state.projectOrder[0];
  for (const title of ['First', 'Second']) assert.ok(runCommand(env.store, { type: 'create_task', projectId: p, title, kind: 'code', priority: 'normal' }).ok);
  const byTitle = (t: string) => Object.values(env.store.state.tasks).find((x) => x.title === t)!;
  return { ...env, a: byTitle('First'), b: byTitle('Second') };
}

test('a task with unfinished dependencies cannot start, and says why', () => {
  const { store, a, b } = twoTasks();
  assert.ok(runCommand(store, { type: 'set_dependencies', taskId: b.id, dependsOn: [a.id] }).ok);
  assert.ok(runCommand(store, { type: 'move_task', taskId: b.id, to: 'planned' }).ok);
  const r = runCommand(store, { type: 'move_task', taskId: b.id, to: 'in_progress' });
  assert.equal(r.ok, false);
  assert.match(err(r), /Waiting on “First” \(backlog\)/);
  assert.match(waitingReason(store.state, b.id)!, /First/);
});

test('dependencies cannot form a loop or point at a missing task', () => {
  const { store, a, b } = twoTasks();
  assert.ok(runCommand(store, { type: 'set_dependencies', taskId: b.id, dependsOn: [a.id] }).ok);
  assert.match(err(runCommand(store, { type: 'set_dependencies', taskId: a.id, dependsOn: [b.id] })), /loop/);
  assert.match(err(runCommand(store, { type: 'set_dependencies', taskId: a.id, dependsOn: [a.id] })), /loop/);
  assert.match(err(runCommand(store, { type: 'set_dependencies', taskId: a.id, dependsOn: ['T-NOPE'] })), /Unknown task/);
});

test('the simulation never starts a task whose dependencies are unfinished', () => {
  const { store, engine, a, b } = twoTasks();
  assert.ok(runCommand(store, { type: 'set_dependencies', taskId: b.id, dependsOn: [a.id] }).ok);
  runUntil(engine, () => false, 800);
  const startedB = store.journal.since(0).find((e) => e.type === 'task.moved' && (e.payload as { taskId: string; to: string }).taskId === b.id && (e.payload as { to: string }).to === 'in_progress');
  if (startedB) {
    const doneA = store.journal.since(0).find((e) => e.type === 'task.moved' && (e.payload as { taskId: string; to: string }).taskId === a.id && (e.payload as { to: string }).to === 'completed');
    assert.ok(doneA && doneA.seq < startedB.seq, 'B started only after A was completed');
  }
});

test('comments, priority and deadline are journaled Founder actions', () => {
  const { store, a } = twoTasks();
  assert.ok(runCommand(store, { type: 'comment_task', taskId: a.id, text: 'Keep it small' }).ok);
  assert.ok(runCommand(store, { type: 'update_task', taskId: a.id, priority: 'urgent', due: '2026-12-31' }).ok);
  const t = store.state.tasks[a.id];
  assert.equal(t.comments![0].text, 'Keep it small');
  assert.equal(t.comments![0].by, 'founder');
  assert.equal(t.priority, 'urgent');
  assert.equal(t.due, '2026-12-31');
  assert.ok(runCommand(store, { type: 'update_task', taskId: a.id, due: null }).ok);
  assert.equal(store.state.tasks[a.id].due, undefined);
  assert.match(err(runCommand(store, { type: 'update_task', taskId: a.id, due: 'next week' })), /date/);
  assert.match(err(runCommand(store, { type: 'comment_task', taskId: a.id, text: '  ' })), /comment/);
});

test('the Founder can add DOCUMENTED ONLY or UNTESTED evidence, never VERIFIED', () => {
  const { store, a } = twoTasks();
  assert.ok(runCommand(store, { type: 'add_evidence', taskId: a.id, label: 'DOCUMENTED ONLY', summary: 'Spec written' }).ok);
  assert.match(err(runCommand(store, { type: 'add_evidence', taskId: a.id, label: 'VERIFIED' as never, summary: 'trust me' })), /automatic check/);
  const forged = store.dispatch([{ type: 'evidence.added', source: 'live', actor: 'founder', payload: { taskId: a.id, evidence: { id: 'x', label: 'VERIFIED', summary: 'x', by: 'founder', ts: '', source: 'live' } } }]);
  assert.equal(forged.ok, false);
  assert.equal(store.state.tasks[a.id].evidence.length, 1);
});

test('a gated task needs evidence and the Founder\'s approval to complete', () => {
  const { store, a } = twoTasks();
  for (const to of ['planned', 'in_progress', 'in_review'] as const) assert.ok(runCommand(store, { type: 'move_task', taskId: a.id, to }).ok, to);
  assert.match(err(runCommand(store, { type: 'move_task', taskId: a.id, to: 'completed' })), /evidence/);
  assert.ok(runCommand(store, { type: 'add_evidence', taskId: a.id, label: 'UNTESTED', summary: 'Done, unchecked' }).ok);
  assert.match(err(runCommand(store, { type: 'move_task', taskId: a.id, to: 'completed' })), /approval/);
});
