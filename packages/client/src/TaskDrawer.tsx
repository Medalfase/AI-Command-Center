import { useEffect, useRef, useState } from 'react';
import { agentFullName, checkMove, describeEvent, STATUS_LABEL, TASK_STATUSES } from '@acc/shared';
import type { JournalEvent, State } from '@acc/shared';
import { AgentDot } from './Bot.tsx';
import { clock, EvidenceTag, SourceTag, STATUS_COLOR, AgentName } from './ui.tsx';
import { IconX } from './icons.tsx';
import { AssignControl } from './NewTask.tsx';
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
      const f = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, [tabindex]:not([tabindex="-1"])')];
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

        <dl className="facts">
          <dt>Assignee</dt><dd>{assignee ? <span className="row-inline"><AgentDot color={assignee.color} name={agentFullName(assignee)} size={18} /><AgentName agent={assignee} /></span> : 'Unassigned'}</dd>
          <dt>Reviewer</dt><dd>{reviewer ? <span className="row-inline"><AgentDot color={reviewer.color} name={agentFullName(reviewer)} size={18} /><AgentName agent={reviewer} /></span> : '—'}</dd>
          <dt>Priority</dt><dd className="cap">{t.priority}</dd>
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

        <h3 className="drawer-sub">Evidence</h3>
        {t.evidence.length ? (
          <ul className="evidence">
            {t.evidence.map((e) => <li key={e.id}><EvidenceTag label={e.label} /><span>{e.summary}</span></li>)}
          </ul>
        ) : <p className="muted small">No evidence yet. A task is not done because an agent says so.</p>}

        <h3 className="drawer-sub">History</h3>
        <ol className="mini-history">
          {history.map((e) => <li key={e.seq}><span className="mono muted">{clock(e.ts)}</span><span>{describeEvent(state, e)}</span></li>)}
        </ol>
      </aside>
    </div>
  );
}
