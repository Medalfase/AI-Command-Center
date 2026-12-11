import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, runUntil } from './helpers.ts';
import { runCommand } from '../src/commands.ts';

const firstPending = (s: ReturnType<typeof setup>['store']['state']) =>
  s.approvalOrder.map((id) => s.approvals[id]).find((a) => a.status === 'pending');

test('a task that requires approval cannot be completed without it', () => {
  const { store, engine } = setup();
  assert.ok(runUntil(engine, () => !!firstPending(store.state)), 'simulation should request an approval');
  const a = firstPending(store.state)!;
  const task = store.state.tasks[a.taskId!];
  assert.equal(task.status, 'awaiting_approval');
  const r = runCommand(store, { type: 'move_task', taskId: task.id, to: 'completed' });
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /approval/);
});

test('agents can never resolve approvals; only the Founder can', () => {
  const { store, engine } = setup();
  runUntil(engine, () => !!firstPending(store.state));
  const a = firstPending(store.state)!;
  const r = store.dispatch([{ type: 'approval.resolved', source: 'simulated', actor: 'agent:director', payload: { approvalId: a.id, decision: 'approved' } }]);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /Only the Founder/);
});

test('Founder approval completes the task in one click; the record is kept', () => {
  const { store, engine } = setup();
  runUntil(engine, () => !!firstPending(store.state));
  const a = firstPending(store.state)!;
  const r = runCommand(store, { type: 'resolve_approval', approvalId: a.id, decision: 'approved' });
  assert.ok(r.ok);
  assert.equal(store.state.approvals[a.id].status, 'approved');
  assert.equal(store.state.tasks[a.taskId!].status, 'completed');
  assert.equal(runCommand(store, { type: 'resolve_approval', approvalId: a.id, decision: 'rejected' }).ok, false, 'cannot resolve twice');
});

test('Founder rejection sends the task back to In Progress with the reason', () => {
  const { store, engine } = setup(':memory:', 11);
  runUntil(engine, () => !!firstPending(store.state));
  const a = firstPending(store.state)!;
  assert.ok(runCommand(store, { type: 'resolve_approval', approvalId: a.id, decision: 'rejected', note: 'Needs a second pass' }).ok);
  assert.equal(store.state.tasks[a.taskId!].status, 'in_progress');
  assert.equal(store.state.approvals[a.id].note, 'Needs a second pass');
});

test('VERIFIED evidence can only come from an automatic, passing, system-observed check', () => {
  const { store } = setup();
  const taskId = store.state.taskOrder[0];
  const ev = (over: object) => ({ id: 'e', label: 'VERIFIED' as const, summary: 's', by: 'founder' as const, ts: new Date().toISOString(), source: 'live' as const, ...over });
  assert.equal(store.dispatch([{ type: 'evidence.added', source: 'live', actor: 'founder', payload: { taskId, evidence: ev({}) } }]).ok, false);
  assert.equal(store.dispatch([{ type: 'evidence.added', source: 'live', actor: 'system', payload: { taskId, evidence: ev({ proof: { kind: 'test-run', command: 'npm test', exitCode: 1 } }) } }]).ok, false);
  assert.equal(store.dispatch([{ type: 'evidence.added', source: 'live', actor: 'system', payload: { taskId, evidence: ev({ proof: { kind: 'test-run', command: 'npm test', exitCode: 0 } }) } }]).ok, true);
});

test('the $0 ceiling refuses any billed usage until a spending approval is granted', () => {
  const { store } = setup();
  const billed = { type: 'usage.recorded' as const, source: 'live' as const, actor: 'system' as const, payload: { agentId: 'director', requests: 1, durationMs: 10, tokens: 100, costUsd: 0.01 } };
  const r = store.dispatch([billed]);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /ceiling/);
  store.dispatch([{ type: 'approval.requested', source: 'live', actor: 'system', payload: { approval: { id: 'A-SPEND', kind: 'spending', title: 'Allow $0.05', rationale: 'test', amountUsd: 0.05, requestedBy: 'system', requestedAt: new Date().toISOString(), source: 'live' } } }]);
  assert.ok(runCommand(store, { type: 'resolve_approval', approvalId: 'A-SPEND', decision: 'approved' }).ok);
  assert.ok(store.dispatch([billed]).ok);
  assert.equal(store.state.spentUsd, 0.01);
});
