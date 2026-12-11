// "New task" / "Give a job": the Founder creates a task and, optionally, picks who does it.
// Only agents whose capabilities fit the type of work can be picked; the others are listed
// with the reason. The server checks the same rule (canTake) before anything is journaled.
import { useEffect, useRef, useState } from 'react';
import { agentFullName, canTake, KIND_LABEL } from '@acc/shared';
import type { Priority, State, WorkKind } from '@acc/shared';
import { IconX } from './icons.tsx';
import type { Command, CommandResult } from './api.ts';

const KINDS: WorkKind[] = ['design', 'code', 'research', 'plan', 'review'];
const PRIORITIES: Priority[] = ['low', 'normal', 'high', 'urgent'];

export interface NewTaskPreset { assignee?: string }

/** Keeps Tab inside a dialog, closes on Escape, and gives focus back to the opener. */
export function useDialog(onClose: () => void) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);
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
  return panel;
}

export function NewTaskDialog({ state, preset, onClose, command, toast }: {
  state: State; preset: NewTaskPreset; onClose: () => void; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void;
}) {
  const panel = useDialog(onClose);
  const presetAgent = preset.assignee ? state.agents[preset.assignee] : undefined;
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState(state.projectOrder[0] ?? '');
  const [kind, setKind] = useState<WorkKind>(presetAgent?.capabilities[0] ?? 'design');
  const [priority, setPriority] = useState<Priority>('normal');
  const [acceptance, setAcceptance] = useState('');
  const [assignee, setAssignee] = useState(preset.assignee ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const able = state.agentOrder.filter((id) => !canTake(state, id, kind, projectId));
  const unable = state.agentOrder.filter((id) => canTake(state, id, kind, projectId));
  const assigneeProblem = assignee ? canTake(state, assignee, kind, projectId) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setError('Give the task a title.'); return; }
    if (assigneeProblem) { setError(assigneeProblem); return; }
    setBusy(true);
    const r = await command({ type: 'create_task', projectId, title, kind, priority, acceptance, assignee: assignee || undefined });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    toast(assignee ? `Task created and given to ${agentFullName(state.agents[assignee])}` : 'Task created in Backlog', 'ok');
    onClose();
  };

  return (
    <div className="drawer-scrim" onClick={onClose}>
      <aside ref={panel} className="drawer" role="dialog" aria-modal="true" aria-labelledby="new-task-title" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <span className="tag tag-live">YOUR ACTION</span>
          <span className="grow" />
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconX /></button>
        </header>
        <h2 className="drawer-title" id="new-task-title">{presetAgent ? `Give ${agentFullName(presetAgent)} a job` : 'New task'}</h2>
        <p className="muted small">Recorded in the journal as your action. The agents are simulated: nothing real will be built.</p>
        <form className="form" onSubmit={submit}>
          <label className="field"><span>Title</span>
            <input autoFocus value={title} onChange={(e) => { setTitle(e.target.value); setError(''); }} maxLength={140} placeholder="e.g. Polish the office lounge" required />
          </label>
          <div className="field-row">
            <label className="field"><span>Project</span>
              <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                {state.projectOrder.map((id) => <option key={id} value={id}>{state.projects[id].name}</option>)}
              </select>
            </label>
            <label className="field"><span>Type of work</span>
              <select value={kind} onChange={(e) => { setKind(e.target.value as WorkKind); setError(''); }}>
                {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k][0].toUpperCase() + KIND_LABEL[k].slice(1)}</option>)}
              </select>
            </label>
            <label className="field"><span>Priority</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
              </select>
            </label>
          </div>
          <label className="field"><span>Acceptance criteria <span className="muted">(what “done” means)</span></span>
            <textarea rows={3} value={acceptance} onChange={(e) => setAcceptance(e.target.value)} maxLength={2000} placeholder="e.g. Works on a phone; reviewed; I approve the result" />
          </label>
          <label className="field"><span>Assign to</span>
            <select value={assignee} onChange={(e) => { setAssignee(e.target.value); setError(''); }} aria-describedby="assign-help">
              <option value="">Let ChatGPT (the planner) decide</option>
              {able.map((id) => <option key={id} value={id}>{agentFullName(state.agents[id])} · {state.agents[id].roleLabel}</option>)}
              {assignee && assigneeProblem && <option value={assignee}>{agentFullName(state.agents[assignee])} (can’t take this)</option>}
            </select>
          </label>
          <div id="assign-help" className="assign-help">
            {assigneeProblem && <p className="t-danger small" role="alert">{assigneeProblem}. Pick another type of work or another agent.</p>}
            {unable.length > 0 && (
              <ul className="cant-list">
                {unable.map((id) => <li key={id} className="muted small">{canTake(state, id, kind, projectId)}.</li>)}
              </ul>
            )}
          </div>
          {error && !assigneeProblem && <p className="t-danger small" role="alert">{error}</p>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !!assigneeProblem}>Create task</button>
          </div>
        </form>
      </aside>
    </div>
  );
}

/** "Assign to…" inside a task: capable agents only, with reasons for the rest. */
export function AssignControl({ state, taskId, command, toast }: {
  state: State; taskId: string; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void;
}) {
  const t = state.tasks[taskId];
  const [pick, setPick] = useState('');
  if (!t) return null;
  if (t.status !== 'backlog' && t.status !== 'planned') return <p className="muted small">Work has started, so it can’t be reassigned.</p>;
  const options = state.agentOrder.filter((id) => id !== t.assignee);
  const problem = pick ? canTake(state, pick, t.kind, t.projectId) : null;
  return (
    <div className="assign">
      <div className="assign-row">
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Assign to" aria-describedby="assign-why">
          <option value="">Choose an agent…</option>
          {options.map((id) => <option key={id} value={id}>{agentFullName(state.agents[id])}{canTake(state, id, t.kind, t.projectId) ? ' (can’t take this)' : ''}</option>)}
        </select>
        <button className="btn btn-primary assign-btn" disabled={!pick || !!problem}
          onClick={async () => { const r = await command({ type: 'assign_task', taskId: t.id, assignee: pick }); toast(r.ok ? `Given to ${agentFullName(state.agents[pick])}` : r.error, r.ok ? 'ok' : 'error'); if (r.ok) setPick(''); }}>
          Assign
        </button>
      </div>
      <p id="assign-why" className={problem ? 't-danger small' : 'muted small'} role={problem ? 'alert' : undefined}>
        {problem ? `${problem}.` : `This is ${KIND_LABEL[t.kind]} work. Only agents who do ${KIND_LABEL[t.kind]} can take it.`}
      </p>
    </div>
  );
}
