// Read-only reader for knowledge sources listed in config/knowledge-sources.json.
//
// Safety rules (see docs/adr/0002-knowledge-sources.md):
// - Only sources with access "read" are parsed; "preview" lists file names only; "none" is never touched.
//   The access level comes from the registry (the Founder's approval) unless a later Founder action in
//   the journal (knowledge.access) changed it.
// - Music Central Intelligence: only projects/README.md, projects/<slug>/README.md,
//   founder/DECISION_QUEUE.md and executive/reports/*.md are opened.
// - Other vaults: Markdown notes only. Never dot-folders (.git, .obsidian, .env…), node_modules, build
//   output, var/, audio/recordings, symlinks, or files whose names suggest secrets.
// - Every file is checked for things that look like secrets or personal data before anything from it
//   is used. One hit stops the whole source: nothing from it is shown or cached.
// - Git is only asked read-only questions with GIT_OPTIONAL_LOCKS=0 (so `git status` cannot
//   refresh the index). Never fetch, pull, checkout, stage or commit.
// - Nothing read here is written to the journal or to disk.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import type {
  GitFreshness, KnowledgeDecision, KnowledgeDoc, KnowledgeNote, KnowledgeProject, KnowledgeSourceConfig, KnowledgeSourceView, SourceAccess, SourceRef, State,
} from '@acc/shared';

const ALLOWED = [
  /^projects\/README\.md$/,
  /^projects\/[a-z0-9][a-z0-9._-]*\/README\.md$/i,
  /^founder\/DECISION_QUEUE\.md$/,
  /^executive\/reports\/[^/]+\.md$/,
];
const MAX_BYTES = 256 * 1024;

export const expandHome = (p: string) => (p === '~' || p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

export function loadSources(configPath: string): KnowledgeSourceConfig[] {
  if (!existsSync(configPath)) return [];
  const list = JSON.parse(readFileSync(configPath, 'utf8')) as KnowledgeSourceConfig[];
  return list.filter((s) => s && s.id && s.path && ['none', 'preview', 'read'].includes(s.access) && ['mci', 'notes'].includes(s.kind ?? 'mci')).map((s) => ({ ...s, kind: s.kind ?? 'mci' }));
}

/** True only for the allowed vault paths, and never through a symlink or outside the root. */
export function isAllowedPath(root: string, rel: string): boolean {
  const norm = rel.split(sep).join('/');
  if (norm.includes('..') || norm.startsWith('/') || norm.startsWith('var/')) return false;
  if (!ALLOWED.some((r) => r.test(norm))) return false;
  const abs = join(root, norm);
  if (!existsSync(abs)) return false;
  if (lstatSync(abs).isSymbolicLink()) return false;
  const real = realpathSync(abs);
  const realRoot = realpathSync(root);
  return real.startsWith(realRoot + sep) && statSync(real).isFile();
}

function readAllowed(root: string, rel: string): string | null {
  if (!isAllowedPath(root, rel)) return null;
  const abs = join(root, rel);
  if (statSync(abs).size > MAX_BYTES) return null;
  return readFileSync(abs, { encoding: 'utf8', flag: 'r' });
}

function git(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    }).trim();
  } catch { return null; }
}

