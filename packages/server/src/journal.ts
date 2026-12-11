// Append-only SQLite event journal: the single source of truth.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { EventDraft, JournalEvent } from '@acc/shared';

export class Journal {
  readonly db: DatabaseSync;
  #insert;
  #since;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS events (
        seq     INTEGER PRIMARY KEY AUTOINCREMENT,
        id      TEXT NOT NULL UNIQUE,
        ts      TEXT NOT NULL,
        type    TEXT NOT NULL,
        source  TEXT NOT NULL CHECK (source IN ('simulated','live')),
        actor   TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS events_type ON events(type);
      -- Append-only: the journal refuses updates and deletes.
      CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
        BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;
      CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
        BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;
    `);
    this.#insert = this.db.prepare(
      'INSERT INTO events (id, ts, type, source, actor, payload) VALUES (?, ?, ?, ?, ?, ?) RETURNING seq',
    );
    this.#since = this.db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq');
  }

  append(draft: EventDraft, ts = new Date().toISOString()): JournalEvent {
    const id = randomUUID();
    const row = this.#insert.get(id, ts, draft.type, draft.source, draft.actor, JSON.stringify(draft.payload)) as {
      seq: number;
    };
    return { ...draft, seq: Number(row.seq), id, ts } as JournalEvent;
  }

  since(seq = 0): JournalEvent[] {
    return (this.#since.all(seq) as unknown as Row[]).map(toEvent);
  }

  count(): number {
    return Number((this.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n);
  }

  /** Newest-first search over the journal for the History screen. */
  search(opts: { q?: string; type?: string; source?: string; before?: number; limit?: number }): JournalEvent[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (opts.q) {
      where.push('(payload LIKE ? OR type LIKE ? OR actor LIKE ?)');
      const like = `%${opts.q}%`;
      args.push(like, like, like);
    }
    if (opts.type) { where.push('type LIKE ?'); args.push(`${opts.type}%`); }
    if (opts.source) { where.push('source = ?'); args.push(opts.source); }
    if (opts.before) { where.push('seq < ?'); args.push(opts.before); }
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    const sql = `SELECT * FROM events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY seq DESC LIMIT ${limit}`;
    return (this.db.prepare(sql).all(...args) as unknown as Row[]).map(toEvent);
  }

  /** Observed counts for the Usage & Operations screen. */
  stats() {
    const group = (col: 'type' | 'source' | 'actor') => (this.db.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM events GROUP BY ${col} ORDER BY n DESC`).all() as { k: string; n: number }[]).map((r) => ({ key: r.k, n: Number(r.n) }));
    const span = this.db.prepare('SELECT MIN(ts) AS first, MAX(ts) AS last, COUNT(*) AS n FROM events').get() as { first: string | null; last: string | null; n: number };
    const since = new Date(Date.now() - 3_600_000).toISOString();
    const lastHour = Number((this.db.prepare('SELECT COUNT(*) AS n FROM events WHERE ts >= ?').get(since) as { n: number }).n);
    return { total: Number(span.n), first: span.first, last: span.last, lastHour, byType: group('type'), bySource: group('source'), byActor: group('actor') };
  }

  close() { this.db.close(); }
}

interface Row { seq: number; id: string; ts: string; type: string; source: string; actor: string; payload: string }

const toEvent = (r: Row): JournalEvent =>
  ({ seq: Number(r.seq), id: r.id, ts: r.ts, type: r.type, source: r.source, actor: r.actor, payload: JSON.parse(r.payload) }) as JournalEvent;
