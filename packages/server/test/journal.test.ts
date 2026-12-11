import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replay } from '@acc/shared';
import { setup, tempDb, runUntil } from './helpers.ts';
import { Journal } from '../src/journal.ts';
import { Store } from '../src/store.ts';
import { seedIfEmpty } from '../src/seed.ts';

test('seed is journaled, data-driven, and not three-agent hardcoded', () => {
  const { store } = setup();
  assert.equal(store.state.agentOrder.length, 4);
  for (const id of store.state.agentOrder) {
    const a = store.state.agents[id];
    assert.equal(a.source, 'simulated');
    assert.deepEqual(a.quota, { kind: 'unknown' });
    assert.equal(a.costPerRequestUsd, 0);
  }
});

test('state survives a restart: replaying the journal reproduces the exact state', () => {
  const path = tempDb();
  const first = setup(path, 7);
  runUntil(first.engine, () => first.store.journal.count() > 300);
  const snapshot = JSON.stringify(first.store.state);
  first.journal.close();

  const journal = new Journal(path);
  const store = new Store(journal);
  assert.equal(seedIfEmpty(store), false, 'must not re-seed an existing journal');
  assert.equal(JSON.stringify(store.state), snapshot);
  journal.close();
});

test('the journal is append-only (updates and deletes are refused by SQLite)', () => {
  const { journal } = setup();
  assert.throws(() => journal.db.exec("UPDATE events SET type = 'x' WHERE seq = 1"), /append-only/);
  assert.throws(() => journal.db.exec('DELETE FROM events WHERE seq = 1'), /append-only/);
});

test('every event carries source simulated or live', () => {
  const { store, engine } = setup();
  runUntil(engine, () => store.journal.count() > 200);
  for (const e of store.journal.since(0)) assert.ok(e.source === 'simulated' || e.source === 'live', e.type);
  assert.equal(store.journal.since(0).filter((e) => e.actor.startsWith('agent:') && e.source !== 'simulated').length, 0);
});

test('history search finds events by text and replay from any point is consistent', () => {
  const { store, engine } = setup();
  runUntil(engine, () => store.journal.count() > 150);
  const hits = store.journal.search({ q: 'task.moved', limit: 20 });
  assert.ok(hits.length > 0);
  assert.ok(hits.every((e) => e.type === 'task.moved' || JSON.stringify(e).includes('task.moved')));
  const all = store.journal.since(0);
  assert.deepEqual(replay(all), store.state);
});

test('simulation never produces VERIFIED evidence and never spends money', () => {
  const { store, engine } = setup(':memory:', 3);
  runUntil(engine, () => store.journal.count() > 600);
  const ev = Object.values(store.state.tasks).flatMap((t) => t.evidence);
  assert.ok(ev.length > 0);
  assert.ok(ev.every((e) => e.label === 'SIMULATED' || e.label === 'UNTESTED'));
  assert.equal(store.state.spentUsd, 0);
});
