// The virtual office: a top-down 2D scene where each agent is a small pixel bot.
// Truthfulness rule: a bot's location comes only from officePlacements(state), a pure
// function of journal events; speech bubbles come only from message.sent events.
// While Pause All is on, every bot freezes where it is (mid-walk included).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { agentFullName, describeEvent, effectiveActor, healthOf, HEALTH_HELP, officePlacements, STATUS_LABEL, ZONE_LABEL } from '@acc/shared';
import type { JournalEvent, OfficePlacement, OfficeZone, State } from '@acc/shared';
import { Sprite, EYE_COLOR } from './Sprite.tsx';
import { ACTIVITY_LABEL, AgentName, SourceTag, timeAgo } from './ui.tsx';
import { IconPause, IconPlay } from './icons.tsx';
import { serverInfo, type Command, type CommandResult } from './api.ts';
import type { View } from './App.tsx';
import type { NewTaskPreset } from './NewTask.tsx';

// ------------------------------------------------------------------ layout

const W = 1200, H = 700;
const HALL_TOP = 336, HALL_BOTTOM = 404, HALL_Y = 372;
const DESKS = { x0: 40, x1: 760, y0: 64, y1: 318 };
const FOUNDER = { x0: 784, x1: 1176, y0: 24, y1: HALL_TOP, doorX: 892 };
const BOTTOM: Record<'meeting' | 'review' | 'blocked' | 'lounge', { x0: number; x1: number; door: number }> = {
  meeting: { x0: 24, x1: 330, door: 236 },
  review: { x0: 354, x1: 704, door: 529 },
  blocked: { x0: 728, x1: 900, door: 814 },
  lounge: { x0: 924, x1: 1176, door: 990 },
};
type Pt = { x: number; y: number };
type Room = 'desks' | 'founder' | 'hall' | keyof typeof BOTTOM;

function deskGrid(n: number) {
  const cols = Math.max(1, Math.min(4, n));
  const rows = Math.max(1, Math.ceil(n / cols));
  const cellW = (DESKS.x1 - DESKS.x0) / cols;
  const cellH = Math.min(124, (DESKS.y1 - DESKS.y0) / rows);
  const desk = (i: number) => {
    const col = i % cols, row = Math.floor(i / cols);
    const cx = DESKS.x0 + cellW * (col + 0.5);
    const top = DESKS.y0 + cellH * row + 8;
    return { cx, top, w: Math.min(150, cellW * 0.62), seat: { x: cx, y: top + 104 } as Pt, aisleX: cx + cellW / 2 - 4 };
  };
  return { cols, rows, cellW, cellH, desk };
}

const REVIEW_SEATS: Pt[] = [{ x: 430, y: 540 }, { x: 628, y: 540 }, { x: 470, y: 628 }, { x: 588, y: 628 }, { x: 529, y: 650 }, { x: 529, y: 486 }];
const LOUNGE_SPOTS: Pt[] = [{ x: 1010, y: 664 }, { x: 1110, y: 664 }, { x: 1060, y: 560 }, { x: 1140, y: 500 }, { x: 990, y: 490 }, { x: 1080, y: 470 }];

function spotFor(p: OfficePlacement, n: number): Pt {
  const s = p.slot;
  const extra = (base: Pt[], i: number): Pt => base[i] ?? { x: base[i % base.length].x + 18 * Math.floor(i / base.length), y: base[i % base.length].y - 14 * Math.floor(i / base.length) };
  switch (p.zone) {
    case 'desk': case 'offline': return deskGrid(n).desk(s).seat;
    case 'meeting': return { x: 92 + (s % 4) * 60, y: 560 + Math.floor(s / 4) * 64 };
    case 'review': return extra(REVIEW_SEATS, s);
    case 'door': return { x: FOUNDER.doorX - 4 - s * 46, y: HALL_Y + 14 };
    case 'blocked': return { x: 784 + (s % 2) * 60, y: 560 + Math.floor(s / 2) * 56 };
    case 'lounge': return extra(LOUNGE_SPOTS, s);
  }
}

function roomOf(p: Pt): Room {
  if (p.y < HALL_TOP) return p.x < FOUNDER.x0 ? 'desks' : 'founder';
  if (p.y <= HALL_BOTTOM + 8) return 'hall';
  for (const [k, r] of Object.entries(BOTTOM)) if (p.x <= r.x1 + 12) return k as Room;
  return 'lounge';
}

