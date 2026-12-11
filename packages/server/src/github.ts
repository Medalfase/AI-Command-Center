// Read-only GitHub link (see docs/adr/0004-github-read-only.md).
//
// Safety rules:
// - The GitHub sign-in on this Mac (gh) can write. This file never handles its token: every call
//   goes through `gh api --method GET <path>`, and the path must match READ_ENDPOINTS exactly.
//   There is no way to ask for another method, send a body, or reach another endpoint.
// - The repository list is a preview (what GitHub's list shows). A repository is opened only after
//   the Founder connects it (github.repo_access in the journal). Revoking deletes its cache.
// - Repository data is cached only in the git-ignored data folder (data/github-cache). Nothing from
//   GitHub goes into the journal: the journal records only which repository the Founder connected.
// - Text fields are checked for things that look like secrets or personal data and hidden if so.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckState, GithubAccountView, RepoListing, RepoStatus, State } from '@acc/shared';
import { sensitiveKinds } from './knowledge.ts';

// ------------------------------------------------------------------ the only way out: GET on an allowlist

const OWNER = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})';
const NAME = '(?!\\.{1,2}(?:$|[/?]))[A-Za-z0-9._-]{1,100}';
const REPO = `${OWNER}/${NAME}`;
const ENC = '[A-Za-z0-9._%~-]{1,255}';

/** Every GitHub path this app may read. Anything else is refused before gh is started. */
export const READ_ENDPOINTS: RegExp[] = [
  /^user$/,
  /^user\/repos\?per_page=100&page=[1-5]&sort=pushed&affiliation=owner,collaborator,organization_member$/,
  new RegExp(`^repos/${REPO}$`),
  new RegExp(`^repos/${REPO}/commits\\?sha=${ENC}&per_page=1$`),
  new RegExp(`^repos/${REPO}/pulls\\?state=open&per_page=50$`),
  new RegExp(`^repos/${REPO}/commits/[0-9a-f]{40}/check-runs\\?per_page=100$`),
];

export const REPO_NAME = new RegExp(`^${REPO}$`);

export const isReadEndpoint = (path: string) => READ_ENDPOINTS.some((r) => r.test(path));

/** Runs `gh` with fixed arguments and returns stdout. Injectable so tests never reach GitHub. */
export type GhRunner = (args: readonly string[]) => Promise<string>;

export class GithubError extends Error {
  readonly kind: 'refused' | 'missing' | 'signed-out' | 'not-found' | 'rate-limit' | 'offline' | 'other';
  constructor(message: string, kind: GithubError['kind']) { super(message); this.kind = kind; }
}

const ACCEPT = 'Accept: application/vnd.github+json';

export const ghRunner: GhRunner = (args) => new Promise((resolve, reject) => {
  execFile('gh', args as string[], {
    timeout: 20_000, maxBuffer: 8 * 1024 * 1024,
    // No prompts, no pager, no colour. GH_TOKEN/GITHUB_TOKEN are removed so only the Mac's own sign-in is used.
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1', GH_PAGER: 'cat', GH_TOKEN: '', GITHUB_TOKEN: '' },
  }, (err, stdout, stderr) => {
    if (!err) return resolve(stdout);
    const msg = `${stderr}`.toLowerCase();
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return reject(new GithubError('The GitHub CLI (gh) is not installed on this Mac.', 'missing'));
    if (/auth login|not logged|authentication|401/.test(msg)) return reject(new GithubError('GitHub is not signed in on this Mac. Run `gh auth login` in Terminal, then try again.', 'signed-out'));
    if (/404|not found/.test(msg)) return reject(new GithubError('GitHub says this repository was not found, or this sign-in can no longer see it.', 'not-found'));
    if (/rate limit|403/.test(msg)) return reject(new GithubError('GitHub’s rate limit was reached. Try again later.', 'rate-limit'));
    if (/could not resolve|network|timeout|connection/.test(msg) || err.killed) return reject(new GithubError('Could not reach GitHub. Check the internet connection.', 'offline'));
    reject(new GithubError('GitHub did not answer as expected.', 'other'));
  });
});

/** The single read function. Only GET, only allowlisted paths, never a body or extra flag. */
export async function ghGet<T = unknown>(path: string, run: GhRunner = ghRunner): Promise<T> {
  if (typeof path !== 'string' || !isReadEndpoint(path)) throw new GithubError(`Refused: “${String(path).slice(0, 80)}” is not a read-only endpoint this app may use.`, 'refused');
  const out = await run(Object.freeze(['api', '--method', 'GET', '-H', ACCEPT, path]));
  try { return JSON.parse(out) as T; } catch { throw new GithubError('GitHub sent something that is not JSON.', 'other'); }
}

