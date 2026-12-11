import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { spendCeiling } from '@acc/shared';
import { createApp } from '../src/http.ts';
import { runCommand } from '../src/commands.ts';
import { runUntil, setup } from './helpers.ts';

test('the hard $0 ceiling holds: nothing is spent, any billed use is refused, only an approved spending request raises it', () => {
  const { store, engine } = setup();
  runUntil(engine, () => false, 800);
  assert.equal(store.state.spentUsd, 0);
  assert.equal(spendCeiling(store.state), 0);
  for (const actor of ['system', 'founder', 'agent:director'] as const) {
    const r = store.dispatch([{ type: 'usage.recorded', source: actor === 'agent:director' ? 'simulated' : 'live', actor, payload: { agentId: 'director', requests: 1, durationMs: 1, tokens: 1, costUsd: 0.001 } }]);
    assert.equal(r.ok, false, actor);
  }
  // A spending request the Founder rejects changes nothing.
  assert.ok(store.dispatch([{ type: 'approval.requested', source: 'simulated', actor: 'agent:director', payload: { approval: { id: 'A-SPEND', kind: 'spending', title: 'Spend $5', rationale: 'test', amountUsd: 5, requestedBy: 'agent:director', requestedAt: new Date().toISOString(), source: 'simulated' } } }]).ok);
  assert.ok(runCommand(store, { type: 'resolve_approval', approvalId: 'A-SPEND', decision: 'rejected' }).ok);
  assert.equal(spendCeiling(store.state), 0);
  assert.equal(store.state.baseSpendCeilingUsd, 0);
});

test('usage totals by project add up to the usage that names a project', () => {
  const { store, engine } = setup();
  runUntil(engine, () => false, 600);
  const events = store.journal.since(0).filter((e) => e.type === 'usage.recorded');
  const withProject = events.filter((e) => (e.payload as { projectId?: string }).projectId);
  assert.ok(withProject.length > 0);
  const byProject = Object.values(store.state.usageByProject).reduce((n, u) => n + u.requests, 0);
  assert.equal(byProject, withProject.length);
  const byAgent = Object.values(store.state.usage).reduce((n, u) => n + u.requests, 0);
  assert.equal(byAgent, events.length);
});

test('the operations endpoint reports observed counts and no providers', async () => {
  const { store, engine } = setup();
  runUntil(engine, () => false, 100);
  const server = createApp(store, engine, undefined, { stallMs: 45_000 }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const ops = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ops`)).json();
    assert.equal(ops.journal.total, store.journal.count());
    assert.equal(ops.journal.byType.reduce((n: number, t: { n: number }) => n + t.n, 0), store.journal.count());
    assert.equal(ops.providersConnected, 0);
    assert.equal(ops.watchdog.stallMs, 45_000);
    assert.equal(ops.engine.mode, 'simulation');
  } finally { engine.dispose(); server.closeAllConnections(); server.close(); }
});

test('every agent message is journaled and marked simulated', () => {
  const { store, engine } = setup();
  runUntil(engine, () => false, 400);
  const msgs = store.state.messages.filter((m) => m.from.startsWith('agent:'));
  assert.ok(msgs.length > 10);
  assert.ok(msgs.every((m) => m.source === 'simulated'));
  const journaled = new Set(store.journal.since(0).filter((e) => e.type === 'message.sent').map((e) => (e.payload as { message: { id: string } }).message.id));
  assert.ok(msgs.every((m) => journaled.has(m.id)));
});
