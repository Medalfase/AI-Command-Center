import { useState } from 'react';
import type { AgentScope, Approval, State } from '@acc/shared';
import { scopeOf } from '@acc/shared';
import { AgentDot } from './Bot.tsx';
import { agentFullName, actorName } from '@acc/shared';
import { EvidenceTag, SourceTag, timeAgo } from './ui.tsx';
import { IconCheck, IconX } from './icons.tsx';
import type { Command, CommandResult } from './api.ts';
import { LiveRequest, LiveTag } from './Live.tsx';

const KIND_LABEL: Record<Approval['kind'], string> = {
  task_completion: 'Task completion', spending: 'Spending', permission: 'Permission', deployment: 'Deployment',
  background_session: 'Background AI session', new_project: 'New project', destructive: 'Delete or overwrite',
};

export function Inbox({ state, command, toast, openTask }: {
  state: State; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void; openTask: (id: string) => void;
}) {
  const all = state.approvalOrder.map((id) => state.approvals[id]);
  const pending = all.filter((a) => a.status === 'pending');
  // Real requests (yours, or about a live AI) always come first, never buried under simulated ones.
  const real = pending.filter((a) => a.source === 'live').reverse();
  const simulated = pending.filter((a) => a.source !== 'live');
  const resolved = all.filter((a) => a.status !== 'pending').reverse().slice(0, 30);
  return (
    <div className="inbox">
      <header className="page-head">
        <h1>Founder inbox</h1>
        <p className="muted">Nothing that needs your approval happens without it. Agents can request; only you can decide.</p>
      </header>
      {pending.length === 0 ? (
        <div className="empty-state"><div className="empty-mark"><IconCheck width={28} height={28} /></div><h2>All clear</h2><p className="muted">No decisions are waiting for you.</p></div>
      ) : <>
        {real.length > 0 && (
          <section className="inbox-group inbox-real" aria-label={`Real requests: ${real.length} waiting`}>
            <h2 className="inbox-group-head"><span className="tag tag-live">REAL</span>Needs you: real requests<span className="count">{real.length}</span></h2>
            <ul className="approvals">
              {real.map((a) => <ApprovalCard key={a.id} a={a} state={state} command={command} toast={toast} openTask={openTask} />)}
            </ul>
          </section>
        )}
        <BulkReject state={state} command={command} toast={toast} />
        {groups(state, simulated).map((g) => <Group key={g.key} g={g} state={state} command={command} toast={toast} openTask={openTask} />)}
      </>}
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
        {a.liveSession && <LiveTag />}
        <span className="grow" />
        <span className="muted small">{timeAgo(a.requestedAt)}</span>
      </div>
      <h2 className="approval-title">{a.title}</h2>
      <p className="approval-why">{a.rationale}</p>
      {a.scopeChange && <ScopeDiff state={state} change={a.scopeChange} />}
      <LiveRequest a={a} />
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

type Cmd = (c: Command) => Promise<CommandResult>;
type ToastFn = (m: string, t?: 'error' | 'ok') => void;
interface G { key: string; project: string; color?: string; kind: Approval['kind']; items: Approval[] }

/** Pending requests grouped by project, then by type, biggest groups first. */
function groups(state: State, pending: Approval[]): G[] {
  const map = new Map<string, G>();
  for (const a of pending) {
    const pid = a.projectId ?? (a.taskId ? state.tasks[a.taskId]?.projectId : undefined) ?? '';
    const key = `${pid}|${a.kind}`;
    if (!map.has(key)) map.set(key, { key, project: state.projects[pid]?.name ?? 'No project', color: state.projects[pid]?.color, kind: a.kind, items: [] });
    map.get(key)!.items.push(a);
  }
  return [...map.values()].sort((x, y) => x.project.localeCompare(y.project) || y.items.length - x.items.length);
}

function Group({ g, state, command, toast, openTask }: { g: G; state: State; command: Cmd; toast: ToastFn; openTask: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.items : g.items.slice(0, 3);
  return (
    <section className="inbox-group" aria-label={`${g.project}, ${KIND_LABEL[g.kind]}: ${g.items.length} waiting`}>
      <h2 className="inbox-group-head">
        <span className="chip" style={{ ['--c' as string]: g.color }}>{g.project}</span>
        <span className="tag tag-kind">{KIND_LABEL[g.kind]}</span>
        <span className="count">{g.items.length}</span>
      </h2>
      <ul className="approvals">
        {shown.map((a) => <ApprovalCard key={a.id} a={a} state={state} command={command} toast={toast} openTask={openTask} />)}
      </ul>
      {g.items.length > shown.length && <button className="link small" onClick={() => setAll(true)}>Show all {g.items.length}</button>}
    </section>
  );
}

/** The Founder's own bulk decision on requests the simulation made. Two clicks, each item journaled as a normal rejection. */
function BulkReject({ state, command, toast }: { state: State; command: Cmd; toast: ToastFn }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const sim = state.approvalOrder.filter((id) => state.approvals[id].status === 'pending' && state.approvals[id].source === 'simulated').length;
  if (!sim) return null;
  const run = async () => {
    setBusy(true);
    const r = await command({ type: 'reject_simulated_approvals' });
    setBusy(false); setConfirm(false);
    toast(r.ok ? `Rejected ${sim} simulated requests` : r.error, r.ok ? 'ok' : 'error');
  };
  return (
    <div className="bulk-reject">
      {!confirm ? (
        <button className="btn btn-ghost bulk-reject-btn" onClick={() => setConfirm(true)}><IconX width={16} />Reject all simulated requests ({sim})…</button>
      ) : (
        <div role="alertdialog" aria-label="Confirm rejecting all simulated requests" className="bulk-confirm">
          <p className="small">This rejects the <strong>{sim}</strong> requests the simulation made. Each one is recorded in the journal as your decision, and their tasks go back to work. Nothing is approved and nothing is deleted.</p>
          <div className="approval-actions">
            <button className="btn btn-danger bulk-reject-confirm" disabled={busy} onClick={run} autoFocus>Reject {sim}</button>
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