/** Walk out through the room's doorway, along the hallway, and in through the other doorway. */
function route(a: Pt, b: Pt, n: number): Pt[] {
  const ra = roomOf(a), rb = roomOf(b);
  if (ra === rb && ra !== 'hall') return [a, b];
  const grid = deskGrid(n);
  const aisle = (p: Pt) => { const col = Math.min(grid.cols - 1, Math.max(0, Math.floor((p.x - DESKS.x0) / grid.cellW))); return grid.desk(col).aisleX; };
  const legs = (r: Room, p: Pt): Pt[] => {
    if (r === 'desks') { const x = aisle(p); return [{ x, y: p.y }, { x, y: HALL_Y }]; }
    if (r === 'hall' || r === 'founder') return [];
    const d = BOTTOM[r].door;
    return [{ x: d, y: HALL_BOTTOM + 24 }, { x: d, y: HALL_Y }];
  };
  const pts = [a, ...legs(ra, a), ...legs(rb, b).reverse(), b];
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
}

// ------------------------------------------------------------------ component

interface Props {
  state: State;
  recent: JournalEvent[];
  go: (v: View) => void;
  command: (c: Command) => Promise<CommandResult>;
  toast: (msg: string, tone?: 'error' | 'ok') => void;
  openTask: (id: string) => void;
  newTask: (p: NewTaskPreset) => void;
}

type Selection = { kind: 'agent'; id: string } | { kind: 'room'; id: OfficeZone } | null;

