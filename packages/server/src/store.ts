// The store owns the journal and the projected state. Every write goes through
// dispatch(): validate against current state → append → project → broadcast.
import { reduce, replay, validate } from '@acc/shared';
import type { EventDraft, JournalEvent, State } from '@acc/shared';
import { Journal } from './journal.ts';

export type DispatchResult = { ok: true; events: JournalEvent[] } | { ok: false; error: string };
type Listener = (e: JournalEvent) => void;

export class Store {
  readonly journal: Journal;
  state: State;
  #listeners = new Set<Listener>();

  constructor(journal: Journal) {
    this.journal = journal;
    this.state = replay(journal.since(0));
  }

  /** Validate and append a batch atomically: all events are journaled or none are. */
  dispatch(drafts: EventDraft[]): DispatchResult {
    let next = this.state;
    // Dry run first so a batch never half-applies.
    for (const d of drafts) {
      const err = validate(next, d);
      if (err) return { ok: false, error: err };
      next = reduce(next, { ...d, seq: next.seq + 1, id: 'dry', ts: new Date().toISOString() } as JournalEvent);
    }
    const events: JournalEvent[] = [];
    this.journal.db.exec('BEGIN');
    try {
      for (const d of drafts) events.push(this.journal.append(d));
      this.journal.db.exec('COMMIT');
    } catch (err) {
      this.journal.db.exec('ROLLBACK');
      throw err;
    }
    for (const e of events) {
      this.state = reduce(this.state, e);
      for (const l of this.#listeners) l(e);
    }
    return { ok: true, events };
  }

  subscribe(l: Listener): () => void {
    this.#listeners.add(l);
    return () => this.#listeners.delete(l);
  }
}