export function freshness(root: string, officialBranch: string): GitFreshness {
  const out: GitFreshness = { isGit: false, officialBranch, warnings: [] };
  if (git(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') {
    out.warnings.push('Not a git checkout: there is no way to tell how current this copy is.');
    return out;
  }
  out.isGit = true;
  out.branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? undefined;
  const head = git(root, ['log', '-1', '--format=%h%x09%cI']);
  if (head) [out.commit, out.commitDate] = head.split('\t');
  const status = git(root, ['status', '--porcelain']);
  out.uncommitted = status ? status.split('\n').filter(Boolean).length : 0;
  const official = git(root, ['log', '-1', '--format=%h%x09%cI', `refs/remotes/origin/${officialBranch}`]);
  if (official) {
    [out.officialCommit, out.officialCommitDate] = official.split('\t');
    const behind = git(root, ['rev-list', '--count', `HEAD..refs/remotes/origin/${officialBranch}`]);
    out.behindOfficial = behind == null ? undefined : Number(behind);
  }
  const gitDir = git(root, ['rev-parse', '--absolute-git-dir']);
  if (gitDir && existsSync(join(gitDir, 'FETCH_HEAD'))) out.lastFetch = statSync(join(gitDir, 'FETCH_HEAD')).mtime.toISOString();

  // Local calendar date on this Mac, so it matches what the screen shows.
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-CA') : 'an unknown date');
  if (out.branch !== officialBranch) {
    out.warnings.push(`This copy is on branch “${out.branch}”, not on the vault’s branch “${officialBranch}”. Its last commit is ${out.commit} from ${day(out.commitDate)}.`);
  }
  if (out.behindOfficial) {
    out.warnings.push(`${officialBranch} has ${out.behindOfficial} newer commit${out.behindOfficial === 1 ? '' : 's'} (latest ${out.officialCommit}, ${day(out.officialCommitDate)}) that this copy does not have${out.lastFetch ? `, as of the last fetch on ${day(out.lastFetch)}` : ''}. What you see here may be out of date.`);
  } else if (!official) {
    out.warnings.push(`No local record of origin/${officialBranch}, so it is unknown whether newer work exists.`);
  }
  if (out.uncommitted) out.warnings.push(`${out.uncommitted} uncommitted local change${out.uncommitted === 1 ? '' : 's'} in this copy. Left untouched.`);
  return out;
}

// ------------------------------------------------------------------ parsing

export function frontmatter(text: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  const out: Record<string, string> = {};
  if (!m) return out;
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

const clip = (s: string | undefined, n = 240) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s);
const stripMd = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').trim();

/** Rows of the first Markdown table whose header includes Project and Status. */
export function parseProjectIndex(text: string): { name: string; slug?: string; category?: string; status: string; nextStep?: string }[] {
  const lines = text.split('\n');
  const h = lines.findIndex((l) => /^\|.*Project.*\|.*Status.*\|/i.test(l));
  if (h < 0) return [];
  const cols = lines[h].split('|').slice(1, -1).map((c) => c.trim().toLowerCase());
  const at = (name: string) => cols.findIndex((c) => c.startsWith(name));
  const rows = [];
  for (const l of lines.slice(h + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    const raw = cells[at('project')] ?? '';
    const slug = /\]\(([^/)]+)\/README\.md\)/.exec(raw)?.[1];
    rows.push({
      name: stripMd(raw), slug, category: at('category') >= 0 ? stripMd(cells[at('category')]) : undefined,
      status: stripMd(cells[at('status')] ?? 'unknown') || 'unknown', nextStep: at('next') >= 0 ? clip(stripMd(cells[at('next')])) : undefined,
    });
  }
  return rows;
}