export function Office({ state, recent, go, command, toast, openTask, newTask }: Props) {
  const live = useMemo(() => officePlacements(state, { approvalCap: serverInfo.approvalCap }), [state]);
  // Pause All freezes the scene exactly as it was when the pause landed.
  const frozen = useRef<Record<string, OfficePlacement> | null>(null);
  if (state.paused && !frozen.current) frozen.current = live;
  if (!state.paused) frozen.current = null;
  const placements = frozen.current ?? live;

  const [sel, setSel] = useState<Selection>(null);
  const n = state.agentOrder.length;
  const grid = deskGrid(n);
  const tasks = state.taskOrder.map((id) => state.tasks[id]);
  const pending = state.approvalOrder.map((id) => state.approvals[id]).filter((a) => a.status === 'pending');
  const inReview = tasks.filter((t) => t.status === 'in_review');
  const blocked = tasks.filter((t) => t.status === 'blocked');
  const planned = tasks.filter((t) => t.status === 'planned' || t.status === 'backlog');
  const active = tasks.filter((t) => t.status === 'in_progress' || t.status === 'in_review');
  const done = tasks.filter((t) => t.status === 'completed');

  // Speech bubbles: each agent's latest message from the last few seconds of journal time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.paused) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.paused]);
  const bubbles = useMemo(() => {
    const out: Record<string, string> = {};
    for (const m of state.messages.slice(-12)) {
      if (!m.from.startsWith('agent:')) continue;
      if (now - Date.parse(m.ts) < 6000) out[m.from.slice(6)] = m.text;
    }
    return out;
  }, [state.messages, now]);

  // Scale the fixed-size scene to the available width; on a phone it stays legible and pans.
  const wrap = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setK(Math.max(0.56, Math.min(1.25, el.clientWidth / W))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const togglePause = async () => {
    const r = await command(state.paused ? { type: 'resume_all' } : { type: 'pause_all' });
    toast(r.ok ? (state.paused ? 'Agents resumed' : 'All agents paused') : r.error, r.ok ? 'ok' : 'error');
  };

  const occupants = (z: OfficeZone) => state.agentOrder.filter((id) => placements[id]?.zone === z);
  const roomBtn = (z: OfficeZone, label: string, detail: string, style: React.CSSProperties) => (
    <button className={`room-sign ${sel?.kind === 'room' && sel.id === z ? 'selected' : ''}`} style={style}
      aria-label={`${label}: ${detail}. Show details`} aria-pressed={sel?.kind === 'room' && sel.id === z}
      onClick={() => setSel(sel?.kind === 'room' && sel.id === z ? null : { kind: 'room', id: z })}>
      {label}
    </button>
  );

  return (
    <section className="panel office-panel" aria-label="Virtual office">
      <header className="hud" aria-label="Office status">
        <h2 className="hud-title"><span className="hud-dot" />Virtual office<span className="muted small hide-sm">every move comes from the journal</span></h2>
        <div className="hud-chips">
          <button className="hud-chip" onClick={() => go('board')}><span className="hud-k">Active</span><span className="hud-v">{active.length}</span></button>
          <button className="hud-chip t-danger-chip" onClick={() => go('board')}><span className="hud-k">Blocked</span><span className="hud-v">{blocked.length}</span></button>
          <button className={`hud-chip t-warn-chip ${pending.length ? 'attn' : ''}`} onClick={() => go('inbox')}><span className="hud-k">Needs you</span><span className="hud-v">{pending.length}</span></button>
          <button className="hud-chip t-ok-chip" onClick={() => go('board')}><span className="hud-k">Done</span><span className="hud-v">{done.length}</span></button>
          <button className="hud-new" onClick={() => newTask({})}>+ New task</button>
          <button className={`hud-pause ${state.paused ? 'resume' : ''}`} onClick={togglePause} aria-pressed={state.paused} aria-label={state.paused ? 'Resume all agents' : 'Pause all agents'}>
            {state.paused ? <><IconPlay width={14} />Resume</> : <><IconPause width={14} />Pause All</>}
          </button>
        </div>
      </header>
      {!state.paused && pending.length >= serverInfo.approvalCap && serverInfo.approvalCap > 0 && (
        <p className="founder-wait-banner" role="status">
          <span aria-hidden>⌛</span> The team is waiting for you: {pending.length} approval requests are open (the limit is {serverInfo.approvalCap}). No new work starts until you decide some.
          <button className="link" onClick={() => go('inbox')}>Open the Inbox</button>
        </p>
      )}

      <div className="office-body">
        <div className="office-wrap" ref={wrap}>
          <div className="office-scale" style={{ width: W * k, height: H * k }}>
            <div className={`office ${state.paused ? 'is-paused' : ''}`} style={{ transform: `scale(${k})` }}>
              <Scene state={state} grid={grid} placements={placements} pending={pending.length} inReview={inReview.length} blocked={blocked.length} planned={planned.length} />

              {roomBtn('meeting', 'Planning room', `${occupants('meeting').length} agents, ${planned.length} tasks waiting to start`, { left: BOTTOM.meeting.x0 + 18, top: HALL_BOTTOM + 16 })}
              {roomBtn('review', 'Review table', `${inReview.length} tasks in review`, { left: BOTTOM.review.x0 + 18, top: HALL_BOTTOM + 16 })}
              {roomBtn('blocked', 'Help desk', `${blocked.length} blocked tasks`, { left: BOTTOM.blocked.x0 + 14, top: HALL_BOTTOM + 16 })}
              {roomBtn('lounge', 'Lounge', `${occupants('lounge').length} idle agents`, { left: BOTTOM.lounge.x0 + 80, top: HALL_BOTTOM + 16 })}
              {roomBtn('desk', 'Desks', `${occupants('desk').length} agents working`, { left: DESKS.x0 - 16, top: 32 })}
              <button className={`founder-door ${pending.length ? 'has-mail' : ''}`} style={{ left: FOUNDER.doorX - 40, top: HALL_TOP - 58 }}
                aria-label={pending.length ? `Founder ${pending.length}: approval request${pending.length === 1 ? '' : 's'} waiting. Open Inbox` : 'Founder: no approval requests waiting. Open Inbox'} onClick={() => go('inbox')}>
                <span className="door-sign">Founder</span>
              </button>
              {pending.length > 0 && <span className="door-count" aria-hidden style={{ left: FOUNDER.doorX + 30, top: HALL_TOP - 68 }}>{pending.length}</span>}

              {state.agentOrder.map((id, i) => (
                <OfficeBot key={id} state={state} id={id} index={i} n={n} placement={placements[id]} bubble={bubbles[id]}
                  selected={sel?.kind === 'agent' && sel.id === id} onSelect={() => setSel(sel?.kind === 'agent' && sel.id === id ? null : { kind: 'agent', id })} />
              ))}
            </div>
          </div>
        </div>
        <p className="pan-hint">Swipe the office to look around. Tap a bot or a room sign for details.</p>

        <aside className="office-side" aria-live="polite">
          {sel?.kind === 'agent' && state.agents[sel.id]
            ? <AgentCard state={state} recent={recent} id={sel.id} placement={placements[sel.id]} openTask={openTask} onClose={() => setSel(null)} giveJob={() => newTask({ assignee: sel.id })} />
            : sel?.kind === 'room'
              ? <RoomCard state={state} zone={sel.id} placements={placements} openTask={openTask} go={go} onClose={() => setSel(null)} select={(id) => setSel({ kind: 'agent', id })} />
              : <Roster state={state} placements={placements} select={(id) => setSel({ kind: 'agent', id })} />}
        </aside>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ bot

const SPEED = 190; // scene px per second

function OfficeBot({ state, id, index, n, placement, bubble, selected, onSelect }: {
  state: State; id: string; index: number; n: number; placement: OfficePlacement; bubble?: string; selected: boolean; onSelect: () => void;
}) {
  const a = state.agents[id];
  const p = state.presence[id];
  const task = placement.taskId ? state.tasks[placement.taskId] : undefined;
  const project = task ? state.projects[task.projectId] : undefined;
  const target = spotFor(placement, n);
  const el = useRef<HTMLDivElement>(null);
  const cur = useRef<Pt | null>(null);
  const anim = useRef<Animation | null>(null);
  const activity = !a.enabled ? 'offline' : state.paused ? 'paused' : state.stalled?.[id] ? 'stalled' : p?.activity ?? 'idle';

  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return;
    const place = (q: Pt) => { node.style.transform = `translate(${q.x}px, ${q.y}px)`; cur.current = q; };
    if (!cur.current || matchMedia('(prefers-reduced-motion: reduce)').matches) { anim.current?.cancel(); anim.current = null; place(target); return; }
    let from = cur.current;
    if (anim.current) {
      // Interrupted mid-walk: continue from wherever the bot is right now.
      const m = new DOMMatrixReadOnly(getComputedStyle(node).transform);
      from = { x: m.e, y: m.f };
      anim.current.cancel();
      anim.current = null;
    }
    if (Math.hypot(target.x - from.x, target.y - from.y) < 1) { place(target); return; }
    const pts = route(from, target, n);
    const lens = pts.slice(1).map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y));
    const total = lens.reduce((s, l) => s + l, 0);
    let acc = 0;
    const frames = pts.map((q, i) => { if (i) acc += lens[i - 1]; return { transform: `translate(${q.x}px, ${q.y}px)`, offset: total ? acc / total : 1 }; });
    node.style.transform = frames[0].transform;
    node.dataset.facing = target.x < from.x ? 'left' : 'right';
    node.classList.add('walking');
    const run = node.animate(frames, { duration: Math.min(5000, (total / SPEED) * 1000), easing: 'linear', fill: 'forwards' });
    if (state.paused) run.pause();
    anim.current = run;
    run.onfinish = () => { place(target); run.cancel(); node.classList.remove('walking'); if (anim.current === run) anim.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.x, target.y, n]);

  useEffect(() => {
    if (!anim.current) return;
    if (state.paused) anim.current.pause(); else anim.current.play();
  }, [state.paused]);

  const label = `${agentFullName(a)}, ${placement.waitingForFounder ? 'Waiting for the Founder' : ACTIVITY_LABEL[activity] ?? 'Offline'}, ${ZONE_LABEL[placement.zone]}${task ? `: ${task.title}` : ''}. Show details`;
  return (
    <div ref={el} className={`office-bot ${selected ? 'selected' : ''} ${bubble && !state.paused ? 'has-bubble' : ''}`} data-zone={placement.zone} data-activity={activity} data-bot={id}
      style={{ ['--c' as string]: a.color }}>
      <span className="bot-shadow" />
      {bubble && !state.paused && <span className="bubble" key={bubble} aria-hidden>{bubble.length > 70 ? bubble.slice(0, 68) + '…' : bubble}</span>}
      {state.paused && a.enabled && <span className="bot-status paused" aria-hidden>❚❚</span>}
      {!state.paused && activity === 'blocked' && <span className="bot-status blocked" aria-hidden>!</span>}
      {!state.paused && activity === 'stalled' && <span className="bot-status stalled" aria-hidden>z z</span>}
      {!state.paused && placement.waitingForFounder && <span className="bot-status founder-wait" aria-hidden>⌛</span>}
      <button className="bot-hit" aria-label={label} aria-pressed={selected} onClick={onSelect}>
        <span className="sprite-wrap"><Sprite color={a.color} variant={index} eyes={EYE_COLOR[activity] ?? EYE_COLOR.idle} size={64} /></span>
        <span className="nametag"><span className="nametag-dot" />{a.realName ?? a.name}{a.realName && <> <span className="nick">({a.name})</span></>}</span>
      </button>
      {placement.carrying && <span className="carry" style={{ ['--pc' as string]: project?.color ?? '#fff' }} aria-hidden />}
    </div>
  );
}

