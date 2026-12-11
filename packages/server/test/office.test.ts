import { test } from 'node:test';
import assert from 'node:assert/strict';
import { officePlacements } from '@acc/shared';
import type { Agent } from '@acc/shared';
import { setup, runUntil } from './helpers.ts';
import { runCommand } from '../src/commands.ts';

test('office placement follows journal state only: same state, same placement', () => {
  const { store, engine } = setup();
  for (let i = 0; i < 200; i++) engine.step();
  const a = officePlacements(store.state);
  const b = officePlacements(store.state);
  assert.deepEqual(a, b);
});

test('every bot location is explained by its presence and task status', () => {
  const { store, engine } = setup();
  let checked = 0;
  for (let i = 0; i < 800; i++) {
    engine.step();
    const s = store.state;
    const pl = officePlacements(s);
    for (const id of s.agentOrder) {
      const p = s.presence[id];
      const task = p?.taskId ? s.tasks[p.taskId] : undefined;
      const z = pl[id].zone;
      const act = p?.activity ?? 'idle';
      if (act === 'idle') assert.equal(z, 'lounge');
      if (act === 'blocked') assert.equal(z, 'blocked');
      if (act === 'planning') assert.equal(z, 'meeting');
      if (['coding', 'researching', 'designing'].includes(act)) assert.equal(z, 'desk');
      if (z === 'door') { assert.equal(act, 'reviewing'); assert.equal(task?.status, 'awaiting_approval'); }
      if (z === 'review') assert.ok(act === 'reviewing' || (act === 'waiting' && task?.status === 'in_review'));
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test('the simulation visits the review table, the Founder door, the desks and the lounge', () => {
  const { store, engine } = setup();
  const seen = new Set<string>();
  runUntil(engine, () => {
    for (const p of Object.values(officePlacements(store.state))) seen.add(p.zone);
    return ['desk', 'review', 'door', 'lounge', 'meeting'].every((z) => seen.has(z));
  }, 3000);
  for (const z of ['desk', 'review', 'door', 'lounge', 'meeting']) assert.ok(seen.has(z), `never reached ${z}`);
});

test('bots in the same zone get distinct slots', () => {
  const { store, engine } = setup();
  for (let i = 0; i < 400; i++) {
    engine.step();
    const pl = Object.values(officePlacements(store.state));
    const keys = pl.map((p) => `${p.zone}:${p.slot}`);
    assert.equal(new Set(keys).size, keys.length);
  }
});

test('adding an agent to the registry adds a desk and a bot, with no code change', () => {
  const { store } = setup();
  const before = store.state.agentOrder.length;
  const agent: Agent = {
    id: 'scout', name: 'Scout', provider: 'Simulation', roleLabel: 'Test agent', capabilities: ['research'], color: '#22aaee',
    source: 'simulated', enabled: true, quota: { kind: 'unknown' }, costPerRequestUsd: 0, limitations: [],
  };
  assert.ok(store.dispatch([{ type: 'agent.registered', source: 'simulated', actor: 'system', payload: { agent } }]).ok);
  const pl = officePlacements(store.state);
  assert.equal(Object.keys(pl).length, before + 1);
  assert.equal(pl.scout.zone, 'lounge');
});

test('a disabled agent is shown offline at its desk', () => {
  const { store } = setup();
  assert.ok(runCommand(store, { type: 'set_agent_enabled', agentId: 'designer', enabled: false }).ok);
  const pl = officePlacements(store.state);
  assert.equal(pl.designer.zone, 'offline');
  assert.equal(pl.designer.slot, store.state.agentOrder.indexOf('designer'));
});

test('agents are named by the real AI first, nickname second, driven by the registry', async () => {
  const { actorName, agentFullName } = await import('@acc/shared');
  const { store } = setup();
  const s = store.state;
  assert.equal(actorName(s, 'agent:developer'), 'Claude (Forge)');
  assert.equal(actorName(s, 'agent:director'), 'ChatGPT (Atlas)');
  assert.equal(actorName(s, 'agent:researcher'), 'Gemini (Lumen)');
  // An extra agent with no real counterpart keeps just its nickname; it is never given a real name.
  assert.equal(s.agents.designer.realName, undefined);
  assert.equal(agentFullName(s.agents.designer), 'Prism');
  for (const id of s.agentOrder) assert.equal(s.agents[id].source, 'simulated');
});

test('an older journal gets real names by an appended profile update, once', async () => {
  const { syncAgentProfiles } = await import('../src/seed.ts');
  const { store } = setup();
  // Simulate a journal created before real names existed.
  const old = { ...store.state.agents.developer };
  delete old.realName;
  assert.ok(store.dispatch([{ type: 'agent.registered', source: 'simulated', actor: 'system', payload: { agent: { ...old, enabled: false } } }]).ok);
  assert.equal(store.state.agents.developer.realName, undefined);
  const before = store.journal.count();
  assert.equal(syncAgentProfiles(store), 1);
  assert.equal(store.state.agents.developer.realName, 'Claude');
  assert.equal(store.state.agents.developer.enabled, false, 'enabled state is kept');
  assert.equal(store.journal.count(), before + 1, 'appended, nothing edited');
  assert.equal(syncAgentProfiles(store), 0, 'second run writes nothing');
});
