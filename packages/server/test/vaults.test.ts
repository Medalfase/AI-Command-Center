import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { KnowledgeSourceConfig } from '@acc/shared';
import { readAll, readSource, sensitiveKinds } from '../src/knowledge.ts';
import { createApp } from '../src/http.ts';
import { runCommand } from '../src/commands.ts';
import { makeNotesVault } from './vault-fixture.ts';
import { setup } from './helpers.ts';

const notes = (root: string, id = 'n', access: 'read' | 'preview' | 'none' = 'read'): KnowledgeSourceConfig => ({ id, name: `Notes ${id}`, kind: 'notes', path: root, access, officialBranch: 'main' });

function snapshot(dir: string): string {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isSymbolicLink()) { out.push(`link ${p}`); continue; }
      if (e.isDirectory()) { walk(p); continue; }
      const st = statSync(p);
      out.push(`${p} ${st.size} ${st.mtimeMs} ${createHash('sha1').update(readFileSync(p)).digest('hex')}`);
    }
  };
  walk(dir);
  return out.sort().join('\n');
}

const writeConfig = (list: KnowledgeSourceConfig[]) => {
  const file = join(mkdtempSync(join(tmpdir(), 'acc-kcfg-')), 'sources.json');
  writeFileSync(file, JSON.stringify(list));
  return file;
};

test('a notes vault lists Markdown notes only, with title, folder, modified date and provenance', () => {
  const { root } = makeNotesVault();
  const v = readSource(notes(root));
  const titles = v.notes!.map((n) => n.title).sort();
  assert.deepEqual(titles, ['Chord ideas', 'Home', 'Inner note', 'Setup', 'Untitled']);
  const chord = v.notes!.find((n) => n.title === 'Chord ideas')!;
  assert.equal(chord.folder, 'ideas');
  assert.equal(chord.tags, 'music, ideas');
  assert.equal(chord.source.file, 'ideas/Chord ideas.md');
  assert.equal(chord.source.branch, '(not git)');
  assert.ok(!Number.isNaN(Date.parse(chord.modified)));
  const all = JSON.stringify(v);
  for (const hidden of ['HIDDEN OBSIDIAN', 'HIDDEN MODULE', 'HIDDEN VAR', 'HIDDEN SECRETS FILE', 'HIDDEN_CODE', 'link.md']) assert.ok(!all.includes(hidden), hidden);
});

test('a vault nested inside another is listed once, under its own source', () => {
  const { root, nested } = makeNotesVault();
  const all = [notes(root, 'outer'), notes(nested, 'inner')];
  const outer = readSource(all[0], { all });
  const inner = readSource(all[1], { all });
  assert.deepEqual(outer.nestedSources, ['nested-vault']);
  assert.ok(!outer.notes!.some((n) => n.title === 'Inner note'));
  assert.deepEqual(inner.notes!.map((n) => n.title), ['Inner note']);
});

test('a note that looks like it holds a secret stops the whole vault: nothing is shown', () => {
  for (const kind of ['key', 'card'] as const) {
    const { root } = makeNotesVault({ secret: kind });
    const v = readSource(notes(root));
    assert.ok(v.stopped, kind);
    assert.equal(v.notes, undefined);
    assert.deepEqual(v.stopped!.files, [kind === 'key' ? 'ideas/Leaky.md' : 'ideas/Card.md']);
    assert.ok(!JSON.stringify(v).includes('sk-ant') && !JSON.stringify(v).includes('4111'));
  }
});

test('placeholders and environment lookups in docs are not mistaken for secrets', () => {
  assert.deepEqual(sensitiveKinds('password: <your-password>\napi_key = os.environ["KEY"]\nAPI_KEY=$API_KEY'), []);
  assert.deepEqual(sensitiveKinds('password: hunter2hunter2'), ['password or key value']);
  assert.deepEqual(sensitiveKinds('-----BEGIN OPENSSH PRIVATE KEY-----'), ['private key']);
  assert.deepEqual(sensitiveKinds('Order 1234 5678 9012 3456'), [], 'fails the card checksum');
});

test('reading notes changes nothing in the vault', () => {
  const { root } = makeNotesVault();
  const before = snapshot(root);
  readSource(notes(root));
  assert.equal(snapshot(root), before);
});

test('preview lists file names only; none never opens the folder', () => {
  const { root } = makeNotesVault();
  const p = readSource(notes(root, 'n', 'preview'));
  assert.equal(p.notes, undefined);
  assert.ok(p.previewFiles!.includes('ideas/Chord ideas.md'));
  const n = readSource(notes('/no/such/folder', 'n', 'none'));
  assert.equal(n.error, undefined);
});

test('connect / preview / revoke are Founder actions in the journal and override the registry', async () => {
  const { root } = makeNotesVault();
  const config = writeConfig([notes(root, 'n')]);
  const cacheDir = mkdtempSync(join(tmpdir(), 'acc-kcache-'));
  const { store, engine } = setup();
  const server = createApp(store, engine, undefined, { knowledgeConfig: config, knowledgeCache: cacheDir }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async () => (await (await fetch(`${base}/api/knowledge`)).json()).sources[0];
  const post = async (body: object) => (await fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify(body) })).json();
  try {
    const first = await get();
    assert.equal(first.access, 'read');
    assert.equal(first.notes.length, 5);
    assert.ok(existsSync(join(cacheDir, 'n.json')), 'index cached in the data folder');
    assert.ok((await get()).cached);

    assert.ok((await post({ type: 'set_knowledge_access', sourceId: 'n', access: 'none' })).ok);
    assert.ok(!existsSync(join(cacheDir, 'n.json')), 'revoking removes the local index');
    const revoked = await get();
    assert.equal(revoked.access, 'none');
    assert.equal(revoked.notes, undefined);
    assert.match(revoked.accessSetBy, /Founder in the journal/);
    const ev = store.journal.since(0).filter((e) => e.type === 'knowledge.access');
    assert.equal(ev.length, 1);
    assert.equal(ev[0].actor, 'founder');
    assert.equal(ev[0].source, 'live');
    assert.ok(!JSON.stringify(store.journal.since(0)).includes('Chord ideas'), 'no vault content in the journal');

    assert.ok((await post({ type: 'set_knowledge_access', sourceId: 'n', access: 'read' })).ok);
    assert.equal((await get()).notes.length, 5);
    assert.equal((await post({ type: 'set_knowledge_access', sourceId: 'unknown', access: 'read' })).ok, false);
  } finally { engine.dispose(); server.closeAllConnections(); server.close(); }
});

test('a check harness changing access is recorded as automated-check', () => {
  const { store } = setup();
  const r = runCommand(store, { type: 'set_knowledge_access', sourceId: 'n', access: 'preview' }, 'automated-check', () => ({ name: 'Notes' }));
  assert.ok(r.ok);
  const e = store.journal.since(0).at(-1)!;
  assert.equal(e.actor, 'automated-check');
});

test('each vault stays separate in the data', () => {
  const a = makeNotesVault();
  const b = makeNotesVault();
  const views = readAll(writeConfig([notes(a.root, 'a'), notes(b.root, 'b')]));
  assert.deepEqual(views.map((v) => v.id), ['a', 'b']);
  assert.ok(views.every((v) => v.notes!.every((n) => !n.source.file.startsWith('/'))));
});
