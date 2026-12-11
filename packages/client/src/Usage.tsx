// Usage & Operations: observed facts only. Counts come from the journal; money is what
// was recorded; quotas are UNKNOWN because no provider is connected to report them.
import { useEffect, useState } from 'react';
import type { State, Usage as UsageT } from '@acc/shared';
import { agentFullName, healthOf, spendCeiling } from '@acc/shared';
import { Sprite, EYE_COLOR } from './Sprite.tsx';
import { timeAgo } from './ui.tsx';

interface Ops {
  journal: { total: number; first: string | null; last: string | null; lastHour: number; byType: { key: string; n: number }[]; bySource: { key: string; n: number }[]; byActor: { key: string; n: number }[] };
  engine: { running: boolean; tickMs: number | null; mode: string };
  watchdog: { stallMs: number | null };
  lastBackup: { file: string; modified: string } | null;
  providersConnected: number;
}

const usd = (n: number) => `$${n.toFixed(2)}`;
const mins = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

export function Usage({ state }: { state: State }) {
  const [ops, setOps] = useState<Ops | null>(null);
  useEffect(() => {
    const load = () => fetch('/api/ops').then((r) => r.json()).then(setOps).catch(() => setOps(null));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  const ceiling = spendCeiling(state);
  const raises = state.approvalOrder.map((id) => state.approvals[id]).filter((a) => a.kind === 'spending' && a.status === 'approved');
  const agents = state.agentOrder.map((id) => state.agents[id]);
  const maxReq = Math.max(1, ...agents.map((a) => state.usage[a.id]?.requests ?? 0));
  const projects = state.projectOrder.map((id) => state.projects[id]);
  const maxProj = Math.max(1, ...projects.map((p) => state.usageByProject?.[p.id]?.requests ?? 0));
  const count = (list: { key: string; n: number }[] | undefined, k: string) => list?.find((x) => x.key === k)?.n ?? 0;

  return (
    <div className="usage">
      <header className="page-head">
        <h1>Usage &amp; Operations</h1>
        <p className="muted">Only what was observed. Counts come from the journal. Nothing is connected to an AI provider, so every quota is UNKNOWN and all agent activity is SIMULATION.</p>
      </header>

      <section className="ops-tiles" aria-label="Spending and status">
        <div className="tile t-money">
          <span className="tile-k">Spent</span>
          <span className="tile-v">{usd(state.spentUsd)}</span>
          <span className="tile-s">recorded in the journal</span>
        </div>
        <div className="tile t-lock">
          <span className="tile-k">Spending ceiling</span>
          <span className="tile-v">{usd(ceiling)} <span className="lock" aria-hidden>🔒</span></span>
          <span className="tile-s">{raises.length ? `$0 base + ${raises.length} approved raise${raises.length === 1 ? '' : 's'}` : 'Hard $0. Any billed use is refused until you approve a spending request.'}</span>
        </div>
        <div className="tile">
          <span className="tile-k">AI providers connected</span>
          <span className="tile-v">{ops?.providersConnected ?? 0}</span>
          <span className="tile-s">The bots are a simulation</span>
        </div>
        <div className="tile">
          <span className="tile-k">Journal</span>
          <span className="tile-v">{ops?.journal.total.toLocaleString() ?? state.seq.toLocaleString()}</span>
          <span className="tile-s">events · {ops ? `${ops.journal.lastHour.toLocaleString()} in the last hour` : '…'}</span>
        </div>
      </section>

      <div className="usage-grid">
        <section className="panel" aria-labelledby="agents-h">
          <div className="panel-head"><h2 id="agents-h">By agent</h2><span className="muted small">requests · time · tokens · cost · quota</span></div>
          <table className="usage-table">
            <thead><tr><th scope="col">Agent</th><th scope="col">Requests</th><th scope="col">Time</th><th scope="col">Tokens</th><th scope="col">Cost</th><th scope="col">Quota</th><th scope="col">Health</th></tr></thead>
            <tbody>
              {agents.map((a, i) => {
                const u: UsageT = state.usage[a.id] ?? { requests: 0, durationMs: 0, tokens: null, costUsd: 0 };
                return (
                  <tr key={a.id} style={{ ['--c' as string]: a.color }}>
                    <th scope="row"><span className="row-inline"><Sprite color={a.color} variant={i} eyes={EYE_COLOR.idle} size={24} />{agentFullName(a)}</span></th>
                    <td><span className="bar-cell"><span className="bar" style={{ width: `${(u.requests / maxReq) * 100}%` }} />{u.requests.toLocaleString()}</span></td>
                    <td>{mins(u.durationMs)}</td>
                    <td>{u.tokens === null ? <span className="unknown">NOT REPORTED</span> : u.tokens.toLocaleString()}</td>
                    <td>{usd(u.costUsd)}</td>
                    <td>{a.quota.kind === 'unknown' ? <span className="unknown" title="No provider is connected to report it">UNKNOWN</span> : `${a.quota.value} ${a.quota.unit}`}</td>
                    <td><span className={`health h-${healthOf(state, a.id).toLowerCase()}`}>{healthOf(state, a.id)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="fineprint">Requests and time are simulated steps, not real AI calls. Tokens are “not reported” because no provider reported them; nothing is estimated.</p>
        </section>

        <section className="panel" aria-labelledby="proj-h">
          <div className="panel-head"><h2 id="proj-h">By project</h2></div>
          <ul className="proj-usage">
            {projects.map((p) => {
              const u = state.usageByProject?.[p.id];
              const open = state.taskOrder.filter((id) => state.tasks[id].projectId === p.id && state.tasks[id].status !== 'completed').length;
              const done = state.taskOrder.filter((id) => state.tasks[id].projectId === p.id && state.tasks[id].status === 'completed').length;
              return (
                <li key={p.id} style={{ ['--c' as string]: p.color }}>
                  <div className="row-inline"><span className="chip" style={{ ['--c' as string]: p.color }}>{p.name}</span><span className="grow" /><span className="muted small">{open} open · {done} done</span></div>
                  <span className="bar-cell"><span className="bar" style={{ width: `${((u?.requests ?? 0) / maxProj) * 100}%` }} />{(u?.requests ?? 0).toLocaleString()} requests · {usd(u?.costUsd ?? 0)}</span>
                </li>
              );
            })}
          </ul>
          <p className="fineprint">Counted from usage events that name a project (recorded since this version).</p>
        </section>

        <section className="panel" aria-labelledby="ops-h">
          <div className="panel-head"><h2 id="ops-h">Operations</h2></div>
          <dl className="facts">
            <dt>Simulation</dt><dd>{state.paused ? 'Paused (Pause All is on)' : ops?.engine.running ? `Running, one step every ${ops.engine.tickMs} ms` : 'Stopped'}</dd>
            <dt>Watchdog</dt><dd>{ops?.watchdog.stallMs ? `Flags an agent with work after ${mins(ops.watchdog.stallMs)} without a sign of life` : 'Not running'}</dd>
            <dt>Stalled now</dt><dd>{Object.keys(state.stalled ?? {}).length ? Object.keys(state.stalled).map((id) => agentFullName(state.agents[id])).join(', ') : 'None'}</dd>
            <dt>Last backup</dt><dd>{ops?.lastBackup ? `${timeAgo(ops.lastBackup.modified)} (${ops.lastBackup.file})` : 'None yet (Settings → Backups)'}</dd>
            <dt>Journal span</dt><dd>{ops?.journal.first ? `${new Date(ops.journal.first).toLocaleString()} → ${new Date(ops.journal.last!).toLocaleString()}` : '…'}</dd>
            <dt>Who wrote it</dt><dd>{ops ? `Simulation ${count(ops.journal.bySource, 'simulated').toLocaleString()} · real ${count(ops.journal.bySource, 'live').toLocaleString()} · your actions ${count(ops.journal.byActor, 'founder').toLocaleString()} · automated checks ${count(ops.journal.byActor, 'automated-check').toLocaleString()} · system ${count(ops.journal.byActor, 'system').toLocaleString()}` : '…'}</dd>
          </dl>
          <h3 className="drawer-sub">Events by type</h3>
          <ul className="type-counts">
            {(ops?.journal.byType ?? []).map((t) => <li key={t.key}><span className="mono small">{t.key}</span><span className="muted small">{t.n.toLocaleString()}</span></li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