// ------------------------------------------------------------------ side panel

function AgentCard({ state, recent, id, placement, openTask, onClose, giveJob }: {
  state: State; recent: JournalEvent[]; id: string; placement: OfficePlacement; openTask: (id: string) => void; onClose: () => void; giveJob: () => void;
}) {
  const a = state.agents[id];
  const p = state.presence[id];
  const task = placement.taskId ? state.tasks[placement.taskId] : undefined;
  const activity = !a.enabled ? 'offline' : state.paused ? 'paused' : state.stalled?.[id] ? 'stalled' : p?.activity ?? 'idle';
  const mine = recent.filter((e) => effectiveActor(state, e) === `agent:${id}` && e.type !== 'usage.recorded' && e.type !== 'agent.activity').slice(-5).reverse();
  return (
    <div className="side-card">
      <div className="side-head">
        <span className="side-sprite"><Sprite color={a.color} variant={state.agentOrder.indexOf(id)} eyes={EYE_COLOR[activity] ?? EYE_COLOR.idle} size={56} /></span>
        <div className="grow">
          <h3 data-agent={agentFullName(a)}><AgentName agent={a} /></h3>
          <div className="muted small">{a.roleLabel} · {a.realName ? `simulated stand-in for ${a.realName}, nicknamed ${a.name}` : 'extra simulated agent, no real AI behind it'}</div>
          <div className="row-inline"><SourceTag source={a.source} /><span className="tag tag-kind">{ACTIVITY_LABEL[activity] ?? 'Offline'}</span></div>
        </div>
        <button className="link small" onClick={onClose}>Close</button>
      </div>
      <dl className="side-facts">
        <dt>Where</dt><dd>{ZONE_LABEL[placement.zone]}</dd>
        <dt>Why</dt><dd>{placement.reason}{state.paused ? ' (frozen: Pause All is on)' : ''}</dd>
        <dt>Assignment</dt>
        <dd>{task ? <button className="link" onClick={() => openTask(task.id)}>{task.title}</button> : <span className="muted">None</span>}{task && <span className="muted small"> · {STATUS_LABEL[task.status]}</span>}</dd>
        <dt>Health</dt><dd><span className={`health h-${healthOf(state, id).toLowerCase()}`}>{healthOf(state, id)}</span> <span className="muted small">{HEALTH_HELP[healthOf(state, id)]}</span></dd>
        <dt>Quota</dt><dd>{a.quota.kind === 'unknown' ? <span className="unknown">UNKNOWN</span> : `${a.quota.value} ${a.quota.unit}`}</dd>
      </dl>
      {a.enabled && <button className="btn btn-primary give-job" onClick={giveJob}>Give {a.realName ?? a.name} a job</button>}
      <h4 className="side-sub">Last actions (journal)</h4>
      {mine.length ? (
        <ol className="side-events">
          {mine.map((e) => <li key={e.seq}><span className="muted small">{timeAgo(e.ts)}</span> {e.type === 'message.sent' ? `“${e.payload.message.text}”` : describeEvent(state, e)}</li>)}
        </ol>
      ) : <p className="muted small">No recent actions in this session.</p>}
    </div>
  );
}

