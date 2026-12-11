import { useEffect, useRef, useState } from 'react';
import { actorName, agentFullName, checkMove, describeEvent, STATUS_LABEL, TASK_STATUSES, waitingReason } from '@acc/shared';
import type { JournalEvent, Priority, State } from '@acc/shared';
import { AgentDot } from './Bot.tsx';
import { clock, EvidenceTag, SourceTag, STATUS_COLOR, AgentName, timeAgo, dueInfo } from './ui.tsx';
import { IconX } from './icons.tsx';
import { AssignControl } from './NewTask.tsx';
import { LivePanel } from './Live.tsx';
import { searchEvents, type Command, type CommandResult } from './api.ts';

export function TaskDrawer({ state, taskId, onClose, command, toast }: {
  state: State; taskId: string; onClose: () => void; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void;
}) {
  const t = state.tasks[taskId];
  const [history, setHistory] = useState<JournalEvent[]>([]);
  useEffect(() => { searchEvents({ q: taskId, limit: 60 }).then((r) => setHistory(r.events.filter((e) => e.type !== 'usage.recorded'))); }, [taskId, t?.updatedAt]);
  const panel = useRef<HTMLElement>(null);
  // Remember what opened the dialog and give focus back to it on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      // A moved card is re-rendered in its new column, so fall back to finding it again.
      const target = opener?.isConnected ? opener : document.querySelector<HTMLElement>(`.card-hit[data-task="${CSS.escape(taskId)}"]`);
      target?.focus();
    };
  }, []);
  // Escape closes; Tab stays inside the dialog.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!t) return null;
  const p = state.projects[t.projectId];
  const assignee = t.assignee ? state.agents[t.assignee] : undefined;
  const reviewer = t.reviewer ? state.agents[t.reviewer] : undefined;
  const targets = TASK_STATUSES.filter((s) => s !== t.status);

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside ref={panel} className="drawer" role="dialog" aria-modal="true" aria-label={t.title} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <span className="chip" style={{ ['--c' as string]: p?.color }}>{p?.name}</span>
          <SourceTag source={t.source} />
          <span className="grow" />
          <button className="icon-btn" onClick={onClose} aria-label="Close" autoFocus><IconX /></button>
        </header>
        <h2 className="drawer-title">{t.title}</h2>
        <div className="drawer-status" style={{ ['--c' as string]: STATUS_COLOR[t.status] }}><span className="status-pip" />{STATUS_LABEL[t.status]}{t.status === 'in_progress' && ` · ${t.progress}%`}</div>
        {t.blockedReason && t.status === 'blocked' && <p className="blocked-reason">{t.blockedReason}</p>}
        {waitingReason(state, t.id) && <p className="waiting-reason" role="note">🔒 {waitingReason(state, t.id)}. It can’t start until {(t.dependsOn?.length ?? 0) > 1 ? 'they are' : 'that is'} completed.</p>}

        <dl className="facts">
          <dt>Assignee</dt><dd>{assignee ? <span className="row-inline"><AgentDot color={assignee.color} name={agentFullName(assignee)} size={18} /><AgentName agent={assignee} /></span> : 'Unassigned'}</dd>
          <dt>Reviewer</dt><dd>{reviewer ? <span className="row-inline"><AgentDot color={reviewer.color} name={agentFullName(reviewer)} size={18} /><AgentName agent={reviewer} /></span> : '—'}</dd>
          <dt><label htmlFor="drawer-prio">Priority</label></dt>
          <dd><select id="drawer-prio" value={t.priority} onChange={async (e) => { const r = await command({ type: 'update_task', taskId: t.id, priority: e.target.value as Priority }); if (!r.ok) toast(r.error); }}>
            {(['urgent', 'high', 'normal', 'low'] as const).map((p) => <option key={p} value={p}>{p}</option>)}
          </select></dd>
          <dt><label htmlFor="drawer-due">Deadline</label></dt>
          <dd className="row-inline">
            <input id="drawer-due" type="date" value={t.due ?? ''} onChange={async (e) => { const r = await command({ type: 'update_task', taskId: t.id, due: e.target.value || null }); if (!r.ok) toast(r.error); }} />
            {t.due && <span className={`due ${dueInfo(t.due, t.status).tone}`}>{dueInfo(t.due, t.status).label}</span>}
          </dd>
          <dt>Approval</dt><dd>{t.requiresApproval ? 'Founder approval required to complete' : 'Not required'}</dd>
          <dt>ID</dt><dd className="mono">{t.id}</dd>
        </dl>

        {(t.status === 'backlog' || t.status === 'planned') && <>
          <h3 className="drawer-sub">Assign to</h3>
          <AssignControl state={state} taskId={t.id} command={command} toast={toast} />
        </>}
        {t.description && <><h3 className="drawer-sub">Acceptance criteria</h3><p className="small pre-wrap">{t.description}</p></>}

        <h3 className="drawer-sub">Move to</h3>
        <div className="move-grid">
          {targets.map((s) => {
            const why = checkMove(state, t.id, s, 'founder');
            return (
              <button key={s} className="move-btn" disabled={!!why} title={why ?? `Move to ${STATUS_LABEL[s]}`} style={{ ['--c' as string]: STATUS_COLOR[s] }}
                onClick={async () => { const r = await command({ type: 'move_task', taskId: t.id, to: s }); toast(r.ok ? `Moved to ${STATUS_LABEL[s]}` : r.error, r.ok ? 'ok' : 'error'); }}>
                <span className="status-pip" />{STATUS_LABEL[s]}
              </button>
            );
          })}
        </div>

        <LivePanel state={state} taskId={t.id} command={command} toast={toast} />

        <h3 className="drawer-sub">Evidence</h3>
        {t.evidence.length ? (
          <ul className="evidence">
            {t.evidence.map((e) => <li key={e.id}><EvidenceTag label={e.label} /><span>{e.summary}<span className="muted tiny"> · {actorName(state, e.by)}{e.proof ? ` · ${e.proof.command} exited ${e.proof.exitCode}` : ''}</span></span></li>)}
          </ul>
        ) : <p className="muted small">No evidence yet. A task can’t be completed without at least one evidence record, and an agent saying it’s done is not proof.</p>}
        <EvidenceForm taskId={t.id} command={command} toast={toast} />

        <h3 className="drawer-sub">Waits on</h3>
        <Dependencies state={state} taskId={t.id} command={command} toast={toast} />

        <h3 className="drawer-sub">Comments <span className="muted">({t.comments?.length ?? 0})</span></h3>
        {(t.comments ?? []).length > 0 && (
          <ul className="comments">
            {t.comments!.map((c) => <li key={c.id}><span className="strong small">{actorName(state, c.by)}</span> <span className="muted tiny">{timeAgo(c.ts)}</span><p className="small pre-wrap">{c.text}</p></li>)}
          </ul>
        )}
        <CommentForm taskId={t.id} command={command} toast={toast} />

        <h3 className="drawer-sub">History</h3>
        <ol className="mini-history">
          {history.map((e) => <li key={e.seq}><span className="mono muted">{clock(e.ts)}</span><span>{describeEvent(state, e)}</span></li>)}
        </ol>
      </aside>
    </div>
  );
}

