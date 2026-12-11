// Minimal HTTP API: state snapshot, journal search, SSE stream, commands.
// Binds to localhost only (see ADR 0001: no remote access without an auth design).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import type { Store } from './store.ts';
import { runCommand, type Command, type CommandActor } from './commands.ts';
import type { SimulationEngine } from './engine.ts';
import { dropCache, loadSources, readAll } from './knowledge.ts';
import { listBackups, writeBackup } from './backup.ts';
import type { GithubService } from './github.ts';
import type { LiveRunner } from './live/session.ts';
import { privacyCheck } from './live/privacy.ts';
import { LIVE_LIMITS, localDay, runningSession, sessionsOnDay } from '@acc/shared';

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

export function createApp(store: Store, engine: SimulationEngine | undefined, staticDir?: string, opts: { commandActor?: CommandActor; knowledgeConfig?: string; knowledgeCache?: string; backupDir?: string; stallMs?: number; github?: GithubService; live?: LiveRunner } = {}) {
  const sourceLookup = (id: string) => (opts.knowledgeConfig ? loadSources(opts.knowledgeConfig).find((s) => s.id === id) : undefined);
  // Revoking or limiting a vault removes its local index straight away.
  store.subscribe((e) => { if (e.type === 'knowledge.access' && e.payload.access !== 'read') dropCache(opts.knowledgeCache, e.payload.sourceId); });
  // Revoking a repository removes its cached status straight away.
  store.subscribe((e) => { if (e.type === 'github.repo_access' && e.payload.access !== 'read') opts.github?.drop(e.payload.repo); });
  const repoLookup = (name: string) => opts.github?.isKnown(name) ?? false;
  const commandActor = opts.commandActor ?? 'founder';
  const live = opts.live;
  const liveGate = { on: live?.on ?? false, agentId: live?.agentId ?? 'gemini-live', privacy: privacyCheck, stop: (r: string) => live?.stop(r) ?? false };
  const json = (res: ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const readBody = (req: IncomingMessage) =>
    new Promise<string>((resolve, reject) => {
      let data = '';
      req.on('data', (c) => { data += c; if (data.length > 64_000) { reject(new Error('too large')); req.destroy(); } });
      req.on('end', () => resolve(data));
      req.on('error', reject);
    });

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/api/state' && req.method === 'GET') {
        return json(res, 200, { state: store.state, engine: { running: engine?.running ?? false, tickMs: engine?.tickMs, approvalCap: engine?.approvalCap ?? null }, commandActor });
      }
      if (url.pathname === '/api/events' && req.method === 'GET') {
        const p = url.searchParams;
        return json(res, 200, {
          events: store.journal.search({
            q: p.get('q') ?? undefined, type: p.get('type') ?? undefined, source: p.get('source') ?? undefined,
            before: p.get('before') ? Number(p.get('before')) : undefined, limit: p.get('limit') ? Number(p.get('limit')) : 100,
          }),
          total: store.journal.count(),
        });
      }
      if (url.pathname === '/api/stream' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': connected\n\n'); // flush headers so the client knows the stream is open
        const after = Number(req.headers['last-event-id'] ?? url.searchParams.get('after') ?? store.state.seq);
        for (const e of store.journal.since(after)) res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
        const unsub = store.subscribe((e) => res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`));
        const ping = setInterval(() => res.write(`: ping\n\n`), 15_000);
        req.on('close', () => { unsub(); clearInterval(ping); });
        return;
      }
      if (url.pathname === '/api/knowledge/sources' && req.method === 'GET') {
        // Names only (for Settings → Permissions); no vault is opened.
        return json(res, 200, { sources: opts.knowledgeConfig ? loadSources(opts.knowledgeConfig).map((s) => ({ id: s.id, name: s.name, kind: s.kind })) : [] });
      }
      if (url.pathname === '/api/knowledge' && req.method === 'GET') {
        // Read-only, on request. Nothing from a vault is journaled.
        return json(res, 200, { sources: opts.knowledgeConfig ? readAll(opts.knowledgeConfig, { state: store.state, cacheDir: opts.knowledgeCache, refresh: url.searchParams.has('refresh') }) : [] });
      }
      if (url.pathname === '/api/github/repos' && req.method === 'GET') {
        // Preview: the list GitHub shows for this sign-in. No repository is opened.
        if (!opts.github) return json(res, 200, { account: { mode: 'off', problem: 'The GitHub link is turned off on this server.' }, repos: [] });
        const [account, list] = await Promise.all([opts.github.account(), opts.github.repos(url.searchParams.has('refresh'))]);
        return json(res, 200, { account, ...list });
      }
      if (url.pathname === '/api/github/status' && req.method === 'GET') {
        // Read-only status of connected repositories only. Nothing from GitHub is journaled.
        return json(res, 200, { mode: opts.github?.mode ?? 'off', repos: opts.github ? await opts.github.statuses(store.state, url.searchParams.has('refresh')) : [] });
      }
      if (url.pathname === '/api/ops' && req.method === 'GET') {
        // Observed facts only: counts from the journal and what this server is doing.
        const backups = opts.backupDir ? listBackups(opts.backupDir) : [];
        return json(res, 200, {
          journal: store.journal.stats(),
          engine: { running: engine?.running ?? false, tickMs: engine?.tickMs ?? null, mode: 'simulation' },
          watchdog: { stallMs: opts.stallMs ?? null },
          lastBackup: backups[0] ?? null,
          providersConnected: live?.on ? 1 : 0, live: live?.mode ?? 'off',
        });
      }
      if (url.pathname === '/api/live' && req.method === 'GET') {
        // The live switch and its limits. Reads nothing from Google.
        const st = store.state;
        return json(res, 200, {
          mode: live?.mode ?? 'off', agentId: liveGate.agentId, limits: LIVE_LIMITS,
          running: runningSession(st) ?? null, sessionsToday: sessionsOnDay(st, localDay()), sessionsTotal: st.liveSessionOrder.length,
        });
      }
      if (url.pathname === '/api/backups' && req.method === 'GET') {
        return json(res, 200, { dir: opts.backupDir ?? null, backups: opts.backupDir ? listBackups(opts.backupDir) : [] });
      }
      if (url.pathname === '/api/commands' && req.method === 'POST') {
        let cmd: Command;
        try { cmd = JSON.parse(await readBody(req)); } catch { return json(res, 400, { ok: false, error: 'Invalid JSON' }); }
        if (cmd?.type === 'backup_now') {
          // Write the file first, then journal that it was made (the file holds everything before this event).
          if (!opts.backupDir) return json(res, 409, { ok: false, error: 'Backups are not set up on this server' });
          const b = writeBackup(store, opts.backupDir, { 'knowledge-sources.json': opts.knowledgeConfig });
          const r = store.dispatch([{ type: 'backup.created', source: 'live', actor: commandActor, payload: { file: b.file, events: b.events, sha256: b.sha256 } }]);
          return json(res, r.ok ? 200 : 409, r.ok ? { ok: true, seq: store.state.seq, file: b.file } : r);
        }
        const r = runCommand(store, cmd, commandActor, sourceLookup, repoLookup, liveGate);
        return json(res, r.ok ? 200 : 409, r.ok ? { ok: true, seq: store.state.seq } : r);
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });

      if (staticDir && req.method === 'GET') {
        const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
        let file = join(staticDir, rel);
        let body: Buffer;
        try { body = await readFile(file); } catch { file = join(staticDir, 'index.html'); body = await readFile(file); }
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
        return res.end(body);
      }
      json(res, 404, { error: 'Not found' });
    } catch (err) {
      console.error(err);
      json(res, 500, { error: 'Internal error' });
    }
  });
}
