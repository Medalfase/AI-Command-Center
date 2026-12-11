import { test } from 'node:test';
import assert from 'node:assert/strict';
import { healthOf, officePlacements } from '@acc/shared';
import { runCommand } from '../src/commands.ts';
import { Watchdog } from '../src/watchdog.ts';
import { runUntil, setup } from './helpers.ts';

function working() {
  const env = setup();
  runUntil(env.engine, () => Object.values(env.store.state.tasks).some((t) => t.status === 'in_progress' && t.assignee));
  const t = Object.values(env.store.state.tasks).find((t) => t.status === 'in_progress' && t.assignee)!;
  return { ...env, agentId: t.assignee! };
}

test('honest states: ACTIVE, WAITING, PAUSED, DISCONNECTED, UNKNOWN', () => {
  const { store, agentId } = working();
  const s = store.state;
  assert.equal(healthOf(s, agentId), store.state.presence[agentId].activity === 'waiting' ? 'WAITING' : 'ACTIVE');
  const idle = s.agentOrder.find((id) => !s.lastSeen[id]);
  if (idle) assert.equal(healthOf(s, idle), 'UNKNOWN');
  runCommand(store, { type: 'pause_all' });
  assert.equal(healthOf(store.state, agentId), 'PAUSED');
  runCommand(store, { type: 'resume_all' });
  runCommand(store, { type: 'set_agent_enabled', agentId, enabled: false });
  assert.equal(healthOf(store.state, agentId), 'DISCONNECTED');
});

test('the watchdog notices a quiet agent with work, sends it to the help desk, and notices it come back', () => {
  const { store, engine, agentId } = working();
  const dog = new Watchdog(store, { stallMs: 30_000 });
  const t0 = Date.now();
  assert.equal(dog.check(t0), 0, 'nothing is stalled yet');
  engine.simulateStall(agentId, 60_000);
  for (let i = 0; i < 50; i++) engine.step();
  assert.equal(dog.check(t0 + 10_000), 0, 'quiet for 10 s is not a stall');
  assert.ok(dog.check(t0 + 31_000 + (Date.now() - t0)) >= 1);
  assert.equal(healthOf(store.state, agentId), 'STALLED');
  const p = officePlacements(store.state)[agentId];
  assert.equal(p.zone, 'blocked');
  assert.ok(p.stalled);
  assert.match(p.reason, /Stalled/);
  const ev = store.journal.since(0).filter((e) => e.type === 'agent.health');
  assert.ok(ev.length >= 1 && ev.every((e) => e.actor === 'system'));
  // It comes back: the engine acts for it again, the watchdog journals the recovery.
  engine.simulateStall(agentId, 0);
  runUntil(engine, () => store.state.lastSeen[agentId] > store.state.stalled[agentId].since, 500);
  assert.ok(dog.check() >= 1);
  assert.notEqual(healthOf(store.state, agentId), 'STALLED');
  assert.ok(store.journal.since(0).some((e) => e.type === 'agent.health' && (e.payload as { agentId: string; status: string }).agentId === agentId && (e.payload as { status: string }).status === 'recovered'));
});

test('a pause or a restart is not mistaken for a stall', () => {
  const { store, agentId } = working();
  const dog = new Watchdog(store, { stallMs: 1000 });
  runCommand(store, { type: 'pause_all' });
  assert.equal(dog.check(Date.now() + 60_000), 0, 'nothing while paused');
  runCommand(store, { type: 'resume_all' });
  assert.equal(dog.check(Date.now() + 500), 0, 'the clock restarts at resume');
  const fresh = new Watchdog(store, { stallMs: 1000 });
  fresh.start(60_000);
  assert.equal(fresh.check(Date.now() + 200), 0, 'a just-started watchdog waits a full period');
  fresh.stop();
  assert.ok(agentId);
});

test('agents cannot report their own health', () => {
  const { store } = setup();
  const r = store.dispatch([{ type: 'agent.health', source: 'simulated', actor: 'agent:director', payload: { agentId: 'director', status: 'recovered', reason: 'fine' } }]);
  assert.equal(r.ok, false);
});
