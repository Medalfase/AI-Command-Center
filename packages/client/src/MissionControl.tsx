import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { describeEvent, effectiveActor, STATUS_LABEL } from '@acc/shared';
import type { JournalEvent, State, Task } from '@acc/shared';
import { Bot, AgentDot } from './Bot.tsx';
import { ACTIVITY_LABEL, ActorTag, SourceTag, STATUS_COLOR, timeAgo } from './ui.tsx';
import { IconAlert, IconArrow, IconCheck, IconX } from './icons.tsx';
import type { Command, CommandResult } from './api.ts';
import type { View } from './App.tsx';

interface Props {
  state: State;
  recent: JournalEvent[];
  mode: 'lively' | 'professional';
  go: (v: View) => void;
  command: (c: Command) => Promise<CommandResult>;
  toast: (msg: string, tone?: 'error' | 'ok') => void;
  openTask: (id: string) => void;
}

export function MissionControl({ state, recent, mode, go, command, toast, openTask }: Props) {
  const tasks = state.taskOrder.map((id) => state.tasks[id]);
  const pending = state.approvalOrder.map((id) => state.approvals[id]).filter((a) => a.status === 'pending');
  const active = tasks.filter((t) => t.status === 'in_progress' || t.status === 'in_review');
  const blocked = tasks.filter((t) => t.status === 'blocked');
  const done = tasks.filter((t) => t.status === 'completed');

  return (
    <div className="mission">
      <section className="stats" aria-label="At a glance">
        <Stat tone="accent" label="Active" value={active.length} hint={`${tasks.filter((t) => t.status === 'in_progress').length} in progress · ${tasks.filter((t) => t.status === 'in_review').length} in review`} onClick={() => go('board')} />
        <Stat tone="danger" label="Blocked" value={blocked.length} hint={blocked[0]?.blockedReason ?? 'Nothing blocked'} onClick={() => go('board')} />
        <Stat tone="warn" label="Needs you" value={pending.length} hint={pending.length ? 'Approvals waiting' : 'Inbox clear'} onClick={() => go('inbox')} pulse={pending.length > 0} />
        <Stat tone="ok" label="Completed" value={done.length} hint={done.length ? `Last: ${done.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0].title}` : 'None yet'} onClick={() => go('board')} />
      </section>

      <section className="panel floor-panel" aria-label="Agent floor">
        <header className="panel-head">
          <h2>The Floor</h2>
          <span className="muted small">{state.agentOrder.filter((id) => state.agents[id].enabled).length} agents · poses follow real journal events</span>
        </header>
        {mode === 'lively' ? <Floor state={state} recent={recent} openTask={openTask} /> : <AgentList state={state} openTask={openTask} />}
      </section>

      <div className="mission-grid">
        <section className="panel stream-panel" aria-label="Activity stream">
          <header className="panel-head"><h2>Activity</h2><span className="muted small">live from the journal</span></header>
          <ActivityStream state={state} recent={recent} />
        </section>

        <div className="mission-side">
          {pending.length > 0 && (
            <section className="panel approvals-panel" aria-label="Approvals">
              <header className="panel-head"><h2>Awaiting your approval</h2><button className="link" onClick={() => go('inbox')}>Inbox <IconArrow width={14} /></button></header>
              <ul className="mini-approvals">
                {pending.slice(0, 3).map((a) => (
                  <li key={a.id}>
                    <div className="grow">
                      <div className="strong clamp-1">{a.title.replace(/^Mark “(.*)” as completed$/, '$1')}</div>
                      <div className="muted small">{state.projects[a.projectId ?? '']?.name ?? 'Project'} · {timeAgo(a.requestedAt)}</div>
                    </div>
                    <button className="icon-btn ok" aria-label={`Approve ${a.title}`} onClick={async () => { const r = await command({ type: 'resolve_approval', approvalId: a.id, decision: 'approved' }); toast(r.ok ? 'Approved' : r.error, r.ok ? 'ok' : 'error'); }}><IconCheck /></button>
                    <button className="icon-btn danger" aria-label={`Reject ${a.title}`} onClick={async () => { const r = await command({ type: 'resolve_approval', approvalId: a.id, decision: 'rejected' }); toast(r.ok ? 'Sent back for changes' : r.error, r.ok ? 'ok' : 'error'); }}><IconX /></button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <UsagePanel state={state} />

          <section className="panel" aria-label="Projects">
            <header className="panel-head"><h2>Projects</h2></header>
            <div className="projects">
              {state.projectOrder.map((id) => {
                const p = state.projects[id];
                const pt = tasks.filter((t) => t.projectId === id);
                const pc = pt.filter((t) => t.status === 'completed').length;
                const pb = pt.filter((t) => t.status === 'blocked').length;
                const pa = pt.filter((t) => t.status === 'awaiting_approval').length;
                return (
                  <article key={id} className="project" style={{ ['--c' as string]: p.color }}>
                    <div className="project-top"><span className="project-dot" /><span className="strong">{p.name}</span><span className="muted small">{p.kind}</span></div>
                    <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={pt.length} aria-valuenow={pc} aria-label={`${p.name}: ${pc} of ${pt.length} tasks completed`}><span style={{ width: `${pt.length ? (pc / pt.length) * 100 : 0}%` }} /></div>
                    <div className="muted small">{pc}/{pt.length} done{pb ? <> · <span className="t-danger">{pb} blocked</span></> : null}{pa ? <> · <span className="t-warn">{pa} awaiting you</span></> : null}</div>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="panel" aria-label="Queue">
            <header className="panel-head"><h2>Queue</h2><span className="muted small">backlog + planned</span></header>
            <ul className="queue">
              {tasks.filter((t) => t.status === 'planned' || t.status === 'backlog').slice(0, 6).map((t) => (
                <li key={t.id}><button className="row-btn" onClick={() => openTask(t.id)}>
                  <span className="status-pip" style={{ background: STATUS_COLOR[t.status] }} />
                  <span className="grow clamp-1">{t.title}</span>
                  <span className="muted small">{STATUS_LABEL[t.status]}</span>
                </button></li>
              ))}
              {!tasks.some((t) => t.status === 'planned' || t.status === 'backlog') && <li className="muted small empty">Queue is empty</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, tone, onClick, pulse }: { label: string; value: number; hint: string; tone: string; onClick: () => void; pulse?: boolean }) {
  return (
    <button className={`stat tone-${tone} ${pulse ? 'pulse' : ''}`} onClick={onClick}>
      <span className="stat-label">{label}</span>
      <span className="stat-value" key={value}>{value}</span>
      <span className="stat-hint clamp-1">{hint}</span>
    </button>
  );
}

// ------------------------------------------------------------------ floor

function Floor({ state, recent, openTask }: { state: State; recent: JournalEvent[]; openTask: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const stations = useRef(new Map<string, HTMLElement>());
  const seen = useRef<number>(recent.at(-1)?.seq ?? 0);
  const [packets, setPackets] = useState<{ key: number; x: number; y: number; dx: number; dy: number; color: string; label: string }[]>([]);

  // Hand-off packets fly only when an artifact.handoff event arrives.
  useLayoutEffect(() => {
    const fresh = recent.filter((e) => e.seq > seen.current);
    if (!fresh.length) return;
    seen.current = fresh.at(-1)!.seq;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const add = fresh.flatMap((e) => {
      if (e.type !== 'artifact.handoff') return [];
      const a = stations.current.get(e.payload.from)?.getBoundingClientRect();
      const b = stations.current.get(e.payload.to)?.getBoundingClientRect();
      if (!a || !b) return [];
      const x = a.left + a.width / 2 - box.left, y = a.top + 40 - box.top;
      return [{ key: e.seq, x, y, dx: b.left + b.width / 2 - box.left - x, dy: b.top + 40 - box.top - y, color: state.agents[e.payload.from]?.color ?? '#fff', label: e.payload.artifact }];
    });
    if (add.length) {
      setPackets((p) => [...p, ...add]);
      setTimeout(() => setPackets((p) => p.filter((x) => !add.includes(x))), 1500);
    }
  }, [recent, state.agents]);

  return (
    <div className="floor" ref={ref}>
      {state.agentOrder.map((id) => {
        const a = state.agents[id];
        const p = state.presence[id];
        const task: Task | undefined = p?.taskId ? state.tasks[p.taskId] : undefined;
        const act = state.paused ? 'paused' : a.enabled ? p?.activity ?? 'idle' : 'idle';
        return (
          <article key={id} className={`station ${a.enabled ? '' : 'disabled'}`} data-activity={act} style={{ ['--c' as string]: a.color }}
            ref={(el) => { if (el) stations.current.set(id, el); else stations.current.delete(id); }}>
            <div className="station-glow" />
            <Bot size={92} color={a.color} activity={p?.activity ?? 'idle'} paused={state.paused} label={`${a.name}, ${ACTIVITY_LABEL[act]}`} />
            <div className="station-desk" />
            <div className="station-info">
              <div className="station-name"><span className="strong">{a.name}</span><SourceTag source={a.source} compact /></div>
              <div className="muted small">{a.roleLabel}</div>
              <div className="station-activity" key={act + (p?.since ?? '')}>
                <span className="activity-dot" />{a.enabled ? ACTIVITY_LABEL[act] : 'Disabled'}
              </div>
              {task && act !== 'idle' ? (
                <button className="station-task clamp-1" onClick={() => openTask(task.id)} title={task.title}>{task.title}</button>
              ) : <div className="station-task muted">No assignment</div>}
              {task?.status === 'in_progress' && <div className="meter thin"><span style={{ width: `${task.progress}%` }} /></div>}
            </div>
          </article>
        );
      })}
      {packets.map((p) => (
        <div key={p.key} className="packet" style={{ left: p.x, top: p.y, ['--dx' as string]: `${p.dx}px`, ['--dy' as string]: `${p.dy}px`, ['--c' as string]: p.color }} aria-hidden>
          <span className="packet-label">{p.label}</span>
        </div>
      ))}
    </div>
  );
}

function AgentList({ state, openTask }: { state: State; openTask: (id: string) => void }) {
  return (
    <ul className="agent-list">
      {state.agentOrder.map((id) => {
        const a = state.agents[id];
        const p = state.presence[id];
        const act = state.paused ? 'paused' : p?.activity ?? 'idle';
        const task = p?.taskId ? state.tasks[p.taskId] : undefined;
        return (
          <li key={id} data-activity={act}>
            <AgentDot color={a.color} name={a.name} />
            <span className="strong">{a.name}</span>
            <span className="muted small hide-sm">{a.roleLabel}</span>
            <span className="activity-chip"><span className="activity-dot" />{ACTIVITY_LABEL[act]}</span>
            {task && act !== 'idle' ? <button className="link clamp-1 grow" onClick={() => openTask(task.id)}>{task.title}</button> : <span className="grow" />}
            <SourceTag source={a.source} compact />
          </li>
        );
      })}
    </ul>
  );
}

// ------------------------------------------------------------------ stream

const STREAM_TYPES = new Set(['message.sent', 'task.moved', 'approval.requested', 'approval.resolved', 'evidence.added', 'artifact.handoff', 'system.paused', 'system.resumed', 'task.created', 'agent.enabled', 'journal.annotated']);

function ActivityStream({ state, recent }: { state: State; recent: JournalEvent[] }) {
  const items = useMemo(() => recent.filter((e) => STREAM_TYPES.has(e.type)).slice(-40).reverse(), [recent]);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  if (!items.length) return <p className="muted empty">No activity yet.</p>;
  return (
    <ol className="stream" tabIndex={0} aria-label="Activity, newest first" aria-live="polite" aria-relevant="additions">
      {items.map((e) => {
        const actor = effectiveActor(state, e);
        const agentId = actor.startsWith('agent:') ? actor.slice(6) : undefined;
        const agent = agentId ? state.agents[agentId] : undefined;
        const important = e.type === 'approval.requested' || e.type === 'system.paused' || (e.type === 'task.moved' && (e.payload.to === 'blocked' || e.payload.to === 'completed'));
        const text = e.type === 'message.sent' ? e.payload.message.text : describeEvent(state, e);
        return (
          <li key={e.seq} className={`stream-item ${important ? 'important' : ''} type-${e.type.replace('.', '-')}`} data-to={e.type === 'task.moved' ? e.payload.to : undefined}>
            {agent ? <AgentDot color={agent.color} name={agent.name} size={26} /> : <span className={`agent-dot sys ${actor === 'founder' ? 'founder' : ''}`} style={{ width: 26, height: 26 }}>{actor === 'founder' ? 'G' : '•'}</span>}
            <div className="grow">
              <div className="stream-meta">
                <span className="strong">{agent?.name ?? (actor === 'founder' ? 'You' : actor === 'automated-check' ? 'Automated check' : 'System')}</span>
                <ActorTag actor={actor} corrected={!!state.annotations?.[e.seq]} />
                {e.type === 'task.moved' && e.payload.to === 'blocked' && <IconAlert width={13} className="t-danger" />}
                <span className="muted small">{timeAgo(e.ts)}</span>
                <SourceTag source={e.source} compact />
              </div>
              <div className="stream-text">{text}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------------ usage

function UsagePanel({ state }: { state: State }) {
  const ceiling = state.approvalOrder.reduce((n, id) => {
    const a = state.approvals[id];
    return a.kind === 'spending' && a.status === 'approved' ? n + (a.amountUsd ?? 0) : n;
  }, state.baseSpendCeilingUsd);
  const reqs = Object.values(state.usage).reduce((n, u) => n + u.requests, 0);
  return (
    <section className="panel usage" aria-label="Usage and spending">
      <header className="panel-head"><h2>Usage</h2><span className="muted small">observed by the Command Center</span></header>
      <div className="usage-top">
        <div><div className="usage-big">${state.spentUsd.toFixed(2)}</div><div className="muted small">spent · ceiling ${ceiling.toFixed(2)}</div></div>
        <div><div className="usage-big">{reqs.toLocaleString()}</div><div className="muted small">simulated steps</div></div>
      </div>
      <table className="usage-table">
        <thead><tr><th>Agent</th><th>Steps</th><th>Tokens</th><th>Quota left</th></tr></thead>
        <tbody>
          {state.agentOrder.map((id) => {
            const a = state.agents[id];
            const u = state.usage[id];
            return (
              <tr key={id}>
                <td><span className="row-inline"><AgentDot color={a.color} name={a.name} size={18} />{a.name}</span></td>
                <td className="num">{u?.requests ?? 0}</td>
                <td>{u?.tokens == null ? <span className="unknown" title="Not reported">n/a</span> : u.tokens.toLocaleString()}</td>
                <td>{a.quota.kind === 'unknown' ? <span className="unknown" title="The provider does not report this quota">UNKNOWN</span> : `${a.quota.value} ${a.quota.unit}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="fineprint">Paid spending is blocked at $0 until you approve a budget. Unknown quotas mean no unattended work is allowed.</p>
    </section>
  );
}
