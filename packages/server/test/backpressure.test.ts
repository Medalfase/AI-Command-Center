import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officePlacements, openApprovals, waitingForFounder } from '@acc/shared';
import { runCommand } from '../src/commands.ts';
import { setup } from './helpers.ts';

test('with the Founder away, open approval requests never pass the cap', () => {
  const { store, engine } = setup();
  for (let i = 0; i < 3000; i++) engine.step();
  assert.ok(openApprovals(store.state) <= engine.approvalCap, `${openApprovals(store.state)} open`);
  assert.ok(waitingForFounder(store.state, engine.approvalCap), 'the cap was reached');
});

test('at the cap nobody starts new work; idle bots show they are waiting for the Founder', () => {
  const { store, engine } = setup();
  for (let i = 0; i < 3000 && !waitingForFounder(store.state, engine.approvalCap); i++) engine.step();
  for (let i = 0; i < 300; i++) engine.step(); // let work in progress drain
  const seq = store.state.seq;
  for (let i = 0; i < 300; i++) engine.step();
  const after = store.journal.since(seq);
  assert.equal(after.filter((e) => e.type === 'task.moved' && (e.payload as { to: string }).to === 'in_progress' && (e.payload as { from: string }).from === 'planned').length, 0, 'no new starts');
  assert.equal(after.filter((e) => e.type === 'approval.requested').length, 0, 'no new requests');
  const pl = officePlacements(store.state, { approvalCap: engine.approvalCap });
  const idle = store.state.agentOrder.filter((id) => store.state.presence[id].activity === 'idle');
  assert.ok(idle.length > 0);
  assert.ok(idle.every((id) => pl[id].waitingForFounder && /Waiting for the Founder/.test(pl[id].reason)));
});

test('work resumes as the Founder decides requests', () => {
  const { store, engine } = setup();
  for (let i = 0; i < 3000 && !waitingForFounder(store.state, engine.approvalCap); i++) engine.step();
  for (const id of [...store.state.approvalOrder]) if (store.state.approvals[id].status === 'pending') runCommand(store, { type: 'resolve_approval', approvalId: id, decision: 'approved' });
  const seq = store.state.seq;
  for (let i = 0; i < 400; i++) engine.step();
  assert.ok(store.journal.since(seq).some((e) => e.type === 'task.moved' && (e.payload as { to: string }).to === 'in_progress'), 'agents started work again');
});

test('"Reject all simulated requests" is the Founder\'s decision on each simulated request, and nothing else', () => {
  const { store, engine } = setup();
  engine.approvalCap = 0; // no limit, to pile some up
  for (let i = 0; i < 1500 && openApprovals(store.state) < 8; i++) engine.step();
  // One real request must be left alone.
  assert.ok(store.dispatch([{ type: 'approval.requested', source: 'live', actor: 'system', payload: { approval: { id: 'A-REAL', kind: 'deployment', title: 'Real one', rationale: 'x', requestedBy: 'system', requestedAt: new Date().toISOString(), source: 'live' } } }]).ok);
  const simPending = store.state.approvalOrder.filter((id) => store.state.approvals[id].status === 'pending' && store.state.approvals[id].source === 'simulated');
  const before = store.journal.count();
  assert.ok(runCommand(store, { type: 'reject_simulated_approvals' }).ok);
  for (const id of simPending) assert.equal(store.state.approvals[id].status, 'rejected');
  assert.equal(store.state.approvals['A-REAL'].status, 'pending');
  const added = store.journal.since(before);
  const resolved = added.filter((e) => e.type === 'approval.resolved');
  assert.equal(resolved.length, simPending.length);
  assert.ok(added.every((e) => e.actor === 'founder' && e.source === 'live'));
  assert.ok(resolved.every((e) => (e.payload as { decision: string }).decision === 'rejected'));
  assert.ok(store.journal.count() > before, 'appended, nothing removed');
  assert.equal(runCommand(store, { type: 'reject_simulated_approvals' }).ok, false, 'nothing left to reject');
});
