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
  meeting: { x0: 24, x1: 300, door: 206 },
  review: { x0: 324, x1: 640, door: 482 },
  blocked: { x0: 664, x1: 850, door: 802 },
  lounge: { x0: 874, x1: 1176, door: 940 },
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
    // With a single row there is room to sit a little back, so the lit screen stays visible over the bot's head.
    const chair = rows === 1 ? 106 : 92;
    return { cx, top, w: Math.min(150, cellW * 0.62), chair, seat: { x: cx, y: top + chair + 12 } as Pt, aisleX: cx + cellW / 2 - 4 };
  };
  return { cols, rows, cellW, cellH, desk };
}

// Spots are spaced so two-line name tags (name, then role) never overlap.
const MEETING_SEATS: Pt[] = [{ x: 100, y: 640 }, { x: 224, y: 640 }, { x: 100, y: 548 }, { x: 224, y: 548 }];
const REVIEW_SEATS: Pt[] = [{ x: 392, y: 600 }, { x: 572, y: 600 }, { x: 482, y: 508 }, { x: 482, y: 648 }, { x: 384, y: 508 }, { x: 580, y: 508 }];
const HELP_SPOTS: Pt[] = [{ x: 712, y: 566 }, { x: 804, y: 566 }, { x: 712, y: 646 }, { x: 804, y: 646 }];
const LOUNGE_SPOTS: Pt[] = [{ x: 964, y: 642 }, { x: 1108, y: 642 }, { x: 940, y: 540 }, { x: 1084, y: 540 }];

