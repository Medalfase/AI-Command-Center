import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fixtureRunner, ghGet, GithubService, isReadEndpoint, listRepos, repoStatus, summarizeChecks, type GhRunner } from '../src/github.ts';
import { runCommand } from '../src/commands.ts';
import { createApp } from '../src/http.ts';
import { setup } from './helpers.ts';

/** Records every gh call and answers with made-up data. Nothing here reaches GitHub. */
function recorder(inner: GhRunner = fixtureRunner) {
  const calls: string[][] = [];
  const run: GhRunner = async (args) => { calls.push([...args]); return inner(args); };
  return { calls, run };
}

test('every gh call is a GET on an allowlisted path, with no body and no extra flags', async () => {
  const { calls, run } = recorder();
  await listRepos(run);
  await repoStatus('example-founder/command-center-demo', run);
  assert.ok(calls.length >= 5);
  for (const c of calls) {
    assert.deepEqual(c.slice(0, 5), ['api', '--method', 'GET', '-H', 'Accept: application/vnd.github+json']);
    assert.equal(c.length, 6, 'no extra flags such as -f, -F, --input or --paginate');
    assert.ok(isReadEndpoint(c[5]), c[5]);
  }
});

test('writes and other endpoints are refused before gh is ever started', async () => {
  const { calls, run } = recorder();
  const attempts = [
    'graphql',
    'repos/a/b/issues',
    'repos/a/b/pulls/1/merge',
    'repos/a/b/git/refs',
    'repos/a/b/contents/README.md',
    'repos/a/b/actions/workflows',
    'repos/a/b --method POST',
    'repos/a/b -f title=x',
    '--method=POST',
    '-XPOST repos/a/b',
    'repos/a/b?x=1',
    'repos/../b',
    'repos/a/..',
    'repos/a/b/pulls?state=open&per_page=50&x=1',
    'user/repos?per_page=100&page=1&sort=pushed&affiliation=owner,collaborator,organization_member\nrepos/a/b',
    'repos/{owner}/{repo}',
    '/user',
    'user/keys',
    'user/emails',
    'https://api.github.com/user',
  ];
  for (const path of attempts) await assert.rejects(ghGet(path, run), /Refused/, path);
  await assert.rejects(ghGet(undefined as unknown as string, run), /Refused/);
  assert.equal(calls.length, 0, 'gh was never started');
});

