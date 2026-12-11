import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { setup, tempDb, runUntil } from './helpers.ts';
import { runCommand } from '../src/commands.ts';
import { Journal } from '../src/journal.ts';
import { Store } from '../src/store.ts';
import { SimulationEngine } from '../src/engine.ts';

test('Pause All halts the engine: no agent events are written while paused', async () => {
  const { store, engine } = setup();
  engine.start();
  await sleep(60);
  assert.ok(store.journal.count() > 20, 'engine should be producing events');
  assert.ok(runCommand(store, { type: 'pause_all' }).ok);
  assert.equal(engine.running, false, 'timer stopped');
  const at = store.journal.count();
  await sleep(60);
  assert.equal(engine.step(), 0, 'manual steps do nothing while paused');
  assert.equal(store.journal.count(), at, 'journal unchanged while paused');
  engine.dispose();
});

test('agent events are refused by the store while paused, even if something tries to write them', () => {
  const { store } = setup();
  runCommand(store, { type: 'pause_all' });
  const r = store.dispatch([{ type: 'agent.activity', source: 'simulated', actor: 'agent:developer', payload: { agentId: 'developer', activity: 'coding' } }]);
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /Paused/);
});

test('the Founder keeps control while paused (approvals still work) and resume restarts the engine', async () => {
  const { store, engine } = setup();
  runUntil(engine, () => store.state.approvalOrder.length > 0);
  engine.start();
  runCommand(store, { type: 'pause_all' });
  const a = store.state.approvals[store.state.approvalOrder[0]];
  assert.ok(runCommand(store, { type: 'resolve_approval', approvalId: a.id, decision: 'approved' }).ok);
  assert.ok(runCommand(store, { type: 'resume_all' }).ok);
  assert.equal(engine.running, true);
  const at = store.journal.count();
  await sleep(40);
  assert.ok(store.journal.count() > at);
  engine.dispose();
});

test('Pause All survives a restart: a paused system comes back paused and the engine stays idle', () => {
  const path = tempDb();
  const first = setup(path);
  runCommand(first.store, { type: 'pause_all' });
  first.engine.dispose();
  first.journal.close();
  const journal = new Journal(path);
  const store = new Store(journal);
  const engine = new SimulationEngine(store, { tickMs: 5 });
  engine.start();
  assert.equal(store.state.paused, true);
  assert.equal(engine.running, false);
  engine.dispose();
  journal.close();
});

test('disabling an agent stops it from acting', () => {
  const { store, engine } = setup();
  runCommand(store, { type: 'set_agent_enabled', agentId: 'developer', enabled: false });
  const at = store.journal.count();
  runUntil(engine, () => false, 300);
  const fromDev = store.journal.since(at).filter((e) => e.actor === 'agent:developer');
  assert.equal(fromDev.length, 0);
});
