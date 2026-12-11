import { useState } from 'react';
import type { AgentScope, Approval, State } from '@acc/shared';
import { scopeOf } from '@acc/shared';
import { AgentDot } from './Bot.tsx';
import { agentFullName, actorName } from '@acc/shared';
import { EvidenceTag, SourceTag, timeAgo } from './ui.tsx';
import { IconCheck, IconX } from './icons.tsx';
import type { Command, CommandResult } from './api.ts';

const KIND_LABEL: Record<Approval['kind'], string> = {
  task_completion: 'Task completion', spending: 'Spending', permission: 'Permission', deployment: 'Deployment',
  background_session: 'Background AI session', new_project: 'New project', destructive: 'Delete or overwrite',
};

export function Inbox({ state, command, toast, openTask }: {
  state: State; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void; openTask: (id: string) => void;
}) {
  const all = state.approvalOrder.map((id) => state.approvals[id]);
  const pending = all.filter((a) => a.status === 'pending');
  const resolved = all.filter((a) => a.status !== 'pending').reverse().slice(0, 30);
  return (
    <div className="inbox">
      <header className="page-head">
        <h1>Founder inbox</h1>
        <p className="muted">Nothing that needs your approval happens without it. Agents can request; only you can decide.</p>
      </header>
      {pending.length === 0 ? (
        <div className="empty-state"><div className="empty-mark"><IconCheck width={28} height={28} /></div><h2>All clear</h2><p className="muted">No decisions are waiting for you.</p></div>
      ) : (
        <ul className="approvals">
          {pending.map((a) => <ApprovalCard key={a.id} a={a} state={state} command={command} toast={toast} openTask={openTask} />)}
        </ul>
      )}
      {resolved.length > 0 && (
        <section className="resolved">
          <h2 className="section-title">Decided</h2>
          <ul>
            {resolved.map((a) => (
              <li key={a.id} className={`resolved-row ${a.status}`}>
                <span className={`decision ${a.status}`}>{a.status === 'approved' ? <IconCheck width={14} /> : <IconX width={14} />}{a.status}</span>
                <span className="grow clamp-1">{a.title}</span>
                {a.note && <span className="muted small clamp-1 hide-sm">“{a.note}”</span>}
                <span className="muted small">{a.resolvedAt ? timeAgo(a.resolvedAt) : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ApprovalCard({ a, state, command, toast, openTask }: {
  a: Approval; state: State; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void; openTask: (id: string) => void;
}) {
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const task = a.taskId ? state.tasks[a.taskId] : undefined;
  const p = state.projects[a.projectId ?? task?.projectId ?? ''];
  const reqId = a.requestedBy.startsWith('agent:') ? a.requestedBy.slice(6) : undefined;
  const req = reqId ? state.agents[reqId] : undefined;
  const resolve = async (decision: 'approved' | 'rejected') => {
    setBusy(true);
    const r = await command({ type: 'resolve_approval', approvalId: a.id, decision, note: note || undefined });
    setBusy(false);
    toast(r.ok ? (decision === 'approved' ? 'Approved' : 'Sent back with your note') : r.error, r.ok ? 'ok' : 'error');
  };
  return (
    <li className="approval">
      <div className="approval-top">
        <span className="tag tag-kind">{KIND_LABEL[a.kind]}</span>
        {p && <span className="chip" style={{ ['--c' as string]: p.color }}>{p.name}</span>}
        <SourceTag source={a.source} />
        <span className="grow" />
        <span className="muted small">{timeAgo(a.requestedAt)}</span>
      </div>
      <h2 className="approval-title">{a.title}</h2>
      <p className="approval-why">{a.rationale}</p>
      {a.scopeChange && <ScopeDiff state={state} change={a.scopeChange} />}
      <div className="approval-meta">
        <span className="row-inline small">{req ? <AgentDot color={req.color} name={agentFullName(req)} size={18} /> : null}Requested by {actorName(state, a.requestedBy)}</span>
        {task && <button className="link small" onClick={() => openTask(task.id)}>Open task</button>}
        {task && <span className="row-inline">{[...new Set(task.evidence.map((e) => e.label))].map((l) => <EvidenceTag key={l} label={l} />)}</span>}
      </div>
      {rejecting && (
        <input className="note" placeholder="What should change? (optional)" value={note} onChange={(e) => setNote(e.target.value)} autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') resolve('rejected'); }} aria-label="Reason for rejecting" />
      )}
      <div className="approval-actions">
        <button className="btn btn-ok" disabled={busy} onClick={() => resolve('approved')}><IconCheck width={16} />Approve</button>
        {rejecting
          ? <button className="btn btn-danger" disabled={busy} onClick={() => resolve('rejected')}><IconX width={16} />Send back</button>
          : <button className="btn btn-ghost" disabled={busy} onClick={() => setRejecting(true)}><IconX width={16} />Reject…</button>}
      </div>
    </li>
  );
}

/** What a permission request would change, so the Founder approves exactly that. */
function ScopeDiff({ state, change }: { state: State; change: { agentId: string; scope: AgentScope } }) {
  const now = scopeOf(state, change.agentId);
  const next = change.scope;
  const projects = (p: AgentScope['projects']) => (p === 'all' ? 'all projects' : p.map((id) => state.projects[id]?.name ?? id).join(', ') || 'no projects');
  const rows: [string, string, string][] = [
    ['Work', now.kinds.join(', ') || 'none', next.kinds.join(', ') || 'none'],
    ['Projects', projects(now.projects), projects(next.projects)],
    ['Vaults', now.sources.join(', ') || 'none', next.sources.join(', ') || 'none'],
  ];
  return (
    <table className="scope-diff">
      <caption className="muted small">Permissions for {actorName(state, 'agent:' + change.agentId)}: now → if approved</caption>
      <tbody>{rows.map(([k, a, b]) => <tr key={k} className={a !== b ? 'changed' : ''}><th scope="row">{k}</th><td>{a}</td><td>→ {b}</td></tr>)}</tbody>
    </table>
  );
}