// ------------------------------------------------------------------ reading

const clip = (s: string | null | undefined, n: number) => (s ? (s.length > n ? s.slice(0, n - 1) + '…' : s) : undefined);
const enc = (s: string) => encodeURIComponent(s);

/** Hides a text field that looks like a secret or personal data. */
function safe(text: string | undefined, field: string, hidden: string[]): string | undefined {
  if (!text) return text;
  if (sensitiveKinds(text).length) { hidden.push(field); return undefined; }
  return text;
}

interface ApiRepo { full_name: string; private: boolean; fork: boolean; archived: boolean; description: string | null; default_branch: string; pushed_at: string | null; html_url: string; open_issues_count: number }

export async function whoAmI(run: GhRunner = ghRunner): Promise<string> {
  const u = await ghGet<{ login: string }>('user', run);
  return u.login;
}

/** The repositories this sign-in can see, newest push first. A preview: no repository is opened. */
export async function listRepos(run: GhRunner = ghRunner): Promise<RepoListing[]> {
  const out: RepoListing[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await ghGet<ApiRepo[]>(`user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`, run);
    for (const r of batch) {
      if (!REPO_NAME.test(r.full_name)) continue;
      const hidden: string[] = [];
      out.push({
        fullName: r.full_name, private: r.private, fork: r.fork, archived: r.archived,
        description: safe(clip(r.description, 200), 'description', hidden), defaultBranch: r.default_branch,
        pushedAt: r.pushed_at ?? undefined, htmlUrl: `https://github.com/${r.full_name}`,
      });
    }
    if (batch.length < 100) break;
  }
  return out;
}

interface ApiCommit { sha: string; commit: { message: string; author?: { date?: string }; committer?: { date?: string } }; author?: { login?: string } | null }
interface ApiPull { number: number; title: string; draft?: boolean; updated_at?: string }
interface ApiCheckRuns { total_count: number; check_runs: { status: string; conclusion: string | null }[] }

export function summarizeChecks(runs: ApiCheckRuns['check_runs']): RepoStatus['checks'] {
  let passed = 0, failed = 0, running = 0;
  for (const r of runs) {
    if (r.status !== 'completed') running++;
    else if (['failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure', 'stale'].includes(r.conclusion ?? '')) failed++;
    else passed++;
  }
  const state: CheckState = !runs.length ? 'none' : failed ? 'failing' : running ? 'running' : 'passing';
  return { state, passed, failed, running, total: runs.length };
}

const DAY = 86_400_000;

/** Real status of one connected repository. Every call is a GET on the allowlist. */
export async function repoStatus(fullName: string, run: GhRunner = ghRunner, now = Date.now()): Promise<RepoStatus> {
  if (!REPO_NAME.test(fullName)) throw new GithubError('Not a repository name.', 'refused');
  const hidden: string[] = [];
  const r = await ghGet<ApiRepo>(`repos/${fullName}`, run);
  const commits = await ghGet<ApiCommit[]>(`repos/${fullName}/commits?sha=${enc(r.default_branch)}&per_page=1`, run).catch((e) => {
    if (e instanceof GithubError && e.kind === 'not-found') return [] as ApiCommit[]; // empty repository
    throw e;
  });
  const c = commits[0];
  const pulls = await ghGet<ApiPull[]>(`repos/${fullName}/pulls?state=open&per_page=50`, run);
  let checks: RepoStatus['checks'] = { state: 'none', passed: 0, failed: 0, running: 0, total: 0 };
  if (c && /^[0-9a-f]{40}$/.test(c.sha)) {
    try { checks = summarizeChecks((await ghGet<ApiCheckRuns>(`repos/${fullName}/commits/${c.sha}/check-runs?per_page=100`, run)).check_runs ?? []); }
    catch { checks = { state: 'unknown', passed: 0, failed: 0, running: 0, total: 0 }; }
  }
  const morePulls = pulls.length >= 50;
  const health: RepoStatus['health'] = r.archived ? 'archived' : checks.state === 'failing' ? 'failing'
    : r.pushed_at ? (now - Date.parse(r.pushed_at) < 14 * DAY ? 'active' : 'quiet') : 'unknown';
  return {
    fullName: r.full_name, private: r.private, archived: r.archived,
    description: safe(clip(r.description, 200), 'description', hidden), defaultBranch: r.default_branch,
    htmlUrl: `https://github.com/${r.full_name}`, pushedAt: r.pushed_at ?? undefined,
    lastCommit: c ? {
      sha: c.sha.slice(0, 7), message: safe(clip(c.commit.message.split('\n')[0], 140), 'last commit message', hidden) ?? '(hidden)',
      author: c.author?.login, date: c.commit.committer?.date ?? c.commit.author?.date,
    } : undefined,
    openPulls: pulls.slice(0, 10).map((p) => ({ number: p.number, title: safe(clip(p.title, 140), `pull request #${p.number} title`, hidden) ?? '(hidden)', draft: !!p.draft, updatedAt: p.updated_at })),
    morePulls: morePulls || pulls.length > 10 || undefined,
    openIssues: morePulls ? undefined : Math.max(0, r.open_issues_count - pulls.length),
    checks, health, fetchedAt: new Date(now).toISOString(), hidden: hidden.length ? hidden : undefined,
  };
}

