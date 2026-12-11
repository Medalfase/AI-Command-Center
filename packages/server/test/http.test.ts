import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { setup } from './helpers.ts';
import { createApp } from '../src/http.ts';

test('HTTP API: snapshot, refused command with reason, Pause All, and SSE stream', async () => {
  const { store, engine } = setup();
  const server = createApp(store, engine).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const snap = await (await fetch(`${base}/api/state`)).json();
    assert.equal(snap.state.agentOrder.length, 4);

    const taskId = snap.state.taskOrder[0];
    const bad = await fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify({ type: 'move_task', taskId, to: 'completed' }) });
    assert.equal(bad.status, 409);
    assert.match((await bad.json()).error, /cannot move/);

    const ctrl = new AbortController();
    const stream = await fetch(`${base}/api/stream?after=${store.state.seq}`, { signal: ctrl.signal });
    const reader = stream.body!.getReader();
    const ok = await fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify({ type: 'pause_all' }) });
    assert.equal(ok.status, 200);
    let text = '';
    while (!text.includes('system.paused')) text += new TextDecoder().decode((await reader.read()).value);
    assert.match(text, /"source":"live"/);
    assert.match(text, /"actor":"founder"/);
    ctrl.abort();
    assert.equal(store.state.paused, true);
  } finally {
    engine.dispose();
    server.closeAllConnections();
    server.close();
  }
});
