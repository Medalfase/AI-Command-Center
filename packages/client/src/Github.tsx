// GitHub, read-only. Lists the repositories the GitHub sign-in on this Mac can see (a preview),
// and the Founder connects them one by one. Connected repositories show their real status here
// and in Mission Control → Projects. The app never writes to GitHub.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GithubAccountView, RepoListing, RepoStatus, State } from '@acc/shared';
import type { Command, CommandResult } from './api.ts';
import { ActorTag, timeAgo } from './ui.tsx';
import type { View } from './App.tsx';

type Cmd = (c: Command) => Promise<CommandResult>;
type Toast = (m: string, t?: 'error' | 'ok') => void;

const connected = (state: State) => Object.entries(state.repoAccess ?? {}).filter(([, v]) => v.access === 'read').map(([k]) => k).sort();

/** Status of connected repositories; re-read whenever the Founder connects or revokes one. */
export function useRepoStatus(state: State) {
  const key = connected(state).join(',');
  const [repos, setRepos] = useState<RepoStatus[] | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    try { setRepos((await (await fetch(`/api/github/status${refresh ? '?refresh=1' : ''}`)).json()).repos ?? []); }
    catch { setRepos([]); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load, key]);
  return { repos, loading, reload: () => load(true) };
}

const HEALTH: Record<RepoStatus['health'], { label: string; tone: string }> = {
  failing: { label: 'Checks failing', tone: 'danger' },
  active: { label: 'Active', tone: 'ok' },
  quiet: { label: 'Quiet', tone: 'muted' },
  archived: { label: 'Archived', tone: 'muted' },
  unknown: { label: 'Unknown', tone: 'muted' },
};
const CHECKS: Record<RepoStatus['checks']['state'], string> = {
  passing: 'Checks passing', failing: 'Checks failing', running: 'Checks running', none: 'No checks', unknown: 'Checks unknown',
};

export function HealthPill({ s }: { s: RepoStatus }) {
  const h = s.error ? { label: 'Can’t read', tone: 'danger' } : HEALTH[s.health];
  return <span className={`gh-pill tone-${h.tone}`}>{h.label}</span>;
}

