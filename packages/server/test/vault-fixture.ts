// A made-up vault for tests and UI checks. Nothing here comes from a real vault.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const run = (cwd: string, ...args: string[]) => execFileSync('git', args, {
  cwd, stdio: 'ignore',
  env: { ...process.env, GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
});

/**
 * Creates a git checkout that is on a side branch, one commit behind origin/main, with one
 * uncommitted change, plus a var/ folder and a symlink that must never be read.
 */
export function makeVault(opts: { withQueue?: boolean } = {}): { root: string; outside: string } {
  const base = mkdtempSync(join(tmpdir(), 'acc-vault-'));
  const root = join(base, 'vault');
  const outside = join(base, 'outside-secret.md');
  const w = (rel: string, text: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  mkdirSync(root);
  writeFileSync(outside, '---\ntitle: "SECRET OUTSIDE"\n---\n');
  run(root, 'init', '-q', '-b', 'main');
  w('projects/README.md', `---\ntitle: Projects\n---\n\n# Projects\n\n| Project | Category | Status | Next step |\n|---|---|---|---|\n| [Alpha Synth](alpha-synth/README.md) | music | active | Build the [filter](x.md) demo. |\n| [Beta Drums](beta-drums/README.md) | music | waiting-on-founder | Founder picks a name. |\n\nStatus values: active.\n`);
  w('projects/alpha-synth/README.md', '---\ntitle: "Alpha Synth"\nstatus: active\ncategory: music\nrepo: "example/alpha-synth"\nlast_verified: 2026-01-02\n---\n# Alpha Synth\n');
  w('projects/beta-drums/README.md', '---\ntitle: "Beta Drums"\nstatus: waiting-on-founder\n---\n# Beta Drums\n');
  w('projects/gamma-tuner/README.md', '---\ntitle: "Gamma Tuner"\nstatus: paused\nnext_step: "Not in the index"\n---\n');
  if (opts.withQueue !== false) w('founder/DECISION_QUEUE.md', '---\ntitle: Decision queue\n---\n# Decision queue\n\n## Approve the Alpha Synth demo\n\nText.\n\n## Pick a name for Beta Drums\n');
  w('executive/reports/README.md', '# Reports index\n');
  w('executive/reports/2026-01-03-report.md', '---\ntitle: "Report three"\ndate: 2026-01-03\n---\n# Report three\n');
  w('var/private-recording.md', '---\ntitle: "MUST NOT BE READ"\n---\n');
  run(root, 'add', '-A');
  run(root, 'commit', '-q', '-m', 'first');
  run(root, 'checkout', '-q', '-b', 'side-branch');
  run(root, 'checkout', '-q', 'main');
  w('executive/reports/2026-01-04-newer.md', '# Newer\n');
  run(root, 'add', '-A');
  run(root, 'commit', '-q', '-m', 'newer on main');
  run(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  run(root, 'checkout', '-q', 'side-branch');
  // A symlinked card pointing outside the vault, and one uncommitted change.
  mkdirSync(join(root, 'projects', 'link-card'));
  symlinkSync(outside, join(root, 'projects', 'link-card', 'README.md'));
  w('projects/alpha-synth/notes.txt', 'uncommitted');
  return { root, outside };
}

/** A made-up plain Obsidian vault (not git) with things the reader must skip. */
export function makeNotesVault(opts: { secret?: 'key' | 'card' } = {}): { root: string; nested: string } {
  const base = mkdtempSync(join(tmpdir(), 'acc-notes-'));
  const root = join(base, 'notes');
  const w = (rel: string, text: string) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  w('Home.md', '# Home\n\nWelcome.\n');
  w('ideas/Chord ideas.md', '---\ntitle: "Chord ideas"\ntags: [music, ideas]\n---\nText.\n');
  w('ideas/Untitled.md', 'No heading here.\n');
  w('docs/setup.md', '# Setup\n\nSet `password: <your-password>` and `api_key = os.environ["KEY"]` in your shell.\n');
  w('.obsidian/workspace.md', '# HIDDEN OBSIDIAN\n');
  w('node_modules/pkg/README.md', '# HIDDEN MODULE\n');
  w('var/recording-notes.md', '# HIDDEN VAR\n');
  w('my-secrets.md', '# HIDDEN SECRETS FILE\n');
  w('src/app.ts', 'export const HIDDEN_CODE = 1;\n');
  w('nested-vault/Inner note.md', '# Inner note\n');
  symlinkSync(join(root, 'Home.md'), join(root, 'link.md'));
  if (opts.secret === 'key') w('ideas/Leaky.md', '# Leaky\n\nkey: sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789\n');
  if (opts.secret === 'card') w('ideas/Card.md', '# Card\n\n4111 1111 1111 1111\n');
  return { root, nested: join(root, 'nested-vault') };
}