function spotFor(p: OfficePlacement, n: number): Pt {
  const s = p.slot;
  const extra = (base: Pt[], i: number): Pt => base[i] ?? { x: base[i % base.length].x + 18 * Math.floor(i / base.length), y: base[i % base.length].y - 14 * Math.floor(i / base.length) };
  switch (p.zone) {
    case 'desk': case 'offline': return deskGrid(n).desk(s).seat;
    case 'meeting': return extra(MEETING_SEATS, s);
    case 'review': return extra(REVIEW_SEATS, s);
    case 'door': return { x: FOUNDER.doorX - 4 - s * 100, y: HALL_Y + 14 };
    case 'blocked': return extra(HELP_SPOTS, s);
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
              {roomBtn('blocked', 'Help desk', `${blocked.length} blocked tasks`, { left: BOTTOM.blocked.x0 + 12, top: HALL_BOTTOM + 16 })}
              {roomBtn('lounge', 'Lounge', `${occupants('lounge').length} idle agents`, { left: BOTTOM.lounge.x0 + 112, top: HALL_BOTTOM + 16 })}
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

// Small pixel icons above a bot's head that show what it is doing (from its presence, so truthful).
const ic = (d: string) => <svg viewBox="0 0 12 12" width={12} height={12} shapeRendering="crispEdges"><path d={d} /></svg>;
const ACTIVITY_ICON: Record<string, React.ReactElement> = {
  coding: ic('M4 3h1v1H4zM3 4h1v1H3zM2 5h1v2H2zM3 7h1v1H3zM4 8h1v1H4zM7 3h1v1H7zM8 4h1v1H8zM9 5h1v2H9zM8 7h1v1H8zM7 8h1v1H7z'),
  researching: ic('M3 1h4v1H3zM2 2h1v1H2zM7 2h1v1H7zM1 3h1v4H1zM8 3h1v4H8zM2 7h1v1H2zM7 7h1v1H7zM3 8h4v1H3zM8 8h1v1H8zM9 9h1v1H9zM10 10h1v1h-1z'),
  designing: ic('M9 1h2v2H9zM8 3h2v1H8zM7 4h2v1H7zM6 5h2v1H6zM5 6h2v1H5zM4 7h2v1H4zM2 8h3v2H2zM1 10h2v1H1z'),
  planning: ic('M1 2h2v2H1zM5 2h6v2H5zM1 5h2v2H1zM5 5h6v2H5zM1 8h2v2H1zM5 8h4v2H5z'),
  reviewing: ic('M10 2h1v2h-1zM9 4h1v1H9zM8 5h1v1H8zM7 6h1v1H7zM6 7h1v1H6zM5 8h1v1H5zM4 7h1v1H4zM3 6h1v1H3zM2 5h1v1H2z'),
  waiting: ic('M2 5h2v2H2zM5 5h2v2H5zM8 5h2v2H8z'),
};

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
    run.onfinish = () => {
      place(target); run.cancel(); node.classList.remove('walking'); if (anim.current === run) anim.current = null;
      // A small landing squash when the bot arrives.
      node.classList.add('landed'); setTimeout(() => node.classList.remove('landed'), 420);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.x, target.y, n]);

  useEffect(() => {
    if (!anim.current) return;
    if (state.paused) anim.current.pause(); else anim.current.play();
  }, [state.paused]);

  const label = `${agentFullName(a)}, ${a.roleLabel}, ${placement.waitingForFounder ? 'Waiting for the Founder' : ACTIVITY_LABEL[activity] ?? 'Offline'}, ${ZONE_LABEL[placement.zone]}${task ? `: ${task.title}` : ''}. Show details`;
  return (
    <div ref={el} className={`office-bot ${selected ? 'selected' : ''} ${bubble && !state.paused ? 'has-bubble' : ''}`} data-zone={placement.zone} data-activity={activity} data-bot={id}
      style={{ ['--c' as string]: a.color }}>
      <span className="bot-shadow" />
      <span className="dust" aria-hidden><i /><i /><i /></span>
      {bubble && !state.paused && <span className="bubble" key={bubble} aria-hidden>{bubble.length > 70 ? bubble.slice(0, 68) + '…' : bubble}</span>}
      {state.paused && a.enabled && <span className="bot-status paused" aria-hidden>❚❚</span>}
      {!state.paused && activity === 'blocked' && <span className="bot-status blocked" aria-hidden>!</span>}
      {!state.paused && activity === 'stalled' && <span className="bot-status stalled" aria-hidden><i>z</i><i>z</i><i>z</i></span>}
      {!state.paused && placement.waitingForFounder && <span className="bot-status founder-wait" aria-hidden>⌛</span>}
      {!state.paused && !bubble && !placement.waitingForFounder && ACTIVITY_ICON[activity] && <span className="bot-act" aria-hidden>{ACTIVITY_ICON[activity]}</span>}
      {placement.zone === 'lounge' && activity === 'idle' && <span className="idle-mug" aria-hidden><i /></span>}
      <button className="bot-hit" aria-label={label} aria-pressed={selected} onClick={onSelect}>
        <span className="sprite-wrap" style={{ ['--i' as string]: index }}><Sprite color={a.color} variant={index} eyes={EYE_COLOR[activity] ?? EYE_COLOR.idle} size={64} /></span>
        <span className="nametag">
          <span className="nametag-name"><span className="nametag-dot" />{a.realName ?? a.name}{a.realName && <> <span className="nick">({a.name})</span></>}</span>{' '}
          <span className="nametag-role">{a.roleLabel}</span>
        </span>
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
// Furniture, light, windows and the wall clock are decoration and never stand for agent
// state. The things that do (desk screens, sticky notes, review cards, envelopes, the help
// beacon and its floor stripes) are drawn from journal-derived counts, as before.

type Sky = 'dawn' | 'day' | 'dusk' | 'night';
function skyNow(d: Date): Sky {
  const h = d.getHours();
  return h >= 6 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
}

const FACE = 34; // the back walls, seen in 3/4 view like a top-down game
const BF0 = HALL_BOTTOM + 8; // top of the bottom rooms' back wall
const BFACE = 30;

function Scene({ state, grid, placements, pending, inReview, blocked, planned }: {
  state: State; grid: ReturnType<typeof deskGrid>; placements: Record<string, OfficePlacement>; pending: number; inReview: number; blocked: number; planned: number;
}) {
  const n = state.agentOrder.length;
  const now = new Date();
  const sky = skyNow(now);
  const oneRow = grid.rows === 1;
  const rooms = Object.values(BOTTOM);
  const inner = (i: number) => ({ l: i ? rooms[i].x0 - 4 : 26, r: i < rooms.length - 1 ? rooms[i].x1 + 10 : W - 26 });
  return (
    <svg className={`scene sky-${sky}`} width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden focusable="false">
      <defs>
        <pattern id="tile" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" className="of-floor" /><rect width="16" height="16" className="of-floor-2" /><rect x="16" y="16" width="16" height="16" className="of-floor-2" /><path d="M0 .5H32M.5 0V32" className="of-grout" /></pattern>
        <pattern id="wood" width="64" height="16" patternUnits="userSpaceOnUse"><rect width="64" height="16" className="of-wood" /><path d="M0 15.5H64M40 0V16" className="of-wood-line" /><path d="M8 6h10M48 10h8" className="of-wood-grain" /></pattern>
        <pattern id="wood2" width="64" height="16" patternUnits="userSpaceOnUse" patternTransform="translate(24 8)"><rect width="64" height="16" className="of-wood" /><path d="M0 15.5H64M40 0V16" className="of-wood-line" /><path d="M8 6h10M48 10h8" className="of-wood-grain" /></pattern>
        <pattern id="carpet" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" className="of-carpet" /><rect x="0" y="0" width="2" height="2" className="of-carpet-dot" /></pattern>
        <pattern id="hall" width="48" height="68" patternUnits="userSpaceOnUse"><rect width="48" height="68" className="of-hall" /><rect x="20" y="33" width="10" height="3" className="of-hall-mark" /></pattern>
        <pattern id="runner" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="20" height="20" className="of-runner" /><rect x="8" y="8" width="4" height="4" className="of-runner-dot" /></pattern>
        <pattern id="stripes" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="14" className="of-stripe" /></pattern>
        <radialGradient id="lamp"><stop offset="0" stopColor="#fff6dc" stopOpacity=".16" /><stop offset="1" stopColor="#fff6dc" stopOpacity="0" /></radialGradient>
        <radialGradient id="warm"><stop offset="0" stopColor="#ffd58a" stopOpacity=".28" /><stop offset="1" stopColor="#ffd58a" stopOpacity="0" /></radialGradient>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="sky-a" /><stop offset="1" className="sky-b" /></linearGradient>
        <linearGradient id="face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="face-a" /><stop offset="1" className="face-b" /></linearGradient>
        <linearGradient id="ao" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#000" stopOpacity=".32" /><stop offset="1" stopColor="#000" stopOpacity="0" /></linearGradient>
        <radialGradient id="vignette" cx=".5" cy=".5" r=".78"><stop offset=".62" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".4" /></radialGradient>
      </defs>
      <rect width={W} height={H} className="of-void" />

      {/* floors */}
      <rect x={24} y={24} width={FOUNDER.x0 - 12 - 24} height={HALL_TOP - 24} fill="url(#tile)" />
      <rect x={FOUNDER.x0 - 4} y={FOUNDER.y0} width={FOUNDER.x1 - FOUNDER.x0 + 4} height={HALL_TOP - FOUNDER.y0} fill="url(#wood)" />
      <rect x={24} y={HALL_TOP} width={W - 48} height={HALL_BOTTOM - HALL_TOP} fill="url(#hall)" />
      <rect x={24} y={HALL_Y - 11} width={W - 48} height={22} fill="url(#runner)" className="of-runner-band" />
      <rect x={24} y={HALL_BOTTOM} width={inner(0).r - 24} height={H - 24 - HALL_BOTTOM} fill="url(#carpet)" />
      <rect x={inner(1).l} y={HALL_BOTTOM} width={inner(1).r - inner(1).l} height={H - 24 - HALL_BOTTOM} fill="url(#tile)" />
      <rect x={inner(2).l} y={HALL_BOTTOM} width={inner(2).r - inner(2).l} height={H - 24 - HALL_BOTTOM} fill="url(#tile)" />
      <rect x={inner(2).l} y={HALL_BOTTOM} width={inner(2).r - inner(2).l} height={H - 24 - HALL_BOTTOM} className={`of-help ${blocked ? 'on' : ''}`} />
      <rect x={inner(3).l} y={HALL_BOTTOM} width={inner(3).r - inner(3).l} height={H - 24 - HALL_BOTTOM} fill="url(#wood2)" />

      {/* back walls (3/4 view) with a soft shadow on the floor below them */}
      <g className="faces">
        <rect x={26} y={26} width={FOUNDER.x0 - 14 - 26} height={FACE} fill="url(#face)" />
        <rect x={FOUNDER.x0 - 4} y={26} width={FOUNDER.x1 - FOUNDER.x0 + 2} height={FACE} fill="url(#face)" />
        <rect x={26} y={26 + FACE} width={W - 52} height={14} fill="url(#ao)" />
        <rect x={26} y={26 + FACE - 3} width={W - 52} height={3} className="of-base" />
        {rooms.map((r, i) => {
          const { l, r: rr } = inner(i);
          return (
            <g key={i}>
              <rect x={l} y={BF0} width={r.door - 32 - l} height={BFACE} fill="url(#face)" />
              <rect x={r.door + 32} y={BF0} width={rr - r.door - 32} height={BFACE} fill="url(#face)" />
              <rect x={l} y={BF0 + BFACE} width={rr - l} height={12} fill="url(#ao)" />
              <rect x={l} y={BF0 + BFACE - 3} width={r.door - 32 - l} height={3} className="of-base" />
              <rect x={r.door + 32} y={BF0 + BFACE - 3} width={rr - r.door - 32} height={3} className="of-base" />
              <rect x={r.door - 30} y={HALL_BOTTOM + 2} width={60} height={8} rx={2} className="of-mat" />
            </g>
          );
        })}
      </g>

      {/* wall decor: windows show the sky at the Mac's local time; the clock shows the real time */}
      <Win x={110} y={31} w={92} h={24} /><Win x={290} y={31} w={92} h={24} /><Win x={470} y={31} w={92} h={24} />
      <Clock x={636} y={43} r={11} now={now} />
      <Poster x={676} y={31} kind={0} />
      <Win x={830} y={30} w={236} h={26} />
      <Frame x={1090} y={32} />
      <Poster x={250} y={BF0 + 3} kind={1} />
      <Poster x={1078} y={BF0 + 2} kind={2} />

      {/* ceiling lights */}
      {[[210, 170], [520, 170], [980, 180], [162, 580], [482, 570], [757, 570], [1030, 570]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={165} className="of-lamp" />)}

      {/* walls (gaps are doorways) */}
      <g className="of-wall">
        <rect x={16} y={16} width={W - 32} height={10} rx={3} />
        <rect x={16} y={16} width={10} height={H - 32} rx={3} />
        <rect x={W - 26} y={16} width={10} height={H - 32} rx={3} />
        <rect x={16} y={H - 26} width={W - 32} height={10} rx={3} />
        <rect x={FOUNDER.x0 - 14} y={16} width={10} height={HALL_TOP - 10} rx={3} />
        <rect x={FOUNDER.x0 - 14} y={HALL_TOP - 6} width={FOUNDER.doorX - 46 - FOUNDER.x0 + 14} height={10} rx={3} />
        <rect x={FOUNDER.doorX + 46} y={HALL_TOP - 6} width={FOUNDER.x1 - FOUNDER.doorX - 46 + 8} height={10} rx={3} />
        {rooms.map((r, i) => (
          <g key={i}>
            <rect x={r.x0 - (i ? 14 : 8)} y={HALL_BOTTOM - 2} width={r.door - 32 - r.x0 + (i ? 14 : 8)} height={10} rx={3} />
            <rect x={r.door + 32} y={HALL_BOTTOM - 2} width={r.x1 - r.door - 32 + 14} height={10} rx={3} />
            {i > 0 && <rect x={r.x0 - 14} y={HALL_BOTTOM - 2} width={10} height={H - HALL_BOTTOM - 16} rx={3} />}
          </g>
        ))}
      </g>

      {/* desk area: one desk per registered agent */}
      {oneRow && <>
        <rect x={210} y={232} width={420} height={64} rx={8} className="of-rug alt" />
        <rect x={218} y={240} width={404} height={48} rx={5} className="of-rug-inner" />
        <Cooler x={44} y={214} />
        <Printer x={690} y={226} />
      </>}
      {state.agentOrder.map((id, i) => {
        const d = grid.desk(i);
        const a = state.agents[id];
        const working = placements[id]?.zone === 'desk' && a.enabled;
        const L = d.cx - d.w / 2;
        return (
          <g key={id} className={`desk ${a.enabled ? '' : 'off'} ${working ? 'working' : ''}`} style={{ ['--c' as string]: a.color, ['--i' as string]: i }}>
            {working && <ellipse cx={d.cx} cy={d.top + 80} rx={d.w * 0.62} ry={38} className="of-glow" />}
            <rect x={L + 2} y={d.top + 22} width={d.w} height={36} rx={5} className="of-shadow" />
            <rect x={L} y={d.top + 18} width={d.w} height={36} rx={5} className="of-desk" />
            <rect x={L} y={d.top + 18} width={d.w} height={3} rx={2} className="of-desk-hi" />
            <rect x={L} y={d.top + 50} width={d.w} height={6} rx={2} className="of-desk-edge" />
            <rect x={d.cx - 26} y={d.top} width={52} height={32} rx={4} className="of-monitor" />
            <rect x={d.cx - 22} y={d.top + 4} width={44} height={22} rx={2} className={`of-screen ${working ? 'on' : ''}`} />
            {working && <g className="code-lines">
              <rect x={d.cx - 18} y={d.top + 8} width={22} height={2} /><rect x={d.cx - 14} y={d.top + 12} width={26} height={2} />
              <rect x={d.cx - 14} y={d.top + 16} width={14} height={2} /><rect x={d.cx - 18} y={d.top + 20} width={18} height={2} />
            </g>}
            <rect x={d.cx - 6} y={d.top + 32} width={12} height={4} className="of-monitor" />
            <rect x={d.cx - 17} y={d.top + 39} width={34} height={7} rx={1.5} className="of-keyboard" />
            <rect x={d.cx + 21} y={d.top + 40} width={6} height={8} rx={3} className="of-mouse" />
            <rect x={d.cx + d.w / 2 - 30} y={d.top + 26} width={22} height={9} rx={2} className="of-nameplate" />
            <rect x={L + 10} y={d.top + 36} width={11} height={11} rx={2} className="of-mug" />
            <rect x={L + 21} y={d.top + 39} width={3} height={5} rx={1} className="of-mug" />
            {working && <path d={`M${L + 13} ${d.top + 33}q-3 -5 0 -9M${L + 18} ${d.top + 33}q3 -5 0 -9`} className="of-steam" />}
            <DeskTrinket x={L + d.w - 16} y={d.top + 46} kind={i % 3} />
            <rect x={d.cx - 18} y={d.top + d.chair} width={36} height={16} rx={6} className="of-chair" />
            <rect x={d.cx - 16} y={d.top + d.chair - 6} width={32} height={8} rx={3} className="of-chair back" />
          </g>
        );
      })}
      <Plant x={52} y={316} big /><Plant x={724} y={316} />

      {/* Founder's office */}
      <rect x={FOUNDER.x0 + 60} y={120} width={250} height={150} rx={10} className="of-rug" />
      <rect x={FOUNDER.x0 + 68} y={128} width={234} height={134} rx={7} className="of-rug-inner" />
      <circle cx={FOUNDER.x0 + 290} cy={240} r={70} fill="url(#warm)" />
      <Bookcase x={FOUNDER.x1 - 70} y={40} w={56} h={64} />
      <rect x={FOUNDER.x0 + 112} y={156} width={170} height={52} rx={6} className="of-shadow" />
      <rect x={FOUNDER.x0 + 110} y={150} width={170} height={52} rx={6} className="of-desk big" />
      <rect x={FOUNDER.x0 + 110} y={150} width={170} height={3} rx={2} className="of-desk-hi" />
      <rect x={FOUNDER.x0 + 175} y={154} width={40} height={26} rx={3} className="of-monitor" />
      <rect x={FOUNDER.x0 + 179} y={158} width={32} height={18} rx={2} className="of-screen" />
      <rect x={FOUNDER.x0 + 124} y={170} width={30} height={20} rx={1} className="of-paper" transform={`rotate(-6 ${FOUNDER.x0 + 139} 180)`} />
      <circle cx={FOUNDER.x0 + 258} cy={166} r={7} className="of-lampshade" />
      <rect x={FOUNDER.x0 + 178} y={210} width={34} height={20} rx={8} className="of-chair founder" />
      <rect x={FOUNDER.x0 + 180} y={226} width={30} height={8} rx={3} className="of-chair founder back" />
      {/* sofa along the left wall */}
      <rect x={FOUNDER.x0 + 4} y={130} width={34} height={104} rx={8} className="of-couch" />
      <rect x={FOUNDER.x0 + 4} y={130} width={12} height={104} rx={5} className="of-couch dark" />
      <rect x={FOUNDER.x0 + 18} y={140} width={18} height={40} rx={4} className="of-cushion" />
      <rect x={FOUNDER.x0 + 18} y={184} width={18} height={40} rx={4} className="of-cushion" />
      <FloorLamp x={FOUNDER.x1 - 30} y={250} />
      <Plant x={FOUNDER.x1 - 64} y={300} big /><Plant x={FOUNDER.x0 + 24} y={94} />
      {/* approval tray by the door: one envelope per pending request (max 6 drawn) */}
      <g className="tray">
        <rect x={FOUNDER.doorX + 54} y={HALL_TOP - 40} width={52} height={30} rx={4} className="of-tray" />
        {Array.from({ length: Math.min(6, pending) }, (_, i) => (
          <rect key={i} x={FOUNDER.doorX + 59 + (i % 3) * 14} y={HALL_TOP - 34 + Math.floor(i / 3) * 10} width={12} height={8} rx={1} className="of-envelope" />
        ))}
      </g>

      {/* Planning room: whiteboard with one sticky note per task waiting to start */}
      <rect x={44} y={HALL_BOTTOM + 50} width={236} height={64} rx={4} className="of-board" />
      <path d={`M${60} ${HALL_BOTTOM + 104}h40l14 -8h50l12 6h60`} className="of-marker-line" />
      {Array.from({ length: Math.min(12, planned) }, (_, i) => (
        <rect key={i} x={56 + (i % 6) * 37} y={HALL_BOTTOM + 56 + Math.floor(i / 6) * 26} width={26} height={21} rx={2} className={`of-sticky s${i % 3}`} transform={`rotate(${(i * 37) % 7 - 3} ${69 + (i % 6) * 37} ${HALL_BOTTOM + 66 + Math.floor(i / 6) * 26})`} />
      ))}
      <rect x={58} y={HALL_BOTTOM + 114} width={208} height={4} rx={1} className="of-desk-edge" />
      <rect x={70} y={HALL_BOTTOM + 112} width={8} height={4} className="of-sticky s0" /><rect x={82} y={HALL_BOTTOM + 112} width={8} height={4} className="of-sticky s2" />
      {MEETING_SEATS.map((p, i) => <rect key={i} x={p.x - 16} y={p.y - 12} width={32} height={14} rx={5} className="of-chair" />)}
      <rect x={68} y={586} width={190} height={34} rx={10} className="of-shadow" />
      <rect x={66} y={580} width={190} height={34} rx={10} className="of-table-top" />
      <rect x={130} y={590} width={24} height={14} rx={1} className="of-paper" transform="rotate(4 142 597)" />
      <Plant x={286} y={600} />

      {/* Review table: one card per task in review */}
      <rect x={532} y={BF0 + 2} width={96} height={40} rx={2} className="of-screen-proj" />
      <path d={`M544 ${BF0 + 12}l4 4l7 -8M562 ${BF0 + 12}h50M544 ${BF0 + 26}l4 4l7 -8M562 ${BF0 + 26}h38`} className="of-proj-ink" />
      {REVIEW_SEATS.slice(0, 4).map((p, i) => <rect key={i} x={p.x - 16} y={p.y - 10} width={32} height={12} rx={5} className="of-chair" />)}
      <ellipse cx={484} cy={566} rx={92} ry={42} className="of-shadow" />
      <ellipse cx={482} cy={560} rx={92} ry={42} className="of-table" />
      <ellipse cx={482} cy={556} rx={80} ry={33} className="of-table-hi" />
      {Array.from({ length: Math.min(6, inReview) }, (_, i) => (
        <rect key={i} x={433 + (i % 3) * 34} y={541 + Math.floor(i / 3) * 22} width={24} height={16} rx={2} className="of-card" transform={`rotate(${(i % 2 ? 6 : -5)} ${445 + (i % 3) * 34} ${549})`} />
      ))}
      <Plant x={344} y={470} /><Plant x={622} y={470} />

      {/* Help desk: the beacon and the floor stripes show only when a task is really blocked */}
      {blocked > 0 && <rect x={inner(2).l + 6} y={520} width={inner(2).r - inner(2).l - 12} height={150} fill="url(#stripes)" className="of-stripes" />}
      <rect x={686} y={BF0 + BFACE + 18} width={140} height={34} rx={6} className="of-shadow" />
      <rect x={684} y={BF0 + BFACE + 12} width={140} height={34} rx={6} className="of-desk" />
      <rect x={684} y={BF0 + BFACE + 12} width={140} height={3} rx={2} className="of-desk-hi" />
      <rect x={684} y={BF0 + BFACE + 42} width={140} height={6} rx={2} className="of-desk-edge" />
      <circle cx={712} cy={BF0 + BFACE + 26} r={6} className="of-bell" /><rect x={705} y={BF0 + BFACE + 31} width={14} height={3} rx={1} className="of-bell" />
      <rect x={740} y={BF0 + BFACE + 18} width={26} height={18} rx={1} className="of-paper" />
      <circle cx={804} cy={BF0 + BFACE + 24} r={10} className={`of-beacon ${blocked ? 'on' : ''}`} />
      {blocked > 0 && <circle cx={804} cy={BF0 + BFACE + 24} r={34} className="of-beacon-glow" />}
      <Toolbox x={828} y={650} />

      {/* Lounge */}
      <rect x={990} y={BF0 + BFACE + 6} width={84} height={22} rx={3} className="of-desk" />
      <rect x={990} y={BF0 + BFACE + 24} width={84} height={5} rx={2} className="of-desk-edge" />
      <rect x={1000} y={BF0 + 10} width={26} height={34} rx={4} className="of-machine" />
      <rect x={1005} y={BF0 + 15} width={16} height={6} rx={1} className="of-machine-led" />
      <rect x={1008} y={BF0 + 30} width={10} height={9} rx={1} className="of-mug" />
      <path d={`M1010 ${BF0 + 26}q-3 -5 0 -10M1016 ${BF0 + 26}q3 -5 0 -10`} className="of-steam always" />
      <rect x={1040} y={BF0 + 30} width={10} height={9} rx={2} className="of-mug" /><rect x={1054} y={BF0 + 31} width={9} height={8} rx={2} className="of-fruit" />
      <Arcade x={1124} y={BF0 + 4} />
      <ellipse cx={1034} cy={556} rx={126} ry={36} className="of-rug" />
      <ellipse cx={1034} cy={556} rx={112} ry={28} className="of-rug-inner" />
      <rect x={926} y={612} width={226} height={18} rx={8} className="of-couch dark" />
      <rect x={926} y={624} width={226} height={30} rx={8} className="of-couch" />
      <rect x={918} y={614} width={18} height={42} rx={7} className="of-couch dark" /><rect x={1142} y={614} width={18} height={42} rx={7} className="of-couch dark" />
      <rect x={944} y={628} width={60} height={20} rx={5} className="of-cushion" /><rect x={1009} y={628} width={60} height={20} rx={5} className="of-cushion" /><rect x={1074} y={628} width={60} height={20} rx={5} className="of-cushion" />
      <circle cx={890} cy={634} r={17} className="of-beanbag" /><circle cx={886} cy={629} r={9} className="of-beanbag hi" />
      <Plant x={1160} y={654} big />
      {n === 0 && <text x={W / 2} y={200} textAnchor="middle" className="of-empty">No agents registered</text>}
      <rect width={W} height={H} fill="url(#vignette)" className="of-vignette" />
    </svg>
  );
}

function Plant({ x, y, big }: { x: number; y: number; big?: boolean }) {
  const k = big ? 1.35 : 1;
  return (
    <g className="plant" transform={`translate(${x} ${y}) scale(${k})`}>
      <ellipse cx={1} cy={14} rx={11} ry={3} className="of-shadow" />
      <rect x={-9} y={0} width={18} height={14} rx={3} className="of-pot" />
      <rect x={-9} y={0} width={18} height={3} rx={1} className="of-pot-rim" />
      <g className="leaves">
        <circle cx={0} cy={-6} r={11} className="of-leaf" />
        <circle cx={-8} cy={-1} r={7} className="of-leaf-2" />
        <circle cx={8} cy={-2} r={7} className="of-leaf-2" />
        <circle cx={-3} cy={-10} r={4} className="of-leaf-hi" />
      </g>
    </g>
  );
}

function skyline(x0: number, yb: number, w: number, h: number) {
  let d = '';
  for (let bx = x0; bx < x0 + w - 2;) {
    const bw = Math.min(5 + ((bx * 7) % 8), x0 + w - bx);
    const bh = Math.min(h - 6, 4 + ((bx * 13) % 10));
    d += `M${bx} ${yb}v-${bh}h${bw}v${bh}z`;
    bx += bw + 1;
  }
  return d;
}

function Win({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const lit = Array.from({ length: Math.floor(w / 14) }, (_, i) => ({ x: x + 6 + i * 14 + ((i * 5) % 7), y: y + h - 6 - ((i * 3) % 4) }));
  return (
    <g className="win">
      <rect x={x - 2} y={y - 2} width={w + 4} height={h + 4} rx={3} className="of-win-frame" />
      <rect x={x} y={y} width={w} height={h} fill="url(#sky)" />
      <circle cx={x + w * 0.78} cy={y + 7} r={3.5} className="of-sun" />
      <path d={skyline(x, y + h, w, h)} className="of-skyline" />
      {lit.map((p, i) => <rect key={i} x={p.x} y={p.y} width={1.6} height={1.6} className="of-litwin" />)}
      <rect x={x} y={y} width={w} height={2} className="of-win-glare" />
      <rect x={x + w / 2 - 1} y={y} width={2} height={h} className="of-win-frame" />
      <rect x={x - 4} y={y + h + 1} width={w + 8} height={3} rx={1} className="of-sill" />
    </g>
  );
}

function Clock({ x, y, r, now }: { x: number; y: number; r: number; now: Date }) {
  const m = now.getMinutes(), h = (now.getHours() % 12) + m / 60;
  const hand = (deg: number, len: number) => `M${x} ${y}L${x + Math.sin((deg * Math.PI) / 180) * len} ${y - Math.cos((deg * Math.PI) / 180) * len}`;
  return (
    <g className="clock">
      <circle cx={x} cy={y} r={r + 2} className="of-win-frame" />
      <circle cx={x} cy={y} r={r} className="of-clock-face" />
      <path d={hand(h * 30, r * 0.55)} className="of-clock-hand" />
      <path d={hand(m * 6, r * 0.8)} className="of-clock-hand thin" />
    </g>
  );
}

function Poster({ x, y, kind }: { x: number; y: number; kind: number }) {
  return (
    <g className="poster">
      <rect x={x} y={y} width={30} height={22} rx={1} className="of-win-frame" />
      <rect x={x + 2} y={y + 2} width={26} height={18} className={`of-poster p${kind}`} />
      {kind === 0 && <path d={`M${x + 6} ${y + 16}l6 -8l5 5l4 -4l5 7z`} className="of-poster-ink" />}
      {kind === 1 && <><circle cx={x + 15} cy={y + 11} r={5} className="of-poster-ink" /><path d={`M${x + 6} ${y + 17}h18`} className="of-poster-line" /></>}
      {kind === 2 && <path d={`M${x + 8} ${y + 6}h4v4h-4zM${x + 18} ${y + 6}h4v4h-4zM${x + 8} ${y + 13}h14v3h-14z`} className="of-poster-ink" />}
    </g>
  );
}

function Frame({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={36} height={24} rx={1} className="of-frame-gold" />
      <rect x={x + 3} y={y + 3} width={30} height={18} className="of-poster p1" />
      <path d={`M${x + 18} ${y + 6}l3 6h-6z M${x + 15} ${y + 14}h6v4h-6z`} className="of-trophy" />
    </g>
  );
}

function Bookcase({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  const rows = 3, rh = (h - 8) / rows;
  return (
    <g className="bookcase">
      <rect x={x} y={y} width={w} height={h} rx={2} className="of-shelf" />
      {Array.from({ length: rows }, (_, r) => (
        <g key={r}>
          <rect x={x + 3} y={y + 3 + r * rh} width={w - 6} height={rh - 3} className="of-shelf-back" />
          {Array.from({ length: Math.floor((w - 8) / 6) }, (_, b) => {
            const bh = rh - 6 - ((b * 7 + r * 3) % 5);
            return <rect key={b} x={x + 4 + b * 6} y={y + 3 + r * rh + (rh - 3 - bh)} width={5} height={bh} className={`of-book b${(b + r * 2) % 5}`} />;
          })}
        </g>
      ))}
    </g>
  );
}

function FloorLamp({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={46} fill="url(#warm)" />
      <ellipse cx={x} cy={y + 18} rx={8} ry={3} className="of-shadow" />
      <rect x={x - 1} y={y - 6} width={2} height={24} className="of-monitor" />
      <circle cx={x} cy={y - 8} r={9} className="of-lampshade" />
    </g>
  );
}

function Cooler({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <ellipse cx={x + 11} cy={y + 46} rx={13} ry={4} className="of-shadow" />
      <rect x={x} y={y + 18} width={22} height={28} rx={3} className="of-cooler" />
      <rect x={x + 3} y={y} width={16} height={20} rx={6} className="of-water" />
      <rect x={x + 6} y={y + 4} width={3} height={12} rx={1.5} className="of-win-glare" />
      <rect x={x + 8} y={y + 26} width={6} height={3} rx={1} className="of-monitor" />
    </g>
  );
}

function Printer({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x + 2} y={y + 6} width={52} height={40} rx={4} className="of-shadow" />
      <rect x={x} y={y} width={52} height={40} rx={4} className="of-machine" />
      <rect x={x + 8} y={y - 6} width={36} height={12} rx={1} className="of-paper" />
      <rect x={x + 6} y={y + 12} width={40} height={6} rx={2} className="of-monitor" />
      <rect x={x + 40} y={y + 26} width={6} height={4} rx={1} className="of-machine-led" />
    </g>
  );
}

function DeskTrinket({ x, y, kind }: { x: number; y: number; kind: number }) {
  if (kind === 0) return <g transform={`translate(${x} ${y - 2}) scale(.55)`}><rect x={-9} y={0} width={18} height={14} rx={3} className="of-pot" /><circle cx={0} cy={-5} r={9} className="of-leaf" /><circle cx={-6} cy={-1} r={5} className="of-leaf-2" /></g>;
  if (kind === 1) return <g><rect x={x - 8} y={y - 4} width={16} height={4} className="of-book b1" /><rect x={x - 7} y={y - 8} width={14} height={4} className="of-book b3" /><rect x={x - 8} y={y - 12} width={15} height={4} className="of-book b4" /></g>;
  return <g><rect x={x - 5} y={y - 10} width={10} height={10} rx={2} className="of-fruit" /><rect x={x - 1} y={y - 13} width={2} height={3} className="of-leaf" /></g>;
}

function Toolbox({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x - 12} y={y - 2} width={26} height={16} rx={2} className="of-toolbox" />
      <rect x={x - 6} y={y - 6} width={14} height={5} rx={2} className="of-toolbox-handle" />
    </g>
  );
}

function Arcade({ x, y }: { x: number; y: number }) {
  return (
    <g className="arcade">
      <rect x={x + 2} y={y + 6} width={40} height={64} rx={4} className="of-shadow" />
      <rect x={x} y={y} width={40} height={64} rx={4} className="of-arcade" />
      <rect x={x + 4} y={y + 4} width={32} height={8} rx={1} className="of-arcade-marquee" />
      <rect x={x + 5} y={y + 15} width={30} height={22} rx={2} className="of-monitor" />
      <rect x={x + 7} y={y + 17} width={26} height={18} rx={1} className="of-arcade-screen" />
      <rect x={x + 12} y={y + 24} width={4} height={4} className="of-arcade-pix a" /><rect x={x + 22} y={y + 21} width={4} height={4} className="of-arcade-pix b" />
      <rect x={x + 3} y={y + 40} width={34} height={12} rx={2} className="of-arcade-panel" />
      <circle cx={x + 12} cy={y + 46} r={3} className="of-arcade-btn r" /><circle cx={x + 22} cy={y + 46} r={2.5} className="of-arcade-btn y" /><circle cx={x + 29} cy={y + 46} r={2.5} className="of-arcade-btn b" />
    </g>
  );
}