test('the source has no write method: the only --method it can send is GET', () => {
  const src = readFileSync(new URL('../src/github.ts', import.meta.url), 'utf8');
  const methods = [...src.matchAll(/'--method',\s*'([A-Z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(methods, ['GET']);
  assert.doesNotMatch(src, /'(?:POST|PUT|PATCH|DELETE)'/);
  assert.doesNotMatch(src, /auth token|GH_TOKEN:\s*process|writeFileSync\([^)]*token/i, 'never reads or stores the token');
});

test('repository status: last commit, open pull requests, issues without PRs, checks and health', async () => {
  const s = await repoStatus('example-founder/command-center-demo', fixtureRunner);
  assert.equal(s.lastCommit?.message, 'Add read-only GitHub panel');
  assert.equal(s.lastCommit?.sha.length, 7);
  assert.equal(s.openPulls.length, 2);
  assert.equal(s.openIssues, 2); // 4 open, 2 of them are PRs
  assert.equal(s.checks.state, 'passing');
  assert.equal(s.health, 'active');
  const failing = await repoStatus('example-founder/beat-lab', fixtureRunner);
  assert.equal(failing.checks.state, 'failing');
  assert.equal(failing.health, 'failing');
  const quiet = await repoStatus('example-founder/studio-site', fixtureRunner);
  assert.equal(quiet.health, 'quiet');
  assert.equal(quiet.checks.state, 'none');
  assert.equal((await repoStatus('example-founder/old-sketches', fixtureRunner)).health, 'archived');
  assert.deepEqual(summarizeChecks([{ status: 'in_progress', conclusion: null }, { status: 'completed', conclusion: 'success' }]).state, 'running');
});

test('text that looks like a secret is hidden, not shown', async () => {
  const leaky: GhRunner = async (args) => {
    const path = args[args.length - 1];
    if (path.includes('/pulls?')) return JSON.stringify([{ number: 1, title: 'oops password=hunter2hunter2', draft: false }]);
    return fixtureRunner(args);
  };
  const s = await repoStatus('example-founder/command-center-demo', leaky);
  assert.equal(s.openPulls[0].title, '(hidden)');
  assert.deepEqual(s.hidden, ['pull request #1 title']);
  assert.doesNotMatch(JSON.stringify(s), /hunter2/);
});

test('the Founder connects a listed repository and can revoke it; unlisted ones are refused; only the name is journaled', async () => {
  const { store } = setup();
  const cacheDir = mkdtempSync(join(tmpdir(), 'acc-gh-'));
  const gh = new GithubService({ mode: 'fixture', cacheDir });
  const before = store.journal.count();

  // Not listed yet: refused, and nothing is journaled.
  const early = runCommand(store, { type: 'set_repo_access', repo: 'example-founder/beat-lab', access: 'read' }, 'founder', undefined, (n) => gh.isKnown(n));
  assert.equal(early.ok, false);
  assert.equal(store.journal.count(), before);

  await gh.repos();
  assert.equal(runCommand(store, { type: 'set_repo_access', repo: 'someone-else/secret-repo', access: 'read' }, 'founder', undefined, (n) => gh.isKnown(n)).ok, false);
  assert.equal(runCommand(store, { type: 'set_repo_access', repo: 'bad name; rm -rf', access: 'read' }, 'founder', undefined, (n) => gh.isKnown(n)).ok, false);

  const ok = runCommand(store, { type: 'set_repo_access', repo: 'example-founder/beat-lab', access: 'read' }, 'founder', undefined, (n) => gh.isKnown(n));
  assert.equal(ok.ok, true);
  assert.equal(store.state.repoAccess['example-founder/beat-lab'].access, 'read');
  assert.equal(store.state.repoAccess['example-founder/beat-lab'].by, 'founder');

  const statuses = await gh.statuses(store.state);
  assert.deepEqual(statuses.map((s) => s.fullName), ['example-founder/beat-lab'], 'only connected repositories are opened');
  assert.ok(readdirSync(cacheDir).some((f) => f.includes('beat-lab')));

  const last = store.journal.search({ type: 'github.repo_access', limit: 5 })[0];
  assert.deepEqual(Object.keys(last.payload).sort(), ['access', 'repo']);
  assert.equal(last.source, 'live');

  assert.equal(runCommand(store, { type: 'set_repo_access', repo: 'example-founder/beat-lab', access: 'none' }, 'founder').ok, true);
  assert.equal((await gh.statuses(store.state)).length, 0);
});

test('an automated check is recorded as an automated check, never as the Founder', () => {
  const { store } = setup();
  const gh = new GithubService({ mode: 'fixture' });
  return gh.repos().then(() => {
    runCommand(store, { type: 'set_repo_access', repo: 'example-founder/studio-site', access: 'read' }, 'automated-check', undefined, (n) => gh.isKnown(n));
    assert.equal(store.state.repoAccess['example-founder/studio-site'].by, 'automated-check');
  });
});

test('HTTP: list is a preview, status covers connected repositories only, revoking drops the cache', async () => {
  const { store, engine } = setup();
  const cacheDir = mkdtempSync(join(tmpdir(), 'acc-gh-'));
  const { calls, run } = recorder();
  const github = new GithubService({ mode: 'fixture', run, cacheDir });
  const server = createApp(store, engine, undefined, { github }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: unknown) => fetch(`${base}/api/commands`, { method: 'POST', body: JSON.stringify(body) });
  try {
    const list = await (await fetch(`${base}/api/github/repos`)).json();
    assert.equal(list.account.login, 'example-founder');
    assert.equal(list.repos.length, 5);
    assert.ok(calls.every((c) => c[5] === 'user' || c[5].startsWith('user/repos?')), 'listing opens no repository');
    assert.deepEqual((await (await fetch(`${base}/api/github/status`)).json()).repos, []);

    assert.equal((await post({ type: 'set_repo_access', repo: 'example-founder/command-center-demo', access: 'read' })).status, 200);
    const st = await (await fetch(`${base}/api/github/status`)).json();
    assert.equal(st.repos.length, 1);
    assert.equal(st.repos[0].checks.state, 'passing');
    const cacheFile = join(cacheDir, 'repo-example-founder__command-center-demo.json');
    assert.ok(existsSync(cacheFile));
    assert.equal((await (await fetch(`${base}/api/github/status`)).json()).repos[0].cached, true);

    assert.equal((await post({ type: 'set_repo_access', repo: 'example-founder/command-center-demo', access: 'none' })).status, 200);
    assert.equal(existsSync(cacheFile), false, 'revoking removed the cached status');
  } finally {
    engine.dispose();
    server.closeAllConnections();
    server.close();
  }
});
