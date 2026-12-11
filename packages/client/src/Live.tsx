// Live AI pieces (ADR 0005): ask the live agent with your own prompt, see the running session, stop it.
// Everything here only sends Founder commands; the server enforces every rule.
import { useEffect, useState } from 'react';
import type { Approval, State } from '@acc/shared';
import { LIVE_LIMITS, runningSession } from '@acc/shared';
import type { Command, CommandResult } from './api.ts';

type Cmd = (c: Command) => Promise<CommandResult>;
type Toast = (m: string, t?: 'error' | 'ok') => void;

export interface LiveInfo { mode: 'off' | 'antigravity'; agentId: string; sessionsToday: number; sessionsTotal: number }

export function useLiveInfo(seq: number): LiveInfo | null {
  const [info, setInfo] = useState<LiveInfo | null>(null);
  useEffect(() => { fetch('/api/live').then((r) => r.json()).then(setInfo).catch(() => setInfo(null)); }, [seq]);
  return info;
}

export const LiveTag = () => <span className="tag tag-liveai" title="A real AI, not a simulation">LIVE AI</span>;

/** In the task drawer: the live session for this task, or the form to ask for one. */
export function LivePanel({ state, taskId, command, toast }: { state: State; taskId: string; command: Cmd; toast: Toast }) {
  const t = state.tasks[taskId];
  const live = useLiveInfo(state.liveSessionOrder?.length ?? 0);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  if (!t || t.source !== 'live') return null;
  const running = runningSession(state);
  const sessions = (state.liveSessionOrder ?? []).map((id) => state.liveSessions[id]).filter((s) => s.taskId === taskId);
  const pending = state.approvalOrder.map((id) => state.approvals[id]).find((a) => a.taskId === taskId && a.liveSession && a.status === 'pending');
  const answer = [...state.messages].reverse().find((m) => m.taskId === taskId && m.source === 'live' && m.from === `agent:${live?.agentId ?? 'gemini-live'}`);
  const canAsk = ['backlog', 'planned', 'in_progress'].includes(t.status);
  return (
    <section className="live-panel" aria-label="Live AI">
      <h3 className="drawer-sub"><LiveTag /> Gemini (live)</h3>
      {sessions.map((s) => (
        <p key={s.id} className="small">
          <strong>{s.status === 'running' ? 'Running now' : s.status}</strong> · quota before: {s.usageBefore.summary}{s.usageAfter ? ` · after: ${s.usageAfter.summary}` : ''}{s.reason ? ` · ${s.reason}` : ''}
          <span className="muted tiny"> · transcript in data/{s.evidenceDir}</span>
        </p>
      ))}
      {running?.taskId === taskId && (
        <button className="btn btn-danger" onClick={async () => { const r = await command({ type: 'stop_live_session' }); toast(r.ok ? 'Stopping the live session' : r.error, r.ok ? 'ok' : 'error'); }}>Stop live session</button>
      )}
      {answer && <blockquote className="live-answer small pre-wrap">{answer.text}</blockquote>}
      {live?.mode !== 'antigravity' ? (
        <p className="muted small">Live AI is switched off. Nothing is sent to Gemini.</p>
      ) : pending ? (
        <div className="live-pending">
          <LiveRequest a={pending} />
          <div className="approval-actions">
            <button className="btn btn-ok" disabled={busy} onClick={async () => {
              setBusy(true);
              const r = await command({ type: 'resolve_approval', approvalId: pending.id, decision: 'approved' });
              setBusy(false);
              toast(r.ok ? 'Approved. Gemini is running once.' : r.error, r.ok ? 'ok' : 'error');
            }}>Approve and run once</button>
            <button className="btn btn-ghost" disabled={busy} onClick={async () => {
              const r = await command({ type: 'resolve_approval', approvalId: pending.id, decision: 'rejected', note: 'Cancelled by the Founder before it ran' });
              toast(r.ok ? 'Cancelled. Nothing was sent.' : r.error, r.ok ? 'ok' : 'error');
            }}>Cancel</button>
          </div>
        </div>
      ) : canAsk && !running ? (
        <form className="live-form" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await command({ type: 'request_live_session', taskId, prompt });
          setBusy(false);
          if (r.ok) setPrompt('');
          toast(r.ok ? 'Request sent to your Inbox. Nothing runs until you approve it.' : r.error, r.ok ? 'ok' : 'error');
        }}>
          <label className="small" htmlFor="live-prompt">What should Gemini do? Your own words and public information only.</label>
          <textarea id="live-prompt" rows={5} placeholder="Paste or type here"
            ref={(el) => { if (el && location.hash.startsWith('#task=') && !el.dataset.shown) { el.dataset.shown = '1'; el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); } }} maxLength={LIVE_LIMITS.promptChars} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
          <p className="muted tiny">One run, up to {LIVE_LIMITS.timeLimitSec / 60} minutes, $0. Today {live.sessionsToday}/{LIVE_LIMITS.perDay}, pilot {live.sessionsTotal}/{LIVE_LIMITS.pilotTotal}.</p>
          <button className="btn" type="submit" disabled={busy || !prompt.trim()}>Ask for approval</button>
        </form>
      ) : null}
    </section>
  );
}

/** On a live-session approval card: exactly what will be sent and the limits. */
export function LiveRequest({ a }: { a: Approval }) {
  if (!a.liveSession) return null;
  return (
    <div className="live-request">
      <p className="small"><LiveTag /> This prompt, and nothing else, goes to Google:</p>
      <blockquote className="live-answer small pre-wrap">{a.liveSession.prompt}</blockquote>
      <p className="muted tiny">{a.liveSession.runs} run · up to {a.liveSession.timeLimitSec / 60} minutes · $0 · quota checked just before it starts</p>
    </div>
  );
}