export function Github({ state, command, toast }: { state: State; command: Cmd; toast: Toast }) {
  const [list, setList] = useState<{ account: GithubAccountView; repos: RepoListing[]; cached?: boolean; fetchedAt?: string; problem?: string } | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const { repos: statuses, loading, reload } = useRepoStatus(state);

  const loadList = useCallback(async (refresh = false) => {
    setListing(true);
    try { setList(await (await fetch(`/api/github/repos${refresh ? '?refresh=1' : ''}`)).json()); }
    catch { setList({ account: { mode: 'off', problem: 'Could not reach the local server.' }, repos: [] }); }
    finally { setListing(false); }
  }, []);
  useEffect(() => { loadList(); }, [loadList]);

  const setAccess = async (repo: string, access: 'read' | 'none') => {
    setBusy(repo);
    const r = await command({ type: 'set_repo_access', repo, access });
    setBusy(null);
    toast(r.ok ? (access === 'read' ? `${repo}: connected (read-only)` : `${repo}: revoked; its cached status was removed`) : r.error, r.ok ? 'ok' : 'error');
  };

  const on = connected(state);
  const available = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list?.repos ?? []).filter((r) => !on.includes(r.fullName) && (!t || r.fullName.toLowerCase().includes(t) || (r.description ?? '').toLowerCase().includes(t)));
  }, [list, q, on.join(',')]);
  const problem = list?.account.problem ?? list?.problem;

  return (
    <div className="github">
      <section className="panel gh-intro" aria-labelledby="gh-title">
        <div className="gh-intro-top">
          <h2 id="gh-title">GitHub</h2>
          <span className="tag tag-readonly">READ-ONLY</span>
          {list?.account.mode === 'fixture' && <span className="tag tag-sim" title="Made-up repositories used by tests and screenshots">MADE-UP DATA</span>}
          <span className="grow" />
          {list?.account.login && <span className="muted small">Signed in on this Mac as <strong>{list.account.login}</strong></span>}
        </div>
        <p className="gh-lede">The Command Center only reads. It cannot push, comment, merge, open issues or change settings. Repositories are listed from the GitHub sign-in on this Mac; none is opened until you connect it, and you can revoke it at any time.</p>
      </section>

      {problem && (
        <div className="ks-warning" role="alert">
          <strong>GitHub is not reachable.</strong> {problem}
          <div className="small">Nothing else is affected: everything else in the Command Center keeps working.</div>
        </div>
      )}

      <section aria-labelledby="gh-connected">
        <div className="gh-section-head">
          <h2 className="section-title" id="gh-connected">Connected <span className="muted">({on.length})</span></h2>
          {on.length > 0 && <button className="btn btn-ghost gh-small" onClick={reload} disabled={loading}>{loading ? 'Reading…' : 'Read again'}</button>}
        </div>
        {on.length === 0 ? (
          <p className="muted gh-empty">No repository is connected yet. Pick one from the list below.</p>
        ) : (
          <ul className="gh-cards">
            {on.map((name) => {
              const s = statuses?.find((x) => x.fullName === name);
              const a = state.repoAccess[name];
              return (
                <li key={name} className="panel gh-card">
                  <div className="gh-card-top">
                    <span className="tag tag-live" title="Real data from GitHub, not simulated">LIVE</span>
                    <a className="strong gh-name" href={`https://github.com/${name}`} target="_blank" rel="noreferrer noopener">{name}</a>
                    {s && <HealthPill s={s} />}
                  </div>
                  {!s ? <p className="muted small">Reading…</p> : s.error ? <p className="t-danger small" role="alert">{s.error}</p> : <RepoFacts s={s} />}
                  <div className="gh-card-foot">
                    <span className="muted tiny grow">Connected by {a.by === 'founder' ? 'the Founder' : a.by === 'automated-check' ? 'an automated check' : a.by} · {new Date(a.at).toLocaleDateString([], { day: 'numeric', month: 'short' })} <ActorTag actor={a.by} />{s?.cached ? ' · from the local cache' : ''}{s?.fetchedAt ? ` · read ${timeAgo(s.fetchedAt)}` : ''}</span>
                    <button className="btn btn-ghost gh-small ks-revoke" disabled={busy === name} onClick={() => setAccess(name, 'none')} aria-label={`Revoke ${name}`}>Revoke</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="gh-available">
        <div className="gh-section-head">
          <h2 className="section-title" id="gh-available">Your repositories <span className="muted">(preview)</span></h2>
          <button className="btn btn-ghost gh-small" onClick={() => loadList(true)} disabled={listing}>{listing ? 'Listing…' : 'List again'}</button>
        </div>
        <p className="muted small gh-note">Preview only: the name and the facts GitHub shows in its list. Nothing inside a repository is read until you connect it.</p>
        {list && list.repos.length > 8 && (
          <label className="search gh-search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter repositories" aria-label="Filter repositories" /></label>
        )}
        {!list ? <p className="muted">Listing…</p> : available.length === 0 ? (
          <p className="muted gh-empty">{list.repos.length === 0 ? (problem ? 'No list yet.' : 'This sign-in can’t see any repositories.') : q ? 'No repository matches.' : 'Every repository in the list is connected.'}</p>
        ) : (
          <ul className="gh-rows">
            {available.map((r) => (
              <li key={r.fullName} className="gh-row">
                <div className="grow gh-row-main">
                  <div className="gh-row-top">
                    <span className="strong gh-name">{r.fullName}</span>
                    <span className="tag tag-kind">{r.private ? 'PRIVATE' : 'PUBLIC'}</span>
                    {r.fork && <span className="tag tag-kind">FORK</span>}
                    {r.archived && <span className="tag tag-kind">ARCHIVED</span>}
                  </div>
                  <div className="muted small clamp-1">{r.description ?? 'No description'}{r.pushedAt ? ` · pushed ${timeAgo(r.pushedAt)}` : ''}</div>
                </div>
                <button className="btn btn-ghost gh-small gh-connect" disabled={busy === r.fullName} onClick={() => setAccess(r.fullName, 'read')} aria-label={`Connect ${r.fullName} (read-only)`}>Connect (read-only)</button>
              </li>
            ))}
          </ul>
        )}
        {list?.fetchedAt && <p className="fineprint">Listed {timeAgo(list.fetchedAt)}{list.cached ? ' (from the local cache, refreshed every 10 minutes)' : ''}. Cached only on this Mac in the git-ignored <code>data/</code> folder.</p>}
      </section>
    </div>
  );
}

function RepoFacts({ s }: { s: RepoStatus }) {
  return (
    <>
      {s.description && <p className="small gh-desc">{s.description}</p>}
      <dl className="gh-facts">
        <div><dt>Last commit</dt><dd>{s.lastCommit ? <><span className="clamp-1">{s.lastCommit.message}</span><span className="muted tiny mono"><code>{s.lastCommit.sha}</code> on {s.defaultBranch}{s.lastCommit.date ? ` · ${timeAgo(s.lastCommit.date)}` : ''}{s.lastCommit.author ? ` · ${s.lastCommit.author}` : ''}</span></> : <span className="muted">No commits yet</span>}</dd></div>
        <div><dt>Checks</dt><dd className={`gh-checks ck-${s.checks.state}`}>{CHECKS[s.checks.state]}{s.checks.total ? <span className="muted"> · {s.checks.passed}/{s.checks.total} passed</span> : null}</dd></div>
        <div><dt>Open pull requests</dt><dd>{s.openPulls.length}{s.morePulls ? '+' : ''}</dd></div>
        <div><dt>Open issues</dt><dd>{s.openIssues ?? 'many'}</dd></div>
      </dl>
      {s.openPulls.length > 0 && (
        <ul className="gh-pulls">
          {s.openPulls.slice(0, 3).map((p) => <li key={p.number} className="small"><span className="muted mono">#{p.number}</span> {p.title}{p.draft && <span className="muted"> · draft</span>}</li>)}
        </ul>
      )}
      {s.hidden && <p className="muted tiny">Hidden because it looked like a secret or personal data: {s.hidden.join(', ')}.</p>}
    </>
  );
}

/** Connected repositories in Mission Control → Projects. Real data, marked LIVE. */
export function LiveRepoProjects({ state, go }: { state: State; go: (v: View) => void }) {
  const { repos } = useRepoStatus(state);
  if (!connected(state).length) {
    return <button className="link small gh-proj-cta" onClick={() => go('github')}>Connect a GitHub repository (read-only)</button>;
  }
  return (
    <>
      {(repos ?? []).map((s) => (
        <button key={s.fullName} className="project gh-project" onClick={() => go('github')}>
          <div className="project-top"><span className="tag tag-live">LIVE</span><span className="strong clamp-1">{s.fullName.split('/')[1]}</span><HealthPill s={s} /></div>
          <div className="muted small clamp-1">
            {s.error ? s.error : <>{s.lastCommit ? `Last commit ${s.lastCommit.date ? timeAgo(s.lastCommit.date) : ''}` : 'No commits yet'} · {s.openPulls.length}{s.morePulls ? '+' : ''} open PR{s.openPulls.length === 1 ? '' : 's'} · {CHECKS[s.checks.state].toLowerCase()}</>}
          </div>
        </button>
      ))}
    </>
  );
}