type Cmd = (c: Command) => Promise<CommandResult>;
type Toast = (m: string, t?: 'error' | 'ok') => void;

function CommentForm({ taskId, command, toast }: { taskId: string; command: Cmd; toast: Toast }) {
  const [text, setText] = useState('');
  return (
    <form className="inline-form" onSubmit={async (e) => {
      e.preventDefault();
      const r = await command({ type: 'comment_task', taskId, text });
      if (r.ok) setText(''); else toast(r.error);
    }}>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment" aria-label="Comment" />
      <button className="btn btn-ghost comment-btn" type="submit" disabled={!text.trim()}>Comment</button>
    </form>
  );
}

function EvidenceForm({ taskId, command, toast }: { taskId: string; command: Cmd; toast: Toast }) {
  const [label, setLabel] = useState<'DOCUMENTED ONLY' | 'UNTESTED'>('DOCUMENTED ONLY');
  const [summary, setSummary] = useState('');
  return (
    <form className="inline-form evidence-form" onSubmit={async (e) => {
      e.preventDefault();
      const r = await command({ type: 'add_evidence', taskId, label, summary });
      if (r.ok) { setSummary(''); toast('Evidence added', 'ok'); } else toast(r.error);
    }}>
      <select value={label} onChange={(e) => setLabel(e.target.value as typeof label)} aria-label="Evidence label">
        <option value="DOCUMENTED ONLY">DOCUMENTED ONLY</option>
        <option value="UNTESTED">UNTESTED</option>
      </select>
      <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What is the evidence?" aria-label="Evidence summary" />
      <button className="btn btn-ghost" type="submit" disabled={!summary.trim()}>Add evidence</button>
      <p className="muted tiny full">VERIFIED is never typed in: it only comes from an automatic check that passed.</p>
    </form>
  );
}

function Dependencies({ state, taskId, command, toast }: { state: State; taskId: string; command: Cmd; toast: Toast }) {
  const t = state.tasks[taskId];
  const deps = t.dependsOn ?? [];
  const [pick, setPick] = useState('');
  const options = state.taskOrder.filter((id) => id !== taskId && !deps.includes(id) && state.tasks[id].status !== 'completed');
  const set = async (next: string[]) => {
    const r = await command({ type: 'set_dependencies', taskId, dependsOn: next });
    if (!r.ok) toast(r.error); else setPick('');
  };
  return <>
    {deps.length ? (
      <ul className="deps">
        {deps.map((id) => {
          const d = state.tasks[id];
          return (
            <li key={id} style={{ ['--c' as string]: STATUS_COLOR[d?.status ?? 'backlog'] }}>
              <span className="status-pip" /><span className="grow">{d?.title ?? id} <span className="muted tiny">{d ? STATUS_LABEL[d.status] : 'missing'}</span></span>
              <button className="link small" onClick={() => set(deps.filter((x) => x !== id))} aria-label={`Stop waiting on ${d?.title ?? id}`}>Remove</button>
            </li>
          );
        })}
      </ul>
    ) : <p className="muted small">Nothing. It can start whenever it is planned.</p>}
    <div className="inline-form">
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Add a task this one waits on">
        <option value="">Add a task this waits on…</option>
        {options.map((id) => <option key={id} value={id}>{state.tasks[id].title}</option>)}
      </select>
      <button className="btn btn-ghost dep-add" disabled={!pick} onClick={() => set([...deps, pick])}>Add</button>
    </div>
  </>;
}
