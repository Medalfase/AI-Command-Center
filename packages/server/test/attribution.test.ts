import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { describeEvent, effectiveActor } from '@acc/shared';
import { setup, runUntil } from './helpers.ts';
import { createApp } from '../src/http.ts';
import { runCommand } from '../src/commands.ts';

const pending = (s: ReturnType<typeof setup>['store']['state']) =>
  s.approvalOrder.map((id) => s.approvals[id]).find((a) => a.status === 'pending');

test('a check run through a server started for automated checks writes no event as the Founder', async () => {
  const { store, engine } = setup();
  runUntil(engine, () => !!pending(store.state));
  const server = createApp(store, engine, undefined, { commandActor: 'automated-check' }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: object) => fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  try {
    const before = store.journal.count();
    // Everything the UI check does: pause, move a card, resume, approve, message.
    assert.ok((await post({ type: 'pause_all' })).ok);
    const t = Object.values(store.state.tasks).find((x) => x.status === 'backlog' || x.status === 'planned')!;
    assert.ok((await post({ type: 'move_task', taskId: t.id, to: t.status === 'backlog' ? 'planned' : 'backlog' })).ok);
    assert.ok((await post({ type: 'resume_all' })).ok);
    assert.ok((await post({ type: 'resolve_approval', approvalId: pending(store.state)!.id, decision: 'approved' })).ok);
    assert.ok((await post({ type: 'message_team', text: 'check' })).ok);
    const written = store.journal.since(before).filter((e) => !e.actor.startsWith('agent:'));
    assert.ok(written.length >= 5);
    assert.equal(written.filter((e) => e.actor === 'founder').length, 0, 'no event may be attributed to the Founder');
    assert.ok(written.every((e) => e.actor === 'automated-check'));
    assert.equal((await (await fetch(`${base}/api/state`)).json()).commandActor, 'automated-check');
  } finally {
    engine.dispose();
    server.closeAllConnections();
    server.close();
  }
});

test('the default server still records the real Founder as the Founder', () => {
  const { store } = setup();
  assert.ok(runCommand(store, { type: 'pause_all' }).ok);
  assert.equal(store.journal.since(0).at(-1)!.actor, 'founder');
});

test('a correction re-attributes earlier events without editing them, and History describes them as checks', () => {
  const { store, engine } = setup();
  runUntil(engine, () => !!pending(store.state));
  runCommand(store, { type: 'pause_all' });
  const seq = store.state.seq;
  const rowBefore = JSON.stringify(store.journal.since(seq - 1)[0]);
  const r = store.dispatch([{ type: 'journal.annotated', source: 'live', actor: 'system', payload: { seqs: [seq], attributedTo: 'automated-check', note: 'Made during testing, not by the Founder.' } }]);
  assert.ok(r.ok);
  const ev = store.journal.since(seq - 1)[0];
  assert.equal(JSON.stringify(ev), rowBefore, 'the stored row is unchanged (append-only)');
  assert.equal(ev.actor, 'founder');
  assert.equal(effectiveActor(store.state, ev), 'automated-check');
  assert.match(describeEvent(store.state, ev), /^Automated check paused/);
});

test('only the system can append corrections, and only for events that exist', () => {
  const { store } = setup();
  const draft = (actor: 'founder' | 'system', seqs: number[]) => ({ type: 'journal.annotated' as const, source: 'live' as const, actor, payload: { seqs, attributedTo: 'automated-check' as const, note: 'x' } });
  assert.equal(store.dispatch([draft('founder', [1])]).ok, false);
  assert.equal(store.dispatch([draft('system', [store.state.seq + 5])]).ok, false);
  assert.equal(store.dispatch([draft('system', [1])]).ok, true);
});
