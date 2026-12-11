import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { isAllowedPath, readAll, readSource, parseProjectIndex } from '../src/knowledge.ts';
import { createApp } from '../src/http.ts';
import { makeVault } from './vault-fixture.ts';
import { setup } from './helpers.ts';

const cfg = (root: string, access: 'read' | 'preview' | 'none' = 'read') => ({ id: 'v', name: 'Test vault', kind: 'mci' as const, path: root, access, officialBranch: 'main' });

/** Every file (including .git) with its size, mtime and content hash. */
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

test('reads projects, decisions and reports with their source file, branch and commit', () => {
  const { root } = makeVault();
  const v = readSource(cfg(root));
  assert.equal(v.error, undefined);
  assert.deepEqual(v.projects!.map((p) => [p.name, p.status]), [['Alpha Synth', 'active'], ['Beta Drums', 'waiting-on-founder'], ['Gamma Tuner', 'paused']]);
  const alpha = v.projects![0];
  assert.equal(alpha.nextStep, 'Build the filter demo.');
  assert.equal(alpha.repo, 'example/alpha-synth');
  assert.equal(alpha.source.file, 'projects/alpha-synth/README.md');
  assert.equal(alpha.source.branch, 'side-branch');
  assert.match(alpha.source.commit, /^[0-9a-f]{7,}$/);
  assert.deepEqual(v.decisions!.map((d) => d.title), ['Approve the Alpha Synth demo', 'Pick a name for Beta Drums']);
  assert.deepEqual(v.reports!.map((r) => r.title), ['Report three'], 'README is skipped; the newer report exists only on main');
});

test('freshness is honest: not on the vault branch, behind main, uncommitted changes', () => {
  const { root } = makeVault();
  const f = readSource(cfg(root)).freshness!;
  assert.equal(f.branch, 'side-branch');
  assert.equal(f.behindOfficial, 1);
  assert.equal(f.uncommitted, 2, 'the new notes file and the symlinked card folder');
  assert.equal(f.warnings.length, 3);
  assert.match(f.warnings[0], /not on the vault’s branch “main”/);
  assert.match(f.warnings[1], /main has 1 newer commit/);
  assert.match(f.warnings[2], /2 uncommitted local changes/);
});

test('reading changes nothing in the vault, not even git’s index', () => {
  const { root } = makeVault();
  const before = snapshot(root);
  const statusBefore = execFileSync('git', ['-C', root, 'status', '--porcelain'], { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).toString();
  readSource(cfg(root));
  readSource(cfg(root));
  assert.equal(snapshot(root), before);
  assert.equal(execFileSync('git', ['-C', root, 'status', '--porcelain'], { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).toString(), statusBefore);
});

test('only the allowed paths can be read: never var/, symlinks, or anything outside', () => {
  const { root } = makeVault();
  assert.equal(isAllowedPath(root, 'projects/README.md'), true);
  assert.equal(isAllowedPath(root, 'var/private-recording.md'), false);
  assert.equal(isAllowedPath(root, 'projects/link-card/README.md'), false, 'symlink out of the vault');
  assert.equal(isAllowedPath(root, '../outside-secret.md'), false);
  assert.equal(isAllowedPath(root, 'README.md'), false);
  assert.equal(isAllowedPath(root, 'projects/alpha-synth/notes.txt'), false);
  const text = JSON.stringify(readSource(cfg(root)));
  assert.ok(!text.includes('MUST NOT BE READ'));
  assert.ok(!text.includes('SECRET OUTSIDE'));
});

test('a missing decision queue is reported as missing, not as empty', () => {
  const { root } = makeVault({ withQueue: false });
  const v = readSource(cfg(root));
  assert.equal(v.decisionQueueFile, null);
  assert.deepEqual(v.decisions, []);
});

test('access "none" never touches the folder; "preview" lists file names only', () => {
  const none = readSource(cfg('/definitely/not/here', 'none'));
  assert.equal(none.error, undefined);
  assert.equal(none.projects, undefined);
  const { root } = makeVault();
  const p = readSource(cfg(root, 'preview'));
  assert.equal(p.projects, undefined);
  assert.equal(p.freshness, undefined);
  assert.ok(p.previewFiles!.includes('projects/alpha-synth/README.md'));
  assert.ok(!p.previewFiles!.some((f) => f.startsWith('var/') || f.includes('link-card')));
});

test('the sources come from a config file; unknown access values are ignored', () => {
  const { root } = makeVault();
  const dir = mkdtempSync(join(tmpdir(), 'acc-kcfg-'));
  const file = join(dir, 'sources.json');
  writeFileSync(file, JSON.stringify([cfg(root), { ...cfg(root), id: 'bad', access: 'write' }]));
  const all = readAll(file);
  assert.deepEqual(all.map((s) => s.id), ['v']);
});

test('GET /api/knowledge serves the sources and writes nothing to the journal', async () => {
  const { root } = makeVault();
  const dir = mkdtempSync(join(tmpdir(), 'acc-kcfg-'));
  const file = join(dir, 'sources.json');
  writeFileSync(file, JSON.stringify([cfg(root)]));
  const { store, engine } = setup();
  const server = createApp(store, engine, undefined, { knowledgeConfig: file }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const before = store.journal.count();
    const body = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/knowledge`)).json();
    assert.equal(body.sources[0].projects.length, 3);
    assert.equal(store.journal.count(), before);
  } finally { engine.dispose(); server.closeAllConnections(); server.close(); }
});

test('index parsing tolerates extra columns and links', () => {
  const rows = parseProjectIndex('| Project | Status | Owner | Next step |\n|---|---|---|---|\n| [X](x/README.md) | live | Gus | [Do](a.md) it |\n');
  assert.deepEqual(rows, [{ name: 'X', slug: 'x', category: undefined, status: 'live', nextStep: 'Do it' }]);
});
