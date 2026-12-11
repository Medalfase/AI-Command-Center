// Rules for live AI sessions (see docs/adr/0005-live-adapter.md). Pure functions over the
// journal's state, so the server, the validator and the UI give the same answer.
import type { Approval, LiveSession, State } from './types.ts';

/** Hard limits for the pilot. Changing them is a reviewed code change, not a setting. */
export const LIVE_LIMITS = {
  /** One session, then the agent must wait for the next approval. */
  timeLimitSec: 300,
  /** At most this many sessions start on one calendar day. */
  perDay: 3,
  /** The whole pilot: after this many sessions the Founder decides go or no-go. */
  pilotTotal: 5,
  /** Longest prompt the Founder can send. */
  promptChars: 4000,
  /** Output above this is cut off and the session is stopped. */
  outputBytes: 256 * 1024,
  /** After a stop signal, the program is forced to quit after this long. */
  killGraceMs: 5000,
} as const;

export const runningSession = (state: State): LiveSession | undefined =>
  (state.liveSessionOrder ?? []).map((id) => state.liveSessions[id]).find((s) => s.status === 'running');

export const runningSessionFor = (state: State, agentId: string): LiveSession | undefined =>
  (state.liveSessionOrder ?? []).map((id) => state.liveSessions[id]).find((s) => s.status === 'running' && s.agentId === agentId);

export const sessionForApproval = (state: State, approvalId: string): LiveSession | undefined =>
  (state.liveSessionOrder ?? []).map((id) => state.liveSessions[id]).find((s) => s.approvalId === approvalId);

export const sessionsOnDay = (state: State, day: string) =>
  (state.liveSessionOrder ?? []).filter((id) => state.liveSessions[id].day === day).length;

/** Local calendar day, YYYY-MM-DD. */
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Why this live session may not start now, or null. Every rule must hold, every time. */
export function checkLiveStart(state: State, approvalId: string, day: string): string | null {
  const a: Approval | undefined = state.approvals[approvalId];
  if (!a) return 'Unknown approval';
  if (a.kind !== 'background_session' || !a.liveSession) return 'This approval is not for a live session';
  if (a.status !== 'approved') return 'A live session needs the Founder’s approval first';
  if (sessionForApproval(state, approvalId)) return 'This approval was already used: one approval is one run';
  if (state.paused) return 'Paused: no live session can start while Pause All is on';
  const agent = state.agents[a.liveSession.agentId];
  if (!agent) return 'Unknown agent';
  if (agent.source !== 'live') return 'Only a live agent can run a live session';
  if (!agent.enabled) return `${agent.name} is disabled`;
  if (runningSession(state)) return 'Another live session is running: one at a time';
  if ((state.scopes?.[agent.id]?.sources ?? []).length) return 'A live agent may not read any vault during the pilot';
  const task = a.taskId ? state.tasks[a.taskId] : undefined;
  if (!task) return 'A live session needs a task';
  if (task.assignee !== agent.id) return 'The task is not assigned to this live agent';
  if (task.status !== 'planned' && task.status !== 'in_progress') return 'The task must be Planned or In Progress';
  if ((state.liveSessionOrder ?? []).length >= LIVE_LIMITS.pilotTotal) return `The pilot limit of ${LIVE_LIMITS.pilotTotal} sessions is used up: the Founder decides go or no-go first`;
  if (sessionsOnDay(state, day) >= LIVE_LIMITS.perDay) return `Today’s limit of ${LIVE_LIMITS.perDay} live sessions is used up`;
  return null;
}
