import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canRead, canTake, RISKY_KINDS, riskOf, scopeOf, widens } from '@acc/shared';
import { runCommand } from '../src/commands.ts';
import { runUntil, setup } from './helpers.ts';

test('default scope: everything the agent can do, all projects, no vaults', () => {
  const { store } = setup();
  const s = store.state;
  assert.deepEqual(scopeOf(s, 'developer'), { kinds: ['code', 'design'], projects: 'all', sources: [] });
  assert.match(canRead(s, 'developer', 'music-central-intel')!, /not allowed to read/);
});

test('the Founder narrows permissions; assigning outside them is refused with a reason', () => {
  const { store } = setup();
  const [p1, p2] = store.state.projectOrder;
  assert.ok(runCommand(store, { type: 'set_agent_scope', agentId: 'designer', scope: { kinds: ['design'], projects: [p1], sources: [] } }).ok);
  const s = store.state;
  assert.match(canTake(s, 'designer', 'code', p1)!, /not allowed code work/);
  assert.match(canTake(s, 'designer', 'design', p2)!, /not allowed to work on/);
  assert.equal(canTake(s, 'designer', 'design', p1), null);
  const r = runCommand(store, { type: 'create_task', projectId: p2, title: 'x', kind: 'design', priority: 'normal', assignee: 'designer' });
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /not allowed to work on/);
  const ev = store.journal.since(0).filter((e) => e.type === 'agent.scope_set');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].actor, 'founder');
});

test('a scope can never allow work the agent cannot do, or unknown projects', () => {
  const { store } = setup();
  assert.match((runCommand(store, { type: 'set_agent_scope', agentId: 'researcher', scope: { kinds: ['code'], projects: 'all', sources: [] } }) as { error: string }).error, /can’t do code/);
  assert.match((runCommand(store, { type: 'set_agent_scope', agentId: 'researcher', scope: { kinds: [], projects: ['nope'], sources: [] } }) as { error: string }).error, /Unknown project/);
});

test('agents cannot change permissions or do risky things directly', () => {
  const { store } = setup();
  const r = store.dispatch([{ type: 'agent.scope_set', source: 'simulated', actor: 'agent:director', payload: { agentId: 'director', scope: { kinds: ['plan', 'review'], projects: 'all', sources: ['x'] } } }]);
  assert.equal(r.ok, false);
  const p = store.dispatch([{ type: 'project.created', source: 'simulated', actor: 'agent:director', payload: { project: { id: 'new', name: 'New', kind: 'x', color: '#fff', description: '' } } }]);
  assert.equal(p.ok, false);
  assert.match((p as { error: string }).error, /request a Founder approval/);
});

test('every risky class has an approval kind, and widening is classed as risky', () => {
  const kinds = RISKY_KINDS.map((r) => r.kind).sort();
  assert.deepEqual(kinds, ['background_session', 'deployment', 'destructive', 'new_project', 'permission', 'spending']);
  const base = { kinds: ['code' as const], projects: ['a'], sources: [] };
  assert.equal(widens(base, { ...base, projects: 'all' }), true);
  assert.equal(widens(base, { ...base, sources: ['v'] }), true);
  assert.equal(widens(base, { ...base, kinds: [] }), false);
  const { store } = setup();
  assert.equal(riskOf(store.state, { type: 'usage.recorded', source: 'simulated', actor: 'agent:director', payload: { agentId: 'director', requests: 1, durationMs: 1, tokens: null, costUsd: 0.01 } }), 'spending');
});

test('an agent asks to widen its permissions; only the Founder\'s approval applies it', () => {
  const { store } = setup();
  const want = { kinds: ['research' as const, 'review' as const], projects: 'all' as const, sources: ['music-central-intel'] };
  const ask = store.dispatch([{ type: 'approval.requested', source: 'simulated', actor: 'agent:researcher', payload: { approval: {
    id: 'A-PERM', kind: 'permission', title: 'Let Lumen read Music Central', rationale: 'To summarise reports', requestedBy: 'agent:researcher',
    requestedAt: new Date().toISOString(), source: 'simulated', scopeChange: { agentId: 'researcher', scope: want } } } }]);
  assert.ok(ask.ok);
  assert.ok(canRead(store.state, 'researcher', 'music-central-intel'), 'not yet');
  assert.ok(runCommand(store, { type: 'resolve_approval', approvalId: 'A-PERM', decision: 'approved' }).ok);
  assert.equal(canRead(store.state, 'researcher', 'music-central-intel'), null);
  const set = store.journal.since(0).filter((e) => e.type === 'agent.scope_set').at(-1)!;
  assert.equal(set.actor, 'founder');
  assert.equal((set.payload as { approvalId?: string }).approvalId, 'A-PERM');
});

test('the simulation respects permissions: a forbidden agent never starts that work', () => {
  const { store, engine } = setup();
  assert.ok(runCommand(store, { type: 'set_agent_scope', agentId: 'developer', scope: { kinds: [], projects: 'all', sources: [] } }).ok);
  runUntil(engine, () => false, 600);
  const starts = store.journal.since(0).filter((e) => e.type === 'task.assigned' && (e.payload as { assignee?: string }).assignee === 'developer' && e.actor !== 'founder');
  const afterScope = starts.filter((e) => e.seq > store.journal.since(0).find((x) => x.type === 'agent.scope_set')!.seq);
  assert.equal(afterScope.length, 0);
});