// ------------------------------------------------------------------ the service (cache in the git-ignored data folder)

const CACHE_MS = 10 * 60 * 1000;

export const connectedRepos = (state: State) => Object.entries(state.repoAccess ?? {}).filter(([, v]) => v.access === 'read').map(([k]) => k).sort();

export class GithubService {
  readonly mode: GithubAccountView['mode'];
  private run: GhRunner;
  private cacheDir?: string;
  private known = new Set<string>();

  constructor(opts: { mode?: GithubAccountView['mode']; run?: GhRunner; cacheDir?: string } = {}) {
    this.mode = opts.mode ?? 'gh';
    this.run = opts.run ?? (this.mode === 'fixture' ? fixtureRunner : ghRunner);
    this.cacheDir = opts.cacheDir;
    const list = this.readCache<RepoListing[]>('_repos', Infinity);
    for (const r of list?.value ?? []) this.known.add(r.fullName);
  }

  private file(id: string) { return join(this.cacheDir!, `${id.replace(/[^A-Za-z0-9._-]/g, '__')}.json`); }
  private readCache<T>(id: string, maxAge = CACHE_MS): { value: T; at: number } | undefined {
    if (!this.cacheDir) return undefined;
    const f = this.file(id);
    if (!existsSync(f)) return undefined;
    const at = statSync(f).mtimeMs;
    if (Date.now() - at > maxAge) return undefined;
    try { return { value: JSON.parse(readFileSync(f, 'utf8')) as T, at }; } catch { return undefined; }
  }
  private writeCache(id: string, value: unknown) {
    if (!this.cacheDir) return;
    mkdirSync(this.cacheDir, { recursive: true });
    writeFileSync(this.file(id), JSON.stringify(value));
  }

  /** True when the repository was in the list GitHub returned, so the Founder can only connect real ones. */
  isKnown(fullName: string) { return this.known.has(fullName); }

  /** Removes a repository's cached status, e.g. when the Founder revokes it. */
  drop(fullName: string) { if (this.cacheDir) rmSync(this.file(`repo-${fullName}`), { force: true }); }

  async account(): Promise<GithubAccountView> {
    if (this.mode === 'off') return { mode: 'off', problem: 'The GitHub link is turned off on this server.' };
    try { return { mode: this.mode, login: await whoAmI(this.run) }; }
    catch (e) { return { mode: this.mode, problem: e instanceof GithubError ? e.message : 'GitHub could not be reached.' }; }
  }

  async repos(refresh = false): Promise<{ repos: RepoListing[]; cached: boolean; fetchedAt?: string; problem?: string }> {
    if (this.mode === 'off') return { repos: [], cached: false, problem: 'The GitHub link is turned off on this server.' };
    const hit = refresh ? undefined : this.readCache<RepoListing[]>('_repos');
    if (hit) return { repos: hit.value, cached: true, fetchedAt: new Date(hit.at).toISOString() };
    try {
      const repos = await listRepos(this.run);
      this.known = new Set(repos.map((r) => r.fullName));
      this.writeCache('_repos', repos);
      return { repos, cached: false, fetchedAt: new Date().toISOString() };
    } catch (e) {
      return { repos: [], cached: false, problem: e instanceof GithubError ? e.message : 'GitHub could not be reached.' };
    }
  }