/** Decision titles: headings below the title, or top-level list items when there are no headings. */
export function parseDecisions(text: string): string[] {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  const heads = [...body.matchAll(/^#{2,3}\s+(.+)$/gm)].map((m) => stripMd(m[1]));
  if (heads.length) return heads.slice(0, 50);
  return [...body.matchAll(/^[-*]\s+(?:\[[ x]\]\s+)?(.+)$/gm)].map((m) => clip(stripMd(m[1]), 160)!).slice(0, 50);
}

// ------------------------------------------------------------------ secrets / personal data

const SECRET_PATTERNS: [string, RegExp][] = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['password or key value', /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\s*[:=]\s*["']?(?!(?:os\.|process\.|env|getenv|ENV|your|example|xxx|\*|<|\{|\[|\$|None|null|true|false))[^\s"'`<>]{8,}/i],
  ['US social security number', /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/],
];

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Names of the kinds of sensitive data found (never the data itself). */
export function sensitiveKinds(text: string): string[] {
  const kinds = SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([k]) => k);
  for (const m of text.matchAll(/\b(?:\d[ -]?){13,19}\b/g)) {
    const d = m[0].replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && /^[3-6]/.test(d) && luhn(d)) { kinds.push('payment card number'); break; }
  }
  return kinds;
}

const SKIP_DIRS = new Set(['node_modules', 'var', 'dist', 'build', 'out', 'target', 'vendor', 'coverage', '__pycache__', 'venv', 'env', 'recordings', 'audio', 'Pods', 'DerivedData']);
const SENSITIVE_NAME = /(secret|credential|password|passwd|token|private[_-]?key|\.env|api[_-]?key)/i;
const MAX_NOTE_BYTES = 512 * 1024;
const MAX_NOTES = 3000;

// ------------------------------------------------------------------ read one source

function gitRef(root: string, cache: Map<string, { branch: string; commit: string }>, file: string): SourceRef {
  // The nearest folder with a .git entry (checked by existence only; .git is never read).
  let d = dirname(join(root, file));
  while (d.startsWith(root)) {
    if (existsSync(join(d, '.git'))) {
      if (!cache.has(d)) {
        cache.set(d, { branch: git(d, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? '?', commit: git(d, ['log', '-1', '--format=%h']) ?? '?' });
      }
      const g = cache.get(d)!;
      return { file, branch: g.branch, commit: g.commit };
    }
    if (d === root) break;
    d = dirname(d);
  }
  return { file, branch: '(not git)', commit: '(not git)' };
}

function readMci(cfg: KnowledgeSourceConfig, root: string, view: KnowledgeSourceView): KnowledgeSourceView {
  const listReports = () => {
    const dir = join(root, 'executive', 'reports');
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort().reverse().map((f) => `executive/reports/${f}`) : [];
  };
  const listCards = () => {
    const dir = join(root, 'projects');
    return existsSync(dir) ? readdirSync(dir).map((d) => `projects/${d}/README.md`).filter((p) => isAllowedPath(root, p)) : [];
  };
  const files = ['projects/README.md', ...listCards(), 'founder/DECISION_QUEUE.md', ...listReports()].filter((p) => isAllowedPath(root, p));
  if (view.access === 'preview') return { ...view, previewFiles: files };

  // Check every file before using any of them.
  const flagged = files.filter((f) => sensitiveKinds(readAllowed(root, f) ?? '').length);
  if (flagged.length) return { ...view, stopped: { reason: 'Something that looks like a secret or personal data was found. Nothing from this vault is shown.', files: flagged } };

  const f = freshness(root, cfg.officialBranch);
  view.freshness = f;
  const ref = (file: string): SourceRef => ({ file, branch: f.branch ?? '(not git)', commit: f.commit ?? '(not git)' });

  // Project index + cards (the card's frontmatter fills in repo / verified date).
  const index = readAllowed(root, 'projects/README.md');
  const rows = index ? parseProjectIndex(index) : [];
  const projects: KnowledgeProject[] = rows.map((r) => {
    const cardFile = r.slug ? `projects/${r.slug}/README.md` : undefined;
    const card = cardFile ? readAllowed(root, cardFile) : null;
    const fm = card ? frontmatter(card) : {};
    return {
      name: fm.title || r.name, slug: r.slug, category: r.category ?? fm.category, status: r.status || fm.status || 'unknown',
      nextStep: r.nextStep ?? clip(fm.next_step), repo: fm.repo, lastVerified: fm.last_verified,
      source: ref(card ? cardFile! : 'projects/README.md'),
    };
  });
  // Cards that exist but are missing from the index still show up.
  for (const p of listCards()) {
    const slug = p.split('/')[1];
    if (projects.some((x) => x.slug === slug)) continue;
    const fm = frontmatter(readAllowed(root, p) ?? '');
    projects.push({ name: fm.title || slug, slug, category: fm.category, status: fm.status || 'unknown', nextStep: clip(fm.next_step), repo: fm.repo, lastVerified: fm.last_verified, source: ref(p) });
  }
  view.projects = projects;

  const queue = readAllowed(root, 'founder/DECISION_QUEUE.md');
  view.decisionQueueFile = queue == null ? null : 'founder/DECISION_QUEUE.md';
  view.decisions = queue == null ? [] : parseDecisions(queue).map((title): KnowledgeDecision => ({ title, source: ref('founder/DECISION_QUEUE.md') }));

  view.reports = listReports().flatMap((file): KnowledgeDoc[] => {
    const text = readAllowed(root, file);
    if (text == null) return [];
    const fm = frontmatter(text);
    const h1 = /^#\s+(.+)$/m.exec(text)?.[1];
    return [{ title: clip(stripMd(fm.title || h1 || relative('executive/reports', file)), 160)!, date: fm.date, source: ref(file) }];
  });
  return view;
}

/** Markdown files of a notes vault, skipping everything the safety rules exclude and nested sources. */
export function listNotes(root: string, nestedRoots: string[] = []): { files: string[]; nested: string[] } {
  const files: string[] = [];
  const nested: string[] = [];
  const realRoot = realpathSync(root);
  const walk = (dir: string, depth: number) => {
    if (depth > 12 || files.length >= MAX_NOTES) return;
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        if (nestedRoots.includes(abs)) { nested.push(relative(root, abs)); continue; }
        walk(abs, depth + 1);
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.md') && !SENSITIVE_NAME.test(e.name)) {
        if (!realpathSync(abs).startsWith(realRoot + sep)) continue;
        files.push(relative(root, abs).split(sep).join('/'));
      }
    }
  };
  walk(root, 0);
  return { files, nested };
}

