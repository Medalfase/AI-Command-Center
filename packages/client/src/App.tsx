import { useCallback, useEffect, useState } from 'react';
import { useCommandCenter } from './api.ts';
import { usePrefs } from './prefs.ts';
import { MissionControl } from './MissionControl.tsx';
import { Board } from './Board.tsx';
import { Inbox } from './Inbox.tsx';
import { History } from './History.tsx';
import { TaskDrawer } from './TaskDrawer.tsx';
import { Knowledge } from './Knowledge.tsx';
import { Github } from './Github.tsx';
import { Settings } from './Settings.tsx';
import { Usage } from './Usage.tsx';
import { Workplace } from './Workplace.tsx';
import { useLiveInfo } from './Live.tsx';
import { NewTaskDialog, type NewTaskPreset } from './NewTask.tsx';
import { clock } from './ui.tsx';
import { IconBoard, IconFocus, IconHistory, IconInbox, IconMission, IconMoon, IconPause, IconPlay, IconSparkle, IconSun, IconBook, IconGear, IconChat, IconGauge, IconBranch } from './icons.tsx';

export type View = 'mission' | 'board' | 'inbox' | 'workplace' | 'history' | 'knowledge' | 'github' | 'usage' | 'settings';

const VIEWS: { id: View; label: string; Icon: typeof IconMission }[] = [
  { id: 'mission', label: 'Mission Control', Icon: IconMission },
  { id: 'board', label: 'Board', Icon: IconBoard },
  { id: 'inbox', label: 'Inbox', Icon: IconInbox },
  { id: 'workplace', label: 'Workplace', Icon: IconChat },
  { id: 'history', label: 'History', Icon: IconHistory },
  { id: 'knowledge', label: 'Knowledge', Icon: IconBook },
  { id: 'github', label: 'GitHub', Icon: IconBranch },
  { id: 'usage', label: 'Usage & Operations', Icon: IconGauge },
  { id: 'settings', label: 'Settings', Icon: IconGear },
];

/** A link like #task=T-123ABC opens the Board with that task's drawer. */
const taskFromHash = (): string | null => (location.hash.startsWith('#task=') ? decodeURIComponent(location.hash.slice(6)) : null);

const viewFromHash = (): View => {
  if (taskFromHash()) return 'board';
  const h = location.hash.slice(1) as View;
  return VIEWS.some((v) => v.id === h) ? h : 'mission';
};

interface Toast { id: number; msg: string; tone: 'error' | 'ok' }