function RoomCard({ state, zone, placements, openTask, go, onClose, select }: {
  state: State; zone: OfficeZone; placements: Record<string, OfficePlacement>; openTask: (id: string) => void; go: (v: View) => void; onClose: () => void; select: (id: string) => void;
}) {
  const here = state.agentOrder.filter((id) => placements[id]?.zone === zone);
  const statusFor: Partial<Record<OfficeZone, string[]>> = { review: ['in_review'], blocked: ['blocked'], meeting: ['planned', 'backlog'], desk: ['in_progress'] };
  const list = (statusFor[zone] ?? []).flatMap((s) => state.taskOrder.map((id) => state.tasks[id]).filter((t) => t.status === s));
  const blurb: Partial<Record<OfficeZone, string>> = {
    meeting: 'Where work is planned and handed out.', review: 'Finished work is brought here and checked by a reviewer.',
    blocked: 'Agents come here when a task is blocked, or when the watchdog finds them stalled (work in progress but no sign of life).', lounge: 'Agents with no assigned work wait here.', desk: 'Each agent works at its own desk. New agents get a new desk.',
  };
  return (
    <div className="side-card">
      <div className="side-head"><div className="grow"><h3>{ZONE_LABEL[zone]}</h3><div className="muted small">{blurb[zone]}</div></div><button className="link small" onClick={onClose}>Close</button></div>
      <h4 className="side-sub">Here now</h4>
      {here.length ? <ul className="side-list">{here.map((id) => <li key={id}><button className="link" onClick={() => select(id)}>{agentFullName(state.agents[id])}</button></li>)}</ul> : <p className="muted small">Nobody.</p>}
      {list.length > 0 && <>
        <h4 className="side-sub">Tasks</h4>
        <ul className="side-list">{list.slice(0, 8).map((t) => <li key={t.id}><button className="link clamp-1" onClick={() => openTask(t.id)}>{t.title}</button></li>)}</ul>
      </>}
      {zone === 'review' && <button className="btn" onClick={() => go('board')}>Open the Board</button>}
    </div>
  );
}

