// Knowledge: read-only view of approved vaults (today: Music Central Intelligence).
// Shows where every item came from (file, branch, commit) and says plainly when the
// local copy is not current. Nothing here writes to the vault or to the journal.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { KnowledgeSourceView, SourceAccess } from '@acc/shared';
import type { Command, CommandResult } from './api.ts';

type Cmd = (c: Command) => Promise<CommandResult>;
type Toast = (m: string, t?: 'error' | 'ok') => void;

const STATUS_TONE: Record<string, string> = {
  active: 'ok', live: 'info', 'waiting-on-founder': 'warn', paused: 'muted', unknown: 'muted', archived: 'muted',
};

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : 'unknown');

export function Knowledge({ command, toast }: { command: Cmd; toast: Toast }) {
  const [sources, setSources] = useState<KnowledgeSourceView[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (refresh = false) => {
    try {
      const r = await fetch(`/api/knowledge${refresh ? '?refresh=1' : ''}`);
      setSources((await r.json()).sources);
      setError('');
    } catch { setError('Could not reach the local server.'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const setAccess = async (s: KnowledgeSourceView, access: SourceAccess) => {
    const r = await command({ type: 'set_knowledge_access', sourceId: s.id, access });
    toast(r.ok ? `${s.name}: ${access === 'read' ? 'connected (read-only)' : access === 'preview' ? 'preview only' : 'revoked; its local index was removed'}` : r.error, r.ok ? 'ok' : 'error');
    load();
  };
  const redact = false;

  if (error) return <p className="t-danger">{error}</p>;
  if (!sources) return <p className="muted">Reading…</p>;
  if (!sources.length) return <p className="muted">No knowledge sources are approved yet.</p>;

  return (
    <div className="knowledge">
      {sources.filter((s) => s.kind === 'mci').map((s) => <Source key={s.id} s={s} reload={() => load(true)} redact={redact} setAccess={setAccess} />)}
      {sources.some((s) => s.kind === 'notes') && <h2 className="section-title">Other vaults</h2>}
      {sources.filter((s) => s.kind === 'notes').map((s) => <Source key={s.id} s={s} reload={() => load(true)} redact={redact} setAccess={setAccess} />)}
      <p className="fineprint">Sources are listed in <code>config/knowledge-sources.json</code>. A new vault is added only after the Founder approves it, first as a preview (file names only), then for reading.</p>
    </div>
  );
}

const ACCESS_LABEL: Record<SourceAccess, string> = { read: 'Connected', preview: 'Preview only', none: 'Not connected' };

function Source({ s, reload, redact, setAccess }: { s: KnowledgeSourceView; reload: () => void; redact: boolean; setAccess: (s: KnowledgeSourceView, a: SourceAccess) => void }) {
  const f = s.freshness;
  const state = s.stopped ? 'stopped' : s.access;
  return (
    <section className="panel ks" aria-labelledby={`ks-${s.id}`}>
      <header className="ks-head">
        <div className="grow">
          <h2 id={`ks-${s.id}`}>{s.name}</h2>
          <div className="muted small mono">{s.path}</div>
        </div>
        <span className="tag tag-readonly">READ-ONLY</span>
        <span className={`ks-state st-${state}`}>{s.stopped ? 'Stopped' : ACCESS_LABEL[s.access]}</span>
      </header>
      <div className="ks-actions" role="group" aria-label={`Access to ${s.name}`}>
        {s.access === 'read' && <button className="btn btn-ghost ks-refresh" onClick={reload}>Read again</button>}
        {s.access !== 'read' && <button className="btn btn-ghost ks-connect" onClick={() => setAccess(s, 'read')}>Connect (read-only)</button>}
        {s.access !== 'preview' && <button className="btn btn-ghost ks-preview" onClick={() => setAccess(s, 'preview')}>Preview only</button>}
        {s.access !== 'none' && <button className="btn btn-ghost ks-revoke" onClick={() => setAccess(s, 'none')}>Revoke</button>}
        <span className="muted tiny grow">Access set by: {s.accessSetBy}{s.cached ? ' · from the local index' : ''}</span>
      </div>
      {s.stopped && (
        <div className="ks-stop" role="alert">
          <strong>Stopped.</strong> {s.stopped.reason} Check {s.stopped.files.length === 1 ? 'this note' : 'these notes'} in Obsidian; nothing was changed:
          <ul>{s.stopped.files.map((x) => <li key={x} className="mono small">{x}</li>)}</ul>
        </div>
      )}
      {s.nestedSources && s.nestedSources.length > 0 && <p className="muted small">Listed separately as their own vaults: {s.nestedSources.map((n) => <code key={n}>{n}</code>)}</p>}
      {s.kind === 'notes' && s.access === 'read' && !s.stopped && !s.error && !f && <p className="muted small">Plain folder, not a git checkout: there is no branch to compare with. Each note shows when it was last modified.</p>}

      {s.error && <p className="t-danger" role="alert">{s.error}</p>}
      {s.access === 'none' && <p className="muted">Not approved: this folder is never opened.</p>}
      {s.access === 'preview' && <>
        <p className="muted">Preview only: these are the files the Command Center would read. Their contents are not opened until you approve reading.</p>
        <ul className="ks-files">{s.previewFiles?.map((p) => <li key={p} className="mono small">{p}</li>)}</ul>
      </>}

      {f && (
        <dl className="ks-git">
          <dt>Copy on this Mac</dt><dd>{f.isGit ? <>branch <code>{f.branch}</code> · commit <code>{f.commit}</code> · {day(f.commitDate)}</> : 'not a git checkout'}</dd>
          {f.officialCommit && <><dt>Vault branch</dt><dd><code>{f.officialBranch}</code> · commit <code>{f.officialCommit}</code> · {day(f.officialCommitDate)}{f.lastFetch && <span className="muted"> (as of the last fetch, {day(f.lastFetch)})</span>}</dd></>}
          {s.readAt && <><dt>Read</dt><dd>{new Date(s.readAt).toLocaleTimeString()}</dd></>}
        </dl>
      )}
      {f && f.warnings.length > 0 && (
        <div className="ks-warning" role="status">
          <strong>This copy is not current.</strong>
          <ul>{f.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          <span className="small">The Command Center does not update it. Shown as it is on disk.</span>
        </div>
      )}

      {s.projects && <>
        <h3 className="drawer-sub">Projects <span className="muted">({s.projects.length})</span></h3>
        <ul className="ks-projects">
          {s.projects.map((p) => (
            <li key={p.source.file + p.name} className="ks-project">
              <div className="ks-project-top">
                <span className="strong">{p.name}</span>
                <span className={`ks-status tone-${STATUS_TONE[p.status] ?? 'muted'}`}>{p.status}</span>
              </div>
              {p.nextStep && <div className="small">{redact ? <span className="muted">Next step hidden in this screenshot</span> : <><span className="muted">Next: </span>{p.nextStep}</>}</div>}
              <div className="muted tiny mono">{p.source.file} · {p.source.branch} @ {p.source.commit}{p.lastVerified ? ` · card verified ${p.lastVerified}` : ''}</div>
            </li>
          ))}
        </ul>
      </>}

      {s.decisions && <>
        <h3 className="drawer-sub">Founder decision queue</h3>
        {s.decisionQueueFile === null
          ? <p className="muted small">There is no <code>founder/DECISION_QUEUE.md</code> in this copy. It may exist on <code>{f?.officialBranch ?? 'main'}</code>.</p>
          : s.decisions.length
            ? <ul className="ks-list">{s.decisions.map((d) => <li key={d.title}>{d.title}<div className="muted tiny mono">{d.source.file} · {d.source.branch} @ {d.source.commit}</div></li>)}</ul>
            : <p className="muted small">The queue is empty.</p>}
      </>}

      {s.notes && <NoteList s={s} />}

      {s.reports && <>
        <h3 className="drawer-sub">Executive reports <span className="muted">({s.reports.length})</span></h3>
        <ul className="ks-list">
          {s.reports.map((r) => <li key={r.source.file}>{r.title}<div className="muted tiny mono">{r.date ? `${r.date} · ` : ''}{r.source.file} · {r.source.branch} @ {r.source.commit}</div></li>)}
        </ul>
      </>}
    </section>
  );
}

function NoteList({ s }: { s: KnowledgeSourceView }) {
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (s.notes ?? []).filter((n) => !t || n.title.toLowerCase().includes(t) || n.folder.toLowerCase().includes(t) || (n.tags ?? '').toLowerCase().includes(t));
  }, [s.notes, q]);
  const list = all ? shown : shown.slice(0, 30);
  return <>
    <h3 className="drawer-sub">Notes <span className="muted">({s.notes!.length}, newest first)</span></h3>
    {s.notes!.length > 8 && <label className="search ks-search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${s.name}`} aria-label={`Filter notes in ${s.name}`} /></label>}
    {s.notes!.length === 0 ? <p className="muted small">No Markdown notes here.</p> : (
      <ul className="ks-list ks-notes">
        {list.map((n) => (
          <li key={n.source.file}>
            <span className="strong">{n.title}</span>{n.tags && <span className="muted small"> · {n.tags}</span>}
            <div className="muted tiny mono">{n.source.file} · modified {day(n.modified)}{n.source.branch !== '(not git)' ? ` · ${n.source.branch} @ ${n.source.commit}` : ''}</div>
          </li>
        ))}
      </ul>
    )}
    {!all && shown.length > list.length && <button className="link ks-more" onClick={() => setAll(true)}>Show all {shown.length}</button>}
  </>;
}
