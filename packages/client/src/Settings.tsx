// Settings: what each agent may do (permissions), which actions always need the Founder,
// and (later sections) backups. Every change is a journaled Founder action.
import { useEffect, useState } from 'react';
import type { AgentScope, State, WorkKind } from '@acc/shared';
import { KIND_LABEL, RISKY_KINDS, agentFullName, scopeOf } from '@acc/shared';
import type { Command, CommandResult } from './api.ts';
import { Sprite, EYE_COLOR } from './Sprite.tsx';

type Cmd = (c: Command) => Promise<CommandResult>;
type Toast = (m: string, t?: 'error' | 'ok') => void;
interface SourceName { id: string; name: string; kind: string }

const ALL_KINDS: WorkKind[] = ['plan', 'code', 'design', 'research', 'review'];

export function Settings({ state, command, toast, extra }: { state: State; command: Cmd; toast: Toast; extra?: React.ReactNode }) {
  const [sources, setSources] = useState<SourceName[]>([]);
  useEffect(() => { fetch('/api/knowledge/sources').then((r) => r.json()).then((d) => setSources(d.sources ?? [])).catch(() => setSources([])); }, []);
  return (
    <div className="settings">
      <header className="page-head">
        <h1>Settings</h1>
        <p className="muted">What each agent may do. The office and the simulation follow these rules, and the server refuses anything outside them with a reason. Every change is saved in the journal as your action.</p>
      </header>

      <section className="panel" aria-labelledby="perm-h">
        <div className="panel-head"><h2 id="perm-h">Permissions</h2><span className="muted small">Capabilities say what an agent can do; permissions say what you allow.</span></div>
        <div className="perm-grid">
          {state.agentOrder.map((id, i) => <AgentPermissions key={id} state={state} agentId={id} index={i} sources={sources} command={command} toast={toast} />)}
        </div>
      </section>

      <section className="panel" aria-labelledby="risky-h">
        <div className="panel-head"><h2 id="risky-h">Always needs your approval</h2></div>
        <p className="muted small">Agents can never do these directly. They can only ask, as a typed request in your Inbox, and nothing happens unless you approve it.</p>
        <ul className="risky-list">
          {RISKY_KINDS.map((r) => <li key={r.kind}><span className="lock" aria-hidden>🔒</span>{r.label}</li>)}
        </ul>
      </section>
      {extra}
    </div>
  );
}

function AgentPermissions({ state, agentId, index, sources, command, toast }: {
  state: State; agentId: string; index: number; sources: SourceName[]; command: Cmd; toast: Toast;
}) {
  const a = state.agents[agentId];
  const saved = scopeOf(state, agentId);
  const [draft, setDraft] = useState<AgentScope>(saved);
  const savedKey = JSON.stringify(saved);
  useEffect(() => { setDraft(JSON.parse(savedKey)); }, [savedKey]);
  const dirty = JSON.stringify(draft) !== savedKey;
  const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);
  const allProjects = draft.projects === 'all';
  const projectList = allProjects ? state.projectOrder : (draft.projects as string[]);
  const save = async () => {
    const r = await command({ type: 'set_agent_scope', agentId, scope: draft });
    toast(r.ok ? `Permissions saved for ${agentFullName(a)}` : r.error, r.ok ? 'ok' : 'error');
  };
  const name = agentFullName(a);
  return (
    <article className={`perm-card ${a.enabled ? '' : 'off'}`} style={{ ['--c' as string]: a.color }} aria-labelledby={`perm-${agentId}`}>
      <header className="perm-head">
        <span className="perm-avatar"><Sprite color={a.color} variant={index} eyes={a.enabled ? EYE_COLOR.idle : EYE_COLOR.offline} size={44} /></span>
        <div>
          <h3 id={`perm-${agentId}`}>{name}</h3>
          <span className="muted small">{a.roleLabel} · {a.source === 'simulated' ? 'SIMULATION' : 'live'}</span>
        </div>
        <label className="switch">
          <input type="checkbox" checked={a.enabled} onChange={async () => {
            const r = await command({ type: 'set_agent_enabled', agentId, enabled: !a.enabled });
            if (!r.ok) toast(r.error);
          }} />
          <span>{a.enabled ? 'Enabled' : 'Disabled'}</span>
        </label>
      </header>

      <fieldset>
        <legend>Work it may take</legend>
        {ALL_KINDS.map((k) => {
          const capable = a.capabilities.includes(k);
          return (
            <label key={k} className={`check ${capable ? '' : 'disabled'}`} title={capable ? undefined : `${name} can't do ${KIND_LABEL[k]} work`}>
              <input type="checkbox" disabled={!capable} checked={draft.kinds.includes(k)} onChange={() => setDraft({ ...draft, kinds: toggle(draft.kinds, k) })} />
              {KIND_LABEL[k]}{!capable && <span className="muted tiny"> (can't)</span>}
            </label>
          );
        })}
      </fieldset>

      <fieldset>
        <legend>Projects</legend>
        <label className="check">
          <input type="checkbox" checked={allProjects} onChange={() => setDraft({ ...draft, projects: allProjects ? [...state.projectOrder] : 'all' })} />
          All projects, including new ones
        </label>
        {state.projectOrder.map((p) => (
          <label key={p} className={`check ${allProjects ? 'disabled' : ''}`}>
            <input type="checkbox" disabled={allProjects} checked={projectList.includes(p)}
              onChange={() => setDraft({ ...draft, projects: toggle(projectList, p) })} />
            {state.projects[p].name}
          </label>
        ))}
      </fieldset>

      <fieldset>
        <legend>Vaults it may read (read-only)</legend>
        {sources.length === 0 && <p className="muted tiny">No vaults registered.</p>}
        {sources.map((src) => (
          <label key={src.id} className="check">
            <input type="checkbox" checked={draft.sources.includes(src.id)} onChange={() => setDraft({ ...draft, sources: toggle(draft.sources, src.id) })} />
            {src.name}
          </label>
        ))}
      </fieldset>

      <div className="perm-actions">
        <button className="btn btn-primary perm-save" disabled={!dirty} onClick={save}>Save permissions</button>
        {dirty && <button className="btn btn-ghost" onClick={() => setDraft(saved)}>Undo changes</button>}
        {!dirty && <span className="muted tiny">Saved{state.scopes?.[agentId] ? '' : ' (default: everything it can do, all projects, no vaults)'}</span>}
      </div>
    </article>
  );
}
