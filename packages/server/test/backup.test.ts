import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { replay } from '@acc/shared';
import { readBackup, restoreBackup, writeBackup } from '../src/backup.ts';
import { createApp } from '../src/http.ts';
import { runCommand } from '../src/commands.ts';
import { runUntil, setup, tempDb } from './helpers.ts';

const dir = () => mkdtempSync(join(tmpdir(), 'acc-backup-'));

test('a backup restored into a fresh database rebuilds identical state', () => {
  const { store, engine } = setup(tempDb());
  runUntil(engine, () => false, 400);
  runCommand(store, { type: 'set_agent_scope', agentId: 'designer', scope: { kinds: ['design'], projects: 'all', sources: [] } });
  const cfg = join(dir(), 'sources.json');
  writeFileSync(cfg, JSON.stringify([{ id: 'x', name: 'X', kind: 'notes', path: '/nowhere', access: 'none' }]));
  const b = writeBackup(store, dir(), { 'knowledge-sources.json': cfg });
  assert.ok(b.events > 400);
  const fresh = join(dir(), 'restored.db');
  const r = restoreBackup(b.path, fresh);
  assert.equal(r.events, b.events);
  // Same state, event for event (compared as stored: JSON has no 'undefined' fields).
  const norm = (x: unknown) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(norm(r.state), norm(store.state));
  assert.deepEqual(norm(r.state), norm(replay(store.journal.since(0))));
  assert.deepEqual(r.settings['knowledge-sources.json'], JSON.parse(readFileSync(cfg, 'utf8')));
});

test('restore refuses to overwrite an existing database, and refuses a damaged backup', () => {
  const { store } = setup();
  const b = writeBackup(store, dir());
  const existing = tempDb();
  setup(existing);
  assert.throws(() => restoreBackup(b.path, existing), /already exists/);
  const body = JSON.parse(readFileSync(b.path, 'utf8'));
  body.events[0].payload.agent.name = 'Tampered';
  writeFileSync(b.path, JSON.stringify(body));
  assert.throws(() => readBackup(b.path), /Checksum/);
  assert.throws(() => restoreBackup(b.path, join(dir(), 'new.db')), /Checksum/);
});

test('"Back up now" writes a file in the data folder and journals it as the Founder\'s action', async () => {
  const { store, engine } = setup();
  const backupDir = dir();
  const server = createApp(store, engine, undefined, { backupDir }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const before = store.journal.count();
    const r = await (await fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify({ type: 'backup_now' }) })).json();
    assert.ok(r.ok);
    assert.ok(existsSync(join(backupDir, r.file)));
    assert.equal(readBackup(join(backupDir, r.file)).events.length, before);
    const ev = store.journal.since(0).at(-1)!;
    assert.equal(ev.type, 'backup.created');
    assert.equal(ev.actor, 'founder');
    const list = await (await fetch(`${base}/api/backups`)).json();
    assert.equal(list.backups.length, 1);
  } finally { engine.dispose(); server.closeAllConnections(); server.close(); }
});
