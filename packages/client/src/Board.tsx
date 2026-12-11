import { useMemo, useState } from 'react';
import { agentFullName, checkMove, STATUS_LABEL, TASK_STATUSES } from '@acc/shared';
import type { State, Task, TaskStatus } from '@acc/shared';
import { AgentDot } from './Bot.tsx';
import { EvidenceTag, SourceTag, STATUS_COLOR, AgentName } from './ui.tsx';
import { IconSearch } from './icons.tsx';
import type { Command, CommandResult } from './api.ts';
import type { NewTaskPreset } from './NewTask.tsx';

const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 } as const;

export function Board({ state, command, toast, openTask, newTask }: {
  state: State; command: (c: Command) => Promise<CommandResult>; toast: (m: string, t?: 'error' | 'ok') => void; openTask: (id: string) => void; newTask: (p: NewTaskPreset) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [q, setQ] = useState('');
  const [project, setProject] = useState('');

  const tasks = useMemo(() => state.taskOrder.map((id) => state.tasks[id]).filter((t) =>
    (!project || t.projectId === project) && (!q || t.title.toLowerCase().includes(q.toLowerCase()))), [state, q, project]);

  const legal = (to: TaskStatus) => (dragging ? checkMove(state, dragging, to, 'founder') === null : false);

  const drop = async (to: TaskStatus) => {
    const id = dragging;
    setDragging(null); setOver(null);
    if (!id || state.tasks[id].status === to) return;
    const why = checkMove(state, id, to, 'founder');
    if (why) return toast(why, 'error');
    const r = await command({ type: 'move_task', taskId: id, to });
    if (!r.ok) toast(r.error, 'error');
  };

  return (
    <div className="board-wrap">
      <div className="board-tools">
        <label className="search"><IconSearch width={16} /><input placeholder="Filter tasks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter tasks" /></label>
        <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="">All projects</option>
          {state.projectOrder.map((id) => <option key={id} value={id}>{state.projects[id].name}</option>)}
        </select>
        <button className="btn btn-primary new-task-btn" onClick={() => newTask({})}>+ New task</button>
        <span className="muted small hide-sm">Drag cards between columns, or open a card to move it. Illegal moves are refused with a reason.</span>
      </div>
      <div className="board" role="list">
        {TASK_STATUSES.map((status) => {
          const col = tasks.filter((t) => t.status === status).sort((a, b) =>
            status === 'completed' ? b.updatedAt.localeCompare(a.updatedAt) : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
          const ok = legal(status);
          // Empty columns fold to a narrow strip so all seven fit; they open again while a card is dragged.
          const folded = !col.length && !dragging;
          return (
            <div key={status} role="listitem" aria-label={`${STATUS_LABEL[status]}, ${col.length} task${col.length === 1 ? '' : 's'}`}
              className={`column col-${status} ${folded ? 'folded' : ''} ${dragging ? (ok ? 'droppable' : 'not-droppable') : ''} ${over === status && ok ? 'over' : ''}`}
              style={{ ['--c' as string]: STATUS_COLOR[status] }}
              onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver(status); } }}
              onDragLeave={() => setOver((o) => (o === status ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(status); }}>
              <header className="column-head">
                <span className="status-pip" />
                <h2>{STATUS_LABEL[status]}</h2>
                <span className="count">{col.length}</span>
              </header>
              <div className="column-body">
                {col.map((t) => <Card key={t.id} t={t} state={state} dragging={dragging === t.id}
                  onDragStart={() => setDragging(t.id)} onDragEnd={() => { setDragging(null); setOver(null); }} onOpen={() => openTask(t.id)} />)}
                {!col.length && !folded && <div className="column-empty">{status === 'blocked' ? 'Nothing blocked' : 'Empty'}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Card({ t, state, dragging, onDragStart, onDragEnd, onOpen }: {
  t: Task; state: State; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onOpen: () => void;
}) {
  const p = state.projects[t.projectId];
  const a = t.assignee ? state.agents[t.assignee] : undefined;
  const labels = [...new Set(t.evidence.map((e) => e.label))];
  return (
    <article className={`card ${dragging ? "dragging" : ""} p-${t.priority}`} draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); onDragStart(); }}
      onDragEnd={onDragEnd}>
      <button className="card-hit" data-task={t.id} onClick={onOpen} aria-label={`Open ${t.title}`} />
      <div className="card-top">
        <span className="chip" style={{ ['--c' as string]: p?.color }}>{p?.name}</span>
        {t.priority === 'high' || t.priority === 'urgent' ? <span className={`prio prio-${t.priority}`}>{t.priority}</span> : null}
        <span className="grow" />
        <SourceTag source={t.source} compact />
      </div>
      <h3 className="card-title">{t.title}</h3>
      {t.status === 'blocked' && t.blockedReason && <p className="blocked-reason">{t.blockedReason}</p>}
      {t.status === 'in_progress' && <div className="meter thin"><span style={{ width: `${t.progress}%` }} /></div>}
      <div className="card-foot">
        {a ? <span className="row-inline small"><AgentDot color={a.color} name={agentFullName(a)} size={18} /><AgentName agent={a} /></span> : <span className="muted small">Unassigned</span>}
        <span className="grow" />
        {labels.map((l) => <EvidenceTag key={l} label={l} />)}
        {t.requiresApproval && t.status !== 'completed' && <span className="tag tag-gate" title="Needs Founder approval to complete">GATED</span>}
      </div>
    </article>
  );
}