export function App() {
  const { state, recent, connection, command } = useCommandCenter();
  const { theme, setTheme, mode, setMode } = usePrefs();
  const [view, setView] = useState<View>(viewFromHash);
  const [openTaskId, setOpenTaskId] = useState<string | null>(taskFromHash);
  const [newTask, setNewTask] = useState<NewTaskPreset | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => { const f = () => { setView(viewFromHash()); const t = taskFromHash(); if (t) setOpenTaskId(t); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const go = useCallback((v: View) => { location.hash = v; setView(v); }, []);
  const toast = useCallback((msg: string, tone: 'error' | 'ok' = 'error') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  const liveInfo = useLiveInfo(0);
  if (!state) {
    return (
      <div className="boot">
        <div className="boot-mark" />
        <p>{connection === 'reconnecting' ? 'Can’t reach the local server. Is `npm run dev` running? Retrying…' : 'Connecting to the journal…'}</p>
      </div>
    );
  }

  const pendingCount = state.approvalOrder.filter((id) => state.approvals[id].status === 'pending').length;
  const simulated = state.agentOrder.some((id) => state.agents[id].enabled && state.agents[id].source === 'simulated');
  const togglePause = async () => {
    const r = await command(state.paused ? { type: 'resume_all' } : { type: 'pause_all' });
    if (!r.ok) toast(r.error); else toast(state.paused ? 'Agents resumed' : 'All agents paused', 'ok');
  };

  return (
    <div className={`app ${state.paused ? 'is-paused' : ''}`}>
      <a className="skip-link" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus(); }}>Skip to content</a>
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark" aria-hidden /><div><div className="brand-name">Command Center</div><div className="brand-sub">Founder: Gustavo Garza</div></div></div>
        <nav className="nav" aria-label="Main">
          {VIEWS.map(({ id, label, Icon }) => (
            <a key={id} href={`#${id}`} className={`nav-item ${view === id ? 'active' : ''}`} aria-current={view === id ? 'page' : undefined}>
              <Icon /><span>{label}</span>{id === 'inbox' && pendingCount > 0 && <span className="badge">{pendingCount}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className={`conn conn-${connection}`}><span className="conn-dot" />{connection === 'connected' ? 'Journal stream connected' : connection === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</div>
          <div className="muted small">Local only · 127.0.0.1</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1 className="topbar-title">{VIEWS.find((v) => v.id === view)!.label}</h1>
          {simulated && (liveInfo?.mode === 'antigravity' ? (
            <span className="sim-badge" role="status" title="Gemini (live) is a real AI and runs only when you approve one session. Every other agent, message and animation here is simulated.">
              <span className="sim-dot" />SIMULATION<span className="hide-sm">&nbsp;· plus 1 LIVE AI: Gemini, on your approval only</span>
            </span>
          ) : (
            <span className="sim-badge" role="status" title="No AI providers are connected. Every agent, message and animation here is simulated.">
              <span className="sim-dot" />SIMULATION<span className="hide-sm">&nbsp;· no AI providers connected</span>
            </span>
          ))}
          <span className="grow" />
          <button className="icon-btn" onClick={() => setMode(mode === 'lively' ? 'professional' : 'lively')} aria-pressed={mode === 'professional'}
            title={mode === 'lively' ? 'Switch to quiet professional mode' : 'Switch to lively mode'} aria-label="Professional mode">
            {mode === 'lively' ? <IconFocus /> : <IconSparkle />}
          </button>
          <button className="icon-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Theme">
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
          <button className={`pause-btn ${state.paused ? 'resume' : ''}`} onClick={togglePause} aria-pressed={state.paused}>
            {state.paused ? <><IconPlay width={16} />Resume</> : <><IconPause width={16} />Pause All</>}
          </button>
        </header>

        {state.paused && (
          <div className="paused-banner" role="alert">
            <IconPause width={16} /> All agents are paused{state.pausedAt ? ` since ${clock(state.pausedAt)}` : ''}. Nothing is running. You can still approve, reject and move tasks.
          </div>
        )}

        <main className="content" id="content" tabIndex={-1}>
          {view === 'mission' && <MissionControl state={state} recent={recent} mode={mode} go={go} command={command} toast={toast} openTask={setOpenTaskId} newTask={setNewTask} />}
          {view === 'board' && <Board state={state} command={command} toast={toast} openTask={setOpenTaskId} newTask={setNewTask} />}
          {view === 'inbox' && <Inbox state={state} command={command} toast={toast} openTask={setOpenTaskId} />}
          {view === 'history' && <History state={state} />}
          {view === 'knowledge' && <Knowledge command={command} toast={toast} />}
          {view === 'github' && <Github state={state} command={command} toast={toast} />}
          {view === 'workplace' && <Workplace state={state} openTask={setOpenTaskId} />}
          {view === 'usage' && <Usage state={state} />}
          {view === 'settings' && <Settings state={state} command={command} toast={toast} />}
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {VIEWS.map(({ id, label, Icon }) => (
          <a key={id} href={`#${id}`} className={`tab ${view === id ? 'active' : ''}`} aria-current={view === id ? 'page' : undefined}>
            <span className="tab-icon"><Icon width={22} height={22} />{id === 'inbox' && pendingCount > 0 && <span className="badge">{pendingCount}</span>}</span>
            <span>{label === 'Mission Control' ? 'Mission' : label}</span>
          </a>
        ))}
      </nav>

      {newTask && <NewTaskDialog state={state} preset={newTask} onClose={() => setNewTask(null)} command={command} toast={toast} />}
      {openTaskId && <TaskDrawer state={state} taskId={openTaskId} onClose={() => setOpenTaskId(null)} command={command} toast={toast} />}

      <div className="toasts" aria-live="assertive">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.msg}</div>)}
      </div>
    </div>
  );
}