function readNotes(cfg: KnowledgeSourceConfig, root: string, view: KnowledgeSourceView, nestedRoots: string[]): KnowledgeSourceView {
  const { files, nested } = listNotes(root, nestedRoots);
  view.nestedSources = nested;
  view.noteCount = files.length;
  if (view.access === 'preview') return { ...view, previewFiles: files };

  const texts = new Map<string, string>();
  const flagged: string[] = [];
  for (const f of files) {
    const abs = join(root, f);
    if (statSync(abs).size > MAX_NOTE_BYTES) continue;
    const text = readFileSync(abs, { encoding: 'utf8', flag: 'r' });
    if (sensitiveKinds(text).length) flagged.push(f); else texts.set(f, text);
  }
  if (flagged.length) {
    return { ...view, noteCount: undefined, nestedSources: nested, stopped: { reason: 'Something that looks like a secret or personal data was found. Nothing from this vault is shown or indexed.', files: flagged } };
  }
  if (git(root, ['rev-parse', '--is-inside-work-tree']) === 'true' && existsSync(join(root, '.git'))) view.freshness = freshness(root, cfg.officialBranch);
  const cache = new Map<string, { branch: string; commit: string }>();
  view.notes = [...texts].map(([file, text]): KnowledgeNote => {
    const fm = frontmatter(text);
    const h1 = /^#\s+(.+)$/m.exec(text)?.[1];
    const name = file.split('/').pop()!.replace(/\.md$/i, '');
    return {
      title: clip(stripMd(fm.title || h1 || name), 160)!, folder: file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '',
      modified: statSync(join(root, file)).mtime.toISOString(), tags: fm.tags ? clip(fm.tags.replace(/[[\]]/g, ''), 80) : undefined,
      source: gitRef(root, cache, file),
    };
  }).sort((a, b) => b.modified.localeCompare(a.modified));
  return view;
}

/** Access in force: a Founder action in the journal, otherwise the approval in the registry. */
export function effectiveAccess(cfg: KnowledgeSourceConfig, state?: State): { access: SourceAccess; setBy: string } {
  const j = state?.knowledgeAccess?.[cfg.id];
  if (j) return { access: j.access, setBy: `${j.by === 'founder' ? 'Founder' : j.by} in the journal, ${j.at.slice(0, 10)}` };
  return { access: cfg.access, setBy: cfg.approval ?? 'registry default' };
}

export function readSource(cfg: KnowledgeSourceConfig, opts: { state?: State; all?: KnowledgeSourceConfig[] } = {}): KnowledgeSourceView {
  const { access, setBy } = effectiveAccess(cfg, opts.state);
  const view: KnowledgeSourceView = { id: cfg.id, name: cfg.name, kind: cfg.kind ?? 'mci', path: cfg.path, access, accessSetBy: setBy, approval: cfg.approval };
  if (access === 'none') return view; // never touched
  const root = expandHome(cfg.path);
  if (!existsSync(root) || !statSync(root).isDirectory()) return { ...view, error: 'Folder not found on this Mac.' };
  view.readAt = new Date().toISOString();
  if ((cfg.kind ?? 'mci') === 'mci') return readMci(cfg, root, view);
  const nestedRoots = (opts.all ?? []).filter((o) => o.id !== cfg.id).map((o) => expandHome(o.path)).filter((p) => p.startsWith(root + sep));
  return readNotes(cfg, root, view, nestedRoots);
}

// ------------------------------------------------------------------ local cache (git-ignored data folder)

const CACHE_MS = 10 * 60 * 1000;
const cacheFile = (dir: string, id: string) => join(dir, `${id.replace(/[^a-z0-9_-]/gi, '_')}.json`);

/** Removes a source's local index, e.g. when the Founder revokes it. */
export function dropCache(dir: string | undefined, id: string) {
  if (dir) rmSync(cacheFile(dir, id), { force: true });
}

export function readAll(configPath: string, opts: { state?: State; cacheDir?: string; refresh?: boolean } = {}): KnowledgeSourceView[] {
  const all = loadSources(configPath);
  return all.map((s) => {
    try {
      const { access, setBy } = effectiveAccess(s, opts.state);
      if (access !== 'read') { dropCache(opts.cacheDir, s.id); return readSource(s, { state: opts.state, all }); }
      if (opts.cacheDir && !opts.refresh) {
        const f = cacheFile(opts.cacheDir, s.id);
        if (existsSync(f) && Date.now() - statSync(f).mtimeMs < CACHE_MS) {
          return { ...(JSON.parse(readFileSync(f, 'utf8')) as KnowledgeSourceView), accessSetBy: setBy, cached: true };
        }
      }
      const v = readSource(s, { state: opts.state, all });
      if (opts.cacheDir) {
        if (v.stopped || v.error) dropCache(opts.cacheDir, s.id);
        else { mkdirSync(opts.cacheDir, { recursive: true }); writeFileSync(cacheFile(opts.cacheDir, s.id), JSON.stringify(v)); }
      }
      return v;
    } catch (err) { return { id: s.id, name: s.name, kind: s.kind, path: s.path, access: s.access, error: `Could not read: ${(err as Error).message}` }; }
  });
}
