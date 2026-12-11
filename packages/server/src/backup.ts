// Backup and restore. A backup is one JSON file in the local data folder with every
// journal event plus the settings files, and a checksum. Restore only ever writes a
// NEW database file: it never overwrites the journal in use.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { replay } from '@acc/shared';
import type { JournalEvent, State } from '@acc/shared';
import { Journal } from './journal.ts';
import type { Store } from './store.ts';

export interface BackupFile {
  format: 'acc-backup';
  version: 1;
  createdAt: string;
  events: JournalEvent[];
  settings: Record<string, unknown>;
  sha256: string;
}

const digest = (events: JournalEvent[], settings: Record<string, unknown>) =>
  createHash('sha256').update(JSON.stringify({ events, settings })).digest('hex');

/** Writes a backup of the whole journal and the given settings files. */
export function writeBackup(store: Store, dir: string, settingsFiles: Record<string, string | undefined> = {}): { file: string; path: string; events: number; sha256: string } {
  mkdirSync(dir, { recursive: true });
  const events = store.journal.since(0);
  const settings: Record<string, unknown> = {};
  for (const [name, path] of Object.entries(settingsFiles)) if (path && existsSync(path)) settings[name] = JSON.parse(readFileSync(path, 'utf8'));
  const createdAt = new Date().toISOString();
  const sha256 = digest(events, settings);
  const file = `backup-${createdAt.replace(/[:.]/g, '-')}.json`;
  const body: BackupFile = { format: 'acc-backup', version: 1, createdAt, events, settings, sha256 };
  writeFileSync(join(dir, file), JSON.stringify(body));
  return { file, path: join(dir, file), events: events.length, sha256 };
}

export function listBackups(dir: string): { file: string; bytes: number; modified: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^backup-.*\.json$/.test(f)).sort().reverse()
    .map((f) => { const st = statSync(join(dir, f)); return { file: f, bytes: st.size, modified: st.mtime.toISOString() }; });
}

/** Reads and checks a backup file. Throws with a plain reason if it is damaged. */
export function readBackup(path: string): BackupFile {
  const b = JSON.parse(readFileSync(path, 'utf8')) as BackupFile;
  if (b.format !== 'acc-backup' || b.version !== 1) throw new Error('Not a Command Center backup');
  if (digest(b.events, b.settings) !== b.sha256) throw new Error('Checksum does not match: the backup is damaged or was edited');
  b.events.forEach((e, i) => { if (e.seq !== i + 1) throw new Error(`Events are not in order at ${i + 1}`); });
  return b;
}

/** Restores a backup into a fresh database file. Refuses to touch an existing one. */
export function restoreBackup(backupPath: string, dbPath: string): { events: number; state: State; settings: Record<string, unknown> } {
  if (existsSync(dbPath)) throw new Error(`${basename(dbPath)} already exists: restore only writes a new database`);
  const b = readBackup(backupPath);
  const journal = new Journal(dbPath);
  const insert = journal.db.prepare('INSERT INTO events (seq, id, ts, type, source, actor, payload) VALUES (?, ?, ?, ?, ?, ?, ?)');
  journal.db.exec('BEGIN');
  try {
    for (const e of b.events) insert.run(e.seq, e.id, e.ts, e.type, e.source, e.actor, JSON.stringify(e.payload));
    journal.db.exec('COMMIT');
  } catch (err) { journal.db.exec('ROLLBACK'); journal.close(); throw err; }
  const state = replay(journal.since(0));
  journal.close();
  return { events: b.events.length, state, settings: b.settings };
}
