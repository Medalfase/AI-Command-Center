import { useEffect, useRef, useState } from 'react';
import { describeEvent, effectiveActor } from '@acc/shared';
import type { JournalEvent, State } from '@acc/shared';
import { searchEvents } from './api.ts';
import { ActorTag, clock, SourceTag } from './ui.tsx';
import { IconSearch } from './icons.tsx';

const TYPES = [
  ['', 'All events'], ['task', 'Tasks'], ['approval', 'Approvals'], ['message', 'Messages'], ['evidence', 'Evidence'],
  ['artifact', 'Hand-offs'], ['agent', 'Agents'], ['usage', 'Usage'], ['system', 'System'],
] as const;

export function History({ state }: { state: State }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [source, setSource] = useState('');
  const [events, setEvents] = useState<JournalEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const req = useRef(0);

  useEffect(() => {
    const id = ++req.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await searchEvents({ q, type, source, limit: 100 });
      if (id !== req.current) return;
      setEvents(r.events); setTotal(r.total); setLoading(false);
    }, 200);
    return () => clearTimeout(t);
  }, [q, type, source]);

  const more = async () => {
    const before = events.at(-1)?.seq;
    if (!before) return;
    const r = await searchEvents({ q, type, source, limit: 100, before });
    setEvents((e) => [...e, ...r.events]);
  };

  return (
    <div className="history">
      <header className="page-head">
        <h1>History</h1>
        <p className="muted">The append-only journal: every state change, decision and message, in order. {total.toLocaleString()} events recorded.</p>
      </header>
      <div className="history-tools">
        <label className="search grow"><IconSearch width={16} /><input placeholder="Search the journal (task id, words, agent…)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the journal" /></label>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Event type">{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
          <option value="">Simulated + real</option><option value="simulated">Simulated only</option><option value="live">Real only</option>
        </select>
      </div>
      <ol className={`journal ${loading ? 'loading' : ''}`}>
        {events.map((e) => (
          <li key={e.seq} className="journal-row">
            <span className="mono muted seq">#{e.seq}</span>
            <span className="mono muted">{clock(e.ts)}</span>
            <span className={`type-pill t-${e.type.split('.')[0]}`}>{e.type}</span>
            <span className="grow journal-text">{describeEvent(state, e)}</span>
            <ActorTag actor={effectiveActor(state, e)} corrected={!!state.annotations?.[e.seq]} />
            <SourceTag source={e.source} compact />
          </li>
        ))}
        {!events.length && !loading && <li className="muted empty">No matching events.</li>}
      </ol>
      {events.length >= 100 && <button className="btn btn-ghost center" onClick={more}>Load older</button>}
    </div>
  );
}
