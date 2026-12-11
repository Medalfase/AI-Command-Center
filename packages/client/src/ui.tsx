import type { Agent, EvidenceLabel, Source, TaskStatus } from '@acc/shared';

/** Marks anything not done by the Founder through the Founder's controls: tests and corrections. */
export function ActorTag({ actor, corrected }: { actor: string; corrected?: boolean }) {
  if (actor !== 'automated-check') return null;
  return <span className="tag tag-check" title={corrected ? 'Recorded as the Founder, later corrected by an appended journal event: this was a test, not the Founder' : 'Done by an automated check, not the Founder'}>{corrected ? 'TEST · CORRECTED' : 'AUTOMATED CHECK'}</span>;
}

export function SourceTag({ source, compact }: { source: Source; compact?: boolean }) {
  return source === 'simulated'
    ? <span className="tag tag-sim" title="Simulated: not a real AI action">{compact ? 'SIM' : 'SIMULATED'}</span>
    : <span className="tag tag-live" title="A real action">{compact ? 'REAL' : 'REAL'}</span>;
}

const EV_CLASS: Record<EvidenceLabel, string> = {
  VERIFIED: 'ev-verified', SIMULATED: 'ev-sim', 'DOCUMENTED ONLY': 'ev-doc', UNTESTED: 'ev-untested',
};
export function EvidenceTag({ label }: { label: EvidenceLabel }) {
  return <span className={`tag ${EV_CLASS[label]}`}>{label}</span>;
}

export const STATUS_COLOR: Record<TaskStatus, string> = {
  backlog: 'var(--muted-2)', planned: 'var(--info)', in_progress: 'var(--accent)', in_review: 'var(--violet)',
  awaiting_approval: 'var(--warn)', completed: 'var(--ok)', blocked: 'var(--danger)',
};

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const ACTIVITY_LABEL: Record<string, string> = {
  idle: 'Idle', planning: 'Planning', coding: 'Coding', researching: 'Researching', designing: 'Designing',
  reviewing: 'Reviewing', waiting: 'Waiting for review', blocked: 'Blocked', paused: 'Paused', stalled: 'Stalled',
};

/** Real AI name first (who it is), nickname second. Extra agents with no real counterpart say so. */
export function AgentName({ agent }: { agent: Pick<Agent, 'name' | 'realName'> }) {
  return (
    <span className="agent-name">
      <span className="strong">{agent.realName ?? agent.name}</span>{' '}
      <span className="nick">{agent.realName ? agent.name : 'extra agent'}</span>
    </span>
  );
}

/** Deadline label and tone: overdue, due soon, or later. Completed tasks are never overdue. */
export function dueInfo(due: string, status: string, today = new Date()): { label: string; tone: 'overdue' | 'soon' | 'later' | 'done' } {
  const d = new Date(`${due}T23:59:59`);
  const days = Math.ceil((d.getTime() - today.getTime()) / 86_400_000);
  const nice = new Date(`${due}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (status === 'completed') return { label: `Due ${nice}`, tone: 'done' };
  if (days < 0) return { label: `Overdue · ${nice}`, tone: 'overdue' };
  if (days <= 2) return { label: days === 0 ? 'Due today' : `Due ${nice}`, tone: 'soon' };
  return { label: `Due ${nice}`, tone: 'later' };
}