function Roster({ state, placements, select }: { state: State; placements: Record<string, OfficePlacement>; select: (id: string) => void }) {
  return (
    <div className="side-card">
      <div className="side-head"><div className="grow"><h3>Who’s where</h3><div className="muted small">Select a bot or a room for details.</div></div></div>
      <ul className="roster">
        {state.agentOrder.map((id) => {
          const a = state.agents[id];
          const pl = placements[id];
          const act = !a.enabled ? 'offline' : state.paused ? 'paused' : state.stalled?.[id] ? 'stalled' : state.presence[id]?.activity ?? 'idle';
          return (
            <li key={id}><button className="roster-row" onClick={() => select(id)} style={{ ['--c' as string]: a.color }}>
              <span className="nametag-dot" /><AgentName agent={a} />
              <span className="muted small grow">{ZONE_LABEL[pl.zone]}</span>
              <span className={`health h-${healthOf(state, id).toLowerCase()}`} title={HEALTH_HELP[healthOf(state, id)]}>{healthOf(state, id)}</span>
            </button></li>
          );
        })}
      </ul>
      <p className="fineprint">SIMULATION: these bots are stand-ins. No AI provider is connected, so nothing they show was really done.</p>
    </div>
  );
}

// ------------------------------------------------------------------ static scene (SVG)

