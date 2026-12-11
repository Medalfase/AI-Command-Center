// Live connection to the local server: snapshot + SSE stream of journal events.
// The client projects state with the same reducer the server uses.
import { useCallback, useEffect, useRef, useState } from 'react';
import { reduce } from '@acc/shared';
import type { JournalEvent, Priority, State, TaskStatus, WorkKind } from '@acc/shared';

export type { Command } from '@acc/shared';
import type { Command } from '@acc/shared';

export type CommandResult = { ok: true } | { ok: false; error: string };

export type Connection = 'connecting' | 'connected' | 'reconnecting';

const RECENT_LIMIT = 120;

/** Facts about the server that do not change while it runs (set from the first snapshot). */
export const serverInfo: { approvalCap: number } = { approvalCap: 5 };

export function useCommandCenter() {
  const [state, setState] = useState<State | null>(null);
  const [recent, setRecent] = useState<JournalEvent[]>([]);
  const [connection, setConnection] = useState<Connection>('connecting');
  const stateRef = useRef<State | null>(null);

  useEffect(() => {
    let es: EventSource | undefined;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const open = async () => {
      try {
        const [snap, hist] = await Promise.all([
          fetch('/api/state').then((r) => r.json()),
          fetch('/api/events?limit=80').then((r) => r.json()),
        ]);
        if (cancelled) return;
        if (typeof snap.engine?.approvalCap === 'number') serverInfo.approvalCap = snap.engine.approvalCap;
        stateRef.current = snap.state;
        setState(snap.state);
        setRecent((hist.events as JournalEvent[]).slice().reverse());
        es = new EventSource(`/api/stream?after=${snap.state.seq}`);
        es.onopen = () => setConnection('connected');
        es.onerror = () => {
          setConnection('reconnecting');
          // Resync from a fresh snapshot rather than trusting a gap.
          es?.close();
          retry = setTimeout(open, 2000);
        };
        es.onmessage = (m) => {
          const e = JSON.parse(m.data) as JournalEvent;
          const cur = stateRef.current;
          if (!cur || e.seq <= cur.seq) return;
          const next = reduce(cur, e);
          stateRef.current = next;
          setState(next);
          setRecent((r) => (r.length >= RECENT_LIMIT ? [...r.slice(-RECENT_LIMIT + 1), e] : [...r, e]));
        };
      } catch {
        if (cancelled) return;
        setConnection('reconnecting');
        retry = setTimeout(open, 2000);
      }
    };
    open();
    return () => { cancelled = true; es?.close(); if (retry) clearTimeout(retry); };
  }, []);

  const command = useCallback(async (cmd: Command): Promise<CommandResult> => {
    try {
      const r = await fetch('/api/commands', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
      const body = await r.json();
      return body.ok ? { ok: true } : { ok: false, error: body.error ?? 'Refused' };
    } catch {
      return { ok: false, error: 'Server unreachable' };
    }
  }, []);

  return { state, recent, connection, command };
}

export async function searchEvents(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
  const r = await fetch(`/api/events?${qs}`);
  return (await r.json()) as { events: JournalEvent[]; total: number };
}
