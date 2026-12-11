// Agent workplace: the team channel and each agent's conversation, built only from
// journaled agent messages. Every one of them is SIMULATION.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Message, State } from '@acc/shared';
import { agentFullName, healthOf } from '@acc/shared';
import { Sprite, EYE_COLOR } from './Sprite.tsx';
import { clock } from './ui.tsx';

type Channel = 'team' | string;

export function Workplace({ state, openTask }: { state: State; openTask: (id: string) => void }) {
  const [ch, setCh] = useState<Channel>('team');
  const agentMsgs = useMemo(() => state.messages.filter((m) => m.from.startsWith('agent:')), [state.messages]);
  const shown = useMemo(() => {
    if (ch === 'team') return agentMsgs.filter((m) => m.to === 'team');
    const a = state.agents[ch];
    const mention = a ? new RegExp(`@${a.name}\\b`) : null;
    return agentMsgs.filter((m) => m.from === `agent:${ch}` || m.to === ch || (mention && mention.test(m.text)));
  }, [agentMsgs, ch, state.agents]);
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  useEffect(() => { const el = list.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [shown.length, ch]);
  const title = ch === 'team' ? 'Team channel' : agentFullName(state.agents[ch]);

  return (
    <div className="workplace">
      <header className="page-head">
        <h1>Workplace</h1>
        <p className="muted">What the agents said to each other, straight from the journal. <span className="tag tag-sim">SIMULATION</span> No real AI wrote any of it.</p>
      </header>
      <div className="wp">
        <nav className="wp-channels" aria-label="Conversations">
          <button className={`wp-ch ${ch === 'team' ? 'on' : ''}`} aria-pressed={ch === 'team'} onClick={() => setCh('team')}>
            <span className="wp-hash" aria-hidden>#</span><span className="grow">team</span><span className="muted tiny">{agentMsgs.filter((m) => m.to === 'team').length}</span>
          </button>
          {state.agentOrder.map((id, i) => {
            const a = state.agents[id];
            return (
              <button key={id} className={`wp-ch ${ch === id ? 'on' : ''}`} aria-pressed={ch === id} onClick={() => setCh(id)} style={{ ['--c' as string]: a.color }}>
                <Sprite color={a.color} variant={i} eyes={EYE_COLOR.idle} size={26} />
                <span className="grow">{agentFullName(a)}</span>
                <span className={`health h-${healthOf(state, id).toLowerCase()}`}>{healthOf(state, id)}</span>
              </button>
            );
          })}
        </nav>
        <section className="wp-log" aria-labelledby="wp-title">
          <h2 id="wp-title" className="wp-title">{title}</h2>
          {shown.length === 0 ? <p className="muted small wp-empty">No messages yet in this session.</p> : (
            <ol ref={list} className="wp-msgs" tabIndex={0} aria-label={`Messages: ${title}`} aria-live="polite"
              onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
              {shown.slice(-150).map((m) => <Msg key={m.id} m={m} state={state} openTask={openTask} />)}
            </ol>
          )}
          <p className="fineprint">Showing the latest {Math.min(150, shown.length)} of the messages kept in memory (the full record is in History).</p>
        </section>
      </div>
    </div>
  );
}

function Msg({ m, state, openTask }: { m: Message; state: State; openTask: (id: string) => void }) {
  const id = m.from.slice(6);
  const a = state.agents[id];
  const i = state.agentOrder.indexOf(id);
  const task = m.taskId ? state.tasks[m.taskId] : undefined;
  return (
    <li className="wp-msg" style={{ ['--c' as string]: a?.color ?? '#888' }}>
      <span className="wp-av">{a && <Sprite color={a.color} variant={i} eyes={EYE_COLOR.idle} size={30} />}</span>
      <div className="wp-body">
        <div className="wp-meta"><span className="strong small">{a ? agentFullName(a) : id}</span>{m.to !== 'team' && <span className="muted tiny">→ {state.agents[m.to] ? agentFullName(state.agents[m.to]) : m.to}</span>}<span className="muted tiny mono">{clock(m.ts)}</span><span className="tag tag-sim">SIM</span></div>
        <p className="wp-text">{m.text}</p>
        {task && <button className="link tiny" onClick={() => openTask(task.id)}>{task.title}</button>}
      </div>
    </li>
  );
}