  /** Status of every connected repository. Repositories that are not connected are never opened. */
  async statuses(state: State, refresh = false): Promise<RepoStatus[]> {
    if (this.mode === 'off') return [];
    const out: RepoStatus[] = [];
    for (const name of connectedRepos(state)) {
      const id = `repo-${name}`;
      const hit = refresh ? undefined : this.readCache<RepoStatus>(id);
      if (hit) { out.push({ ...hit.value, cached: true }); continue; }
      try {
        const s = await repoStatus(name, this.run);
        this.writeCache(id, s);
        out.push(s);
      } catch (e) {
        this.drop(name);
        out.push({
          fullName: name, private: true, archived: false, defaultBranch: '', htmlUrl: `https://github.com/${name}`, openPulls: [],
          checks: { state: 'unknown', passed: 0, failed: 0, running: 0, total: 0 }, health: 'unknown', fetchedAt: new Date().toISOString(),
          error: e instanceof GithubError ? e.message : 'GitHub could not be reached.',
        });
      }
    }
    return out;
  }
}

// ------------------------------------------------------------------ made-up repositories (tests, UI checks, screenshots)

const FIX_SHA = (n: number) => n.toString(16).padStart(2, '0').repeat(20);
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const FIXTURE_REPOS = [
  { full_name: 'example-founder/command-center-demo', private: true, fork: false, archived: false, description: 'Made-up repository for tests and screenshots.', default_branch: 'main', pushed_at: ago(0.2), open_issues_count: 4 },
  { full_name: 'example-founder/beat-lab', private: true, fork: false, archived: false, description: 'Made-up: audio experiments.', default_branch: 'main', pushed_at: ago(2), open_issues_count: 1 },
  { full_name: 'example-founder/studio-site', private: false, fork: false, archived: false, description: 'Made-up: a portfolio website.', default_branch: 'main', pushed_at: ago(40), open_issues_count: 0 },
  { full_name: 'example-founder/old-sketches', private: false, fork: false, archived: true, description: 'Made-up: archived experiments.', default_branch: 'master', pushed_at: ago(400), open_issues_count: 0 },
  { full_name: 'example-org/shared-tools', private: false, fork: true, archived: false, description: null, default_branch: 'main', pushed_at: ago(9), open_issues_count: 2 },
];

/** Answers the same GETs with made-up data. Used when ACC_GITHUB=fixture; never reaches GitHub. */
export const fixtureRunner: GhRunner = async (args) => {
  const path = args[args.length - 1];
  const respond = (v: unknown) => JSON.stringify(v);
  if (path === 'user') return respond({ login: 'example-founder' });
  if (path.startsWith('user/repos?')) return respond(/page=1&/.test(path) ? FIXTURE_REPOS.map((r) => ({ ...r, html_url: `https://github.com/${r.full_name}` })) : []);
  const m = /^repos\/([^/]+\/[^/?]+)(.*)$/.exec(path);
  const i = FIXTURE_REPOS.findIndex((r) => r.full_name === m?.[1]);
  if (!m || i < 0) throw new GithubError('GitHub says this repository was not found, or this sign-in can no longer see it.', 'not-found');
  const r = FIXTURE_REPOS[i];
  const rest = m[2];
  if (rest === '') return respond({ ...r, html_url: `https://github.com/${r.full_name}` });
  if (rest.startsWith('/commits?')) return respond([{ sha: FIX_SHA(i + 1), commit: { message: ['Add read-only GitHub panel\n\nMore detail', 'Tune the drum sampler', 'Update contact page', 'Last sketch', 'Bump tools'][i], committer: { date: r.pushed_at } }, author: { login: 'example-founder' } }]);
  if (rest.startsWith('/pulls?')) return respond(i === 0 ? [{ number: 12, title: 'Show live repository status', draft: false, updated_at: ago(0.1) }, { number: 11, title: 'Polish the office scene', draft: true, updated_at: ago(1) }] : i === 1 ? [{ number: 3, title: 'Sampler presets', draft: false, updated_at: ago(3) }] : []);
  if (rest.includes('/check-runs')) {
    const runs = i === 0 ? [{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'success' }] : i === 1 ? [{ status: 'completed', conclusion: 'failure' }, { status: 'completed', conclusion: 'success' }] : [];
    return respond({ total_count: runs.length, check_runs: runs });
  }
  throw new GithubError('not found', 'not-found');
};