function Scene({ state, grid, placements, pending, inReview, blocked, planned }: {
  state: State; grid: ReturnType<typeof deskGrid>; placements: Record<string, OfficePlacement>; pending: number; inReview: number; blocked: number; planned: number;
}) {
  const n = state.agentOrder.length;
  const wall = 'of-wall';
  return (
    <svg className="scene" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden focusable="false">
      <defs>
        <pattern id="tile" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" className="of-floor" /><rect width="16" height="16" className="of-floor-2" /><rect x="16" y="16" width="16" height="16" className="of-floor-2" /></pattern>
        <pattern id="wood" width="64" height="16" patternUnits="userSpaceOnUse"><rect width="64" height="16" className="of-wood" /><path d="M0 15.5H64M40 0V16" className="of-wood-line" /></pattern>
        <pattern id="carpet" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" className="of-carpet" /><rect x="0" y="0" width="2" height="2" className="of-carpet-dot" /></pattern>
        <radialGradient id="lamp"><stop offset="0" stopColor="#fff6dc" stopOpacity=".16" /><stop offset="1" stopColor="#fff6dc" stopOpacity="0" /></radialGradient>
        <pattern id="hall" width="48" height="68" patternUnits="userSpaceOnUse"><rect width="48" height="68" className="of-hall" /><rect x="20" y="33" width="10" height="3" className="of-hall-mark" /></pattern>
      </defs>
      <rect width={W} height={H} className="of-void" />
      {/* floors */}
      <rect x={24} y={24} width={FOUNDER.x0 - 24 - 24} height={HALL_TOP - 24} fill="url(#tile)" />
      <rect x={FOUNDER.x0} y={FOUNDER.y0} width={FOUNDER.x1 - FOUNDER.x0} height={HALL_TOP - FOUNDER.y0} fill="url(#wood)" />
      <rect x={24} y={HALL_TOP} width={W - 48} height={HALL_BOTTOM - HALL_TOP} fill="url(#hall)" />
      <rect x={BOTTOM.meeting.x0} y={HALL_BOTTOM} width={BOTTOM.meeting.x1 - BOTTOM.meeting.x0} height={H - 24 - HALL_BOTTOM} fill="url(#carpet)" />
      <rect x={BOTTOM.review.x0} y={HALL_BOTTOM} width={BOTTOM.review.x1 - BOTTOM.review.x0} height={H - 24 - HALL_BOTTOM} fill="url(#tile)" />
      <rect x={BOTTOM.blocked.x0} y={HALL_BOTTOM} width={BOTTOM.blocked.x1 - BOTTOM.blocked.x0} height={H - 24 - HALL_BOTTOM} className={`of-help ${blocked ? 'on' : ''}`} />
      <rect x={BOTTOM.lounge.x0} y={HALL_BOTTOM} width={BOTTOM.lounge.x1 - BOTTOM.lounge.x0} height={H - 24 - HALL_BOTTOM} fill="url(#wood)" />

      {/* ceiling lights */}
      {[[200, 150], [560, 150], [980, 170], [177, 560], [529, 560], [814, 560], [1050, 560]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={170} className="of-lamp" />)}

      {/* walls (gaps are doorways) */}
      <g className={wall}>
        <rect x={16} y={16} width={W - 32} height={10} rx={3} />
        <rect x={16} y={16} width={10} height={H - 32} rx={3} />
        <rect x={W - 26} y={16} width={10} height={H - 32} rx={3} />
        <rect x={16} y={H - 26} width={W - 32} height={10} rx={3} />
        <rect x={FOUNDER.x0 - 14} y={16} width={10} height={HALL_TOP - 10} rx={3} />
        <rect x={FOUNDER.x0 - 14} y={HALL_TOP - 6} width={FOUNDER.doorX - 46 - FOUNDER.x0 + 14} height={10} rx={3} />
        <rect x={FOUNDER.doorX + 46} y={HALL_TOP - 6} width={FOUNDER.x1 - FOUNDER.doorX - 46 + 8} height={10} rx={3} />
        {Object.values(BOTTOM).map((r, i) => (
          <g key={i}>
            <rect x={r.x0 - (i ? 14 : 8)} y={HALL_BOTTOM - 2} width={r.door - 32 - r.x0 + (i ? 14 : 8)} height={10} rx={3} />
            <rect x={r.door + 32} y={HALL_BOTTOM - 2} width={r.x1 - r.door - 32 + 14} height={10} rx={3} />
            {i > 0 && <rect x={r.x0 - 14} y={HALL_BOTTOM - 2} width={10} height={H - HALL_BOTTOM - 16} rx={3} />}
          </g>
        ))}
      </g>

      {/* desks: one per registered agent */}
      {state.agentOrder.map((id, i) => {
        const d = grid.desk(i);
        const a = state.agents[id];
        const working = placements[id]?.zone === 'desk' && !state.paused;
        return (
          <g key={id} className={`desk ${a.enabled ? '' : 'off'}`} style={{ ['--c' as string]: a.color }}>
            <rect x={d.cx - d.w / 2} y={d.top + 18} width={d.w} height={36} rx={5} className="of-desk" />
            <rect x={d.cx - d.w / 2} y={d.top + 50} width={d.w} height={6} rx={2} className="of-desk-edge" />
            <rect x={d.cx - 26} y={d.top} width={52} height={32} rx={4} className="of-monitor" />
            <rect x={d.cx - 22} y={d.top + 4} width={44} height={22} rx={2} className={`of-screen ${working ? 'on' : ''}`} />
            {working && <g className="code-lines"><rect x={d.cx - 18} y={d.top + 8} width={22} height={2} /><rect x={d.cx - 18} y={d.top + 13} width={30} height={2} /><rect x={d.cx - 18} y={d.top + 18} width={16} height={2} /></g>}
            <rect x={d.cx - 6} y={d.top + 32} width={12} height={4} className="of-monitor" />
            <rect x={d.cx + d.w / 2 - 30} y={d.top + 34} width={22} height={10} rx={2} className="of-nameplate" />
            <rect x={d.cx - d.w / 2 + 10} y={d.top + 36} width={14} height={10} rx={2} className="of-mug" />
            <rect x={d.cx - 18} y={d.top + 92} width={36} height={16} rx={6} className="of-chair" />
          </g>
        );
      })}
      {/* plants in the desk area */}
      <Plant x={60} y={300} /><Plant x={720} y={300} />

      {/* Founder's office */}
      <rect x={FOUNDER.x0 + 30} y={44} width={FOUNDER.x1 - FOUNDER.x0 - 60} height={14} rx={3} className="of-window" />
      <rect x={FOUNDER.x0 + 60} y={120} width={250} height={150} rx={10} className="of-rug" />
      <rect x={FOUNDER.x0 + 110} y={150} width={170} height={52} rx={6} className="of-desk big" />
      <rect x={FOUNDER.x0 + 175} y={156} width={40} height={26} rx={3} className="of-monitor" />
      <rect x={FOUNDER.x0 + 179} y={160} width={32} height={18} rx={2} className="of-screen" />
      <rect x={FOUNDER.x0 + 178} y={210} width={34} height={20} rx={8} className="of-chair founder" />
      <Plant x={FOUNDER.x1 - 34} y={290} /><Plant x={FOUNDER.x0 + 26} y={86} />
      {/* approval tray by the door: one envelope per pending request (max 6 drawn) */}
      <g className="tray">
        <rect x={FOUNDER.doorX + 54} y={HALL_TOP - 40} width={52} height={30} rx={4} className="of-tray" />
        {Array.from({ length: Math.min(6, pending) }, (_, i) => (
          <rect key={i} x={FOUNDER.doorX + 59 + (i % 3) * 14} y={HALL_TOP - 34 + Math.floor(i / 3) * 10} width={12} height={8} rx={1} className="of-envelope" />
        ))}
      </g>

      {/* Planning room: whiteboard with one sticky note per task waiting to start */}
      <rect x={52} y={HALL_BOTTOM + 56} width={250} height={70} rx={6} className="of-board" />
      {Array.from({ length: Math.min(12, planned) }, (_, i) => (
        <rect key={i} x={64 + (i % 6) * 38} y={HALL_BOTTOM + 64 + Math.floor(i / 6) * 28} width={26} height={22} rx={2} className={`of-sticky s${i % 3}`} />
      ))}
      <rect x={70} y={600} width={210} height={44} rx={10} className="of-desk" />

      {/* Review table: one card per task in review */}
      <ellipse cx={529} cy={575} rx={96} ry={46} className="of-table" />
      {Array.from({ length: Math.min(6, inReview) }, (_, i) => (
        <rect key={i} x={480 + (i % 3) * 34} y={556 + Math.floor(i / 3) * 22} width={24} height={16} rx={2} className="of-card" transform={`rotate(${(i % 2 ? 6 : -5)} ${492 + (i % 3) * 34} ${564})`} />
      ))}

      {/* Help desk: the beacon lights only when a task is really blocked */}
      <rect x={756} y={HALL_BOTTOM + 52} width={118} height={34} rx={6} className="of-desk" />
      <circle cx={815} cy={HALL_BOTTOM + 40} r={10} className={`of-beacon ${blocked ? 'on' : ''}`} />

      {/* Lounge */}
      <rect x={970} y={650} width={190} height={24} rx={10} className="of-couch" />
      <rect x={970} y={612} width={20} height={56} rx={8} className="of-couch" />
      <rect x={1140} y={612} width={20} height={56} rx={8} className="of-couch" />
      <rect x={1100} y={HALL_BOTTOM + 30} width={44} height={34} rx={5} className="of-machine" />
      <rect x={1110} y={HALL_BOTTOM + 38} width={10} height={8} rx={1} className="of-screen" />
      <rect x={1010} y={555} width={100} height={38} rx={12} className="of-rug" />
      <Plant x={950} y={HALL_BOTTOM + 40} />
      {n === 0 && <text x={W / 2} y={200} textAnchor="middle" className="of-empty">No agents registered</text>}
    </svg>
  );
}

function Plant({ x, y }: { x: number; y: number }) {
  return (
    <g className="plant">
      <rect x={x - 9} y={y} width={18} height={14} rx={3} className="of-pot" />
      <circle cx={x} cy={y - 6} r={11} className="of-leaf" />
      <circle cx={x - 8} cy={y - 1} r={7} className="of-leaf-2" />
      <circle cx={x + 8} cy={y - 2} r={7} className="of-leaf-2" />
    </g>
  );
}
