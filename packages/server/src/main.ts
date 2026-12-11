import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Journal } from './journal.ts';
import { Store } from './store.ts';
import { seedIfEmpty, syncAgentProfiles } from './seed.ts';
import { SimulationEngine } from './engine.ts';
import { createApp } from './http.ts';
import { Watchdog } from './watchdog.ts';
import { GithubService } from './github.ts';
import { LiveRunner } from './live/session.ts';
import { AntigravityCli } from './live/antigravity.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const dbPath = process.env.ACC_DB ?? `${root}data/journal.db`;
const port = Number(process.env.PORT ?? 8787);
const host = '127.0.0.1';

const journal = new Journal(dbPath);
const store = new Store(journal);
const seeded = seedIfEmpty(store);
try {
  const synced = syncAgentProfiles(store);
  if (synced) console.log(`agent registry: ${synced} profile update(s) appended from seed/agents.json`);
} catch (err) { console.warn(String(err)); }
const engine = new SimulationEngine(store, {
  tickMs: Number(process.env.ACC_TICK_MS ?? 2200), log: (m) => console.warn(m),
  // Now and then a simulated agent goes quiet, as if it crashed, so the watchdog has something real to notice.
  // Agents stop starting new work while this many approval requests are open.
  approvalCap: Number(process.env.ACC_APPROVAL_CAP ?? 5),
  stallChance: Number(process.env.ACC_STALL_CHANCE ?? 0.004), stallForMs: Number(process.env.ACC_STALL_FOR_MS ?? 75_000),
});
engine.start();
// Watches for simulated agents that go quiet while they have work (see watchdog.ts).
const watchdog = new Watchdog(store, { stallMs: Number(process.env.ACC_STALL_MS ?? 45_000), log: (m) => console.warn(m) });
watchdog.start();

const dist = `${root}packages/client/dist`;
// ACC_COMMAND_ACTOR=automated-check is used by the UI test harness on a throwaway journal,
// so nothing a test does is ever recorded as the Founder.
const commandActor = process.env.ACC_COMMAND_ACTOR === 'automated-check' ? 'automated-check' : 'founder';
const knowledgeConfig = process.env.ACC_KNOWLEDGE_CONFIG ?? `${root}config/knowledge-sources.json`;
// The local index of vault notes lives next to the journal, in the git-ignored data folder.
const knowledgeCache = join(dirname(dbPath), 'knowledge-index');
const backupDir = join(dirname(dbPath), 'backups');
// GitHub, read-only: gh (the sign-in on this Mac), fixture (made-up repositories, for checks and screenshots) or off.
const githubMode = (['gh', 'fixture', 'off'] as const).find((m) => m === process.env.ACC_GITHUB) ?? 'gh';
const github = new GithubService({ mode: githubMode, cacheDir: join(dirname(dbPath), 'github-cache') });
// Live AI is OFF unless the server is started with ACC_LIVE=antigravity (see ADR 0005). Never on in test harnesses.
const liveMode = process.env.ACC_LIVE === 'antigravity' && commandActor === 'founder' ? 'antigravity' : 'off';
const live = new LiveRunner(store, { mode: liveMode, cli: liveMode === 'antigravity' ? new AntigravityCli() : undefined, dataDir: dirname(dbPath), log: (m) => console.warn(m) });
live.start();
const server = createApp(store, engine, existsSync(dist) ? dist : undefined, { commandActor, knowledgeConfig, knowledgeCache, backupDir, stallMs: watchdog.stallMs, github, live });
server.listen(port, host, () => {
  console.log(`AI Command Center API on http://${host}:${port}`);
  console.log(`journal ${dbPath}: ${journal.count()} events${seeded ? ' (seeded)' : ' (replayed)'}; paused=${store.state.paused}`);
  console.log(live.on
    ? 'LIVE AI SWITCH ON: Gemini (live) runs only when the Founder approves one session. All other agents are simulated.'
    : 'SIMULATION MODE: live AI is switched off (ACC_LIVE). All agent activity is simulated.');
  console.log(`GitHub: ${githubMode === 'gh' ? 'read-only through the gh sign-in on this Mac' : githubMode === 'fixture' ? 'made-up repositories (fixture)' : 'off'}`);
  if (commandActor !== 'founder') console.log(`Commands on this server are recorded as "${commandActor}", not the Founder.`);
});

const shutdown = () => { live.dispose(); watchdog.stop(); engine.dispose(); server.close(); journal.close(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
