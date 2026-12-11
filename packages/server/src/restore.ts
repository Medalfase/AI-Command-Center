// Command line: node packages/server/src/restore.ts <backup.json> <new-database.db>
// Restores into a new file only. To use it, stop the server and point ACC_DB at the new file.
import { restoreBackup } from './backup.ts';

const [backup, db] = process.argv.slice(2);
if (!backup || !db) { console.error('Usage: npm run restore -- <backup.json> <new-database.db>'); process.exit(2); }
try {
  const r = restoreBackup(backup, db);
  console.log(`Restored ${r.events} events into ${db} (state at seq ${r.state.seq}). Start with: ACC_DB=${db} npm run dev`);
} catch (err) { console.error(`Restore refused: ${(err as Error).message}`); process.exit(1); }
