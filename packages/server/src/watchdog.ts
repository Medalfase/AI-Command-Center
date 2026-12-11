// Watchdog: notices agents that have work but stop showing signs of life, and
// journals it (as "system"). It only reads the journal-derived state; it never
// touches an agent. The office then shows the bot stalled at the help desk.
import { detectStalls } from '@acc/shared';
import type { Store } from './store.ts';

export class Watchdog {
  readonly stallMs: number;
  #timer: ReturnType<typeof setInterval> | undefined;
  #since = Date.now();
  #store: Store;
  #log: (m: string) => void;

  constructor(store: Store, opts: { stallMs?: number; log?: (m: string) => void } = {}) {
    this.#store = store;
    this.stallMs = opts.stallMs ?? 45_000;
    this.#log = opts.log ?? (() => {});
  }

  /** One check. Returns how many events were journaled. */
  check(now = Date.now()): number {
    const drafts = detectStalls(this.#store.state, now, this.stallMs, this.#since);
    if (!drafts.length) return 0;
    const r = this.#store.dispatch(drafts);
    if (!r.ok) { this.#log(`watchdog refused: ${r.error}`); return 0; }
    return r.events.length;
  }

  start(everyMs = Math.min(5000, Math.max(250, this.stallMs / 4))) {
    this.#since = Date.now();
    if (!this.#timer) this.#timer = setInterval(() => this.check(), everyMs);
  }

  stop() { if (this.#timer) { clearInterval(this.#timer); this.#timer = undefined; } }
}
