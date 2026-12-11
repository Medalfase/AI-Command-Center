// Domain model shared by server and client. Every fact about the system is an
// event in the journal; state is a projection of those events (see reducer.ts).

export type Source = 'simulated' | 'live';
/** 'automated-check' is a test harness acting through the Founder's controls; it is never shown as the Founder. */
export type Actor = 'founder' | 'automated-check' | 'system' | `agent:${string}`;

export const TASK_STATUSES = [
  'backlog',
  'planned',
  'in_progress',
  'in_review',
  'awaiting_approval',
  'completed',
  'blocked',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  planned: 'Planned',
  in_progress: 'In Progress',
  in_review: 'In Review',
  awaiting_approval: 'Awaiting Founder Approval',
  completed: 'Completed',
  blocked: 'Blocked',
};

export type EvidenceLabel = 'VERIFIED' | 'SIMULATED' | 'DOCUMENTED ONLY' | 'UNTESTED';
export type Priority = 'low' | 'normal' | 'high' | 'urgent';
export type WorkKind = 'code' | 'research' | 'review' | 'plan' | 'design';
export type AgentActivity =
  | 'idle'
  | 'planning'
  | 'coding'
  | 'researching'
  | 'designing'
  | 'reviewing'
  | 'waiting'
  | 'blocked';

/**
 * Honest health of an agent, derived from the journal (see healthOf):
 * ACTIVE working now · WAITING no work or waiting on someone · STALLED has work but no sign of life ·
 * PAUSED Pause All is on · DISCONNECTED disabled · UNKNOWN nothing observed (or no adapter to ask).
 */
export type AgentHealth = 'ACTIVE' | 'WAITING' | 'STALLED' | 'PAUSED' | 'DISCONNECTED' | 'UNKNOWN';

/** Quota is only a number when a provider officially reports it. */
export type Quota = { kind: 'reported'; value: number; unit: string } | { kind: 'unknown' };

export interface Agent {
  id: string;
  /** Nickname shown in the office (e.g. "Forge"). */
  name: string;
  /** The real AI this agent stands for (e.g. "Claude"). Missing = an extra agent with no real counterpart. */
  realName?: string;
  provider: string;
  roleLabel: string;
  /** Kinds of work this agent may be routed (data-driven, no hardcoded roster). */
  capabilities: WorkKind[];
  color: string;
  source: Source;
  enabled: boolean;
  quota: Quota;
  /** Estimated cost per request in USD; simulated agents are always 0. */
  costPerRequestUsd: number;
  limitations: string[];
}

/**
 * What the Founder allows an agent to do. Capabilities say what an agent can do;
 * the scope says what it may do. Kinds are always a subset of its capabilities.
 */
export interface AgentScope {
  kinds: WorkKind[];
  /** 'all' or a list of project ids. */
  projects: 'all' | string[];
  /** Knowledge source ids (vaults) it may read. Empty by default. */
  sources: string[];
}

export interface Project {
  id: string;
  name: string;
  kind: string;
  color: string;
  description: string;
}

export interface Proof {
  kind: 'test-run' | 'check';
  command: string;
  exitCode: number;
  artifact?: string;
}

export interface Evidence {
  id: string;
  label: EvidenceLabel;
  summary: string;
  by: Actor;
  ts: string;
  source: Source;
  proof?: Proof;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string;
  kind: WorkKind;
  status: TaskStatus;
  priority: Priority;
  assignee?: string;
  reviewer?: string;
  requiresApproval: boolean;
  progress: number;
  blockedReason?: string;
  evidence: Evidence[];
  comments?: Comment[];
  /** Tasks that must be Completed before this one can start. */
  dependsOn?: string[];
  /** Deadline as a calendar date, YYYY-MM-DD. */
  due?: string;
  createdAt: string;
  updatedAt: string;
  source: Source;
}

export interface Comment { id: string; by: Actor; text: string; ts: string; source: Source }

export type ApprovalKind =
  | 'task_completion'
  | 'spending'
  | 'permission'
  | 'deployment'
  | 'background_session'
  | 'new_project'
  | 'destructive';

/** Actions that never happen directly: they always go through a typed approval the Founder resolves. */
export const RISKY_KINDS: { kind: ApprovalKind; label: string }[] = [
  { kind: 'spending', label: 'Spending money' },
  { kind: 'deployment', label: 'Deploying' },
  { kind: 'destructive', label: 'Deleting or overwriting' },
  { kind: 'new_project', label: 'Starting a new project' },
  { kind: 'background_session', label: 'Starting a live or background session' },
  { kind: 'permission', label: 'Widening an agent’s permissions' },
];

export interface Approval {
  id: string;
  kind: ApprovalKind;
  title: string;
  rationale: string;
  taskId?: string;
  projectId?: string;
  amountUsd?: number;
  /** For 'permission' approvals: the scope the agent asks for. Applied only if the Founder approves. */
  scopeChange?: { agentId: string; scope: AgentScope };
  /** For a live AI session (kind 'background_session'): exactly what will run. One approval = one run. */
  liveSession?: LiveSessionRequest;
  requestedBy: Actor;
  requestedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedAt?: string;
  note?: string;
  source: Source;
}

/** What the Founder approves before a live AI session runs (see docs/adr/0005-live-adapter.md). */
export interface LiveSessionRequest {
  agentId: string;
  /** The Founder's own text, sent as-is. Checked by the privacy guard before it can be requested or run. */
  prompt: string;
  timeLimitSec: number;
  /** Always 1: a second run needs a new approval. */
  runs: 1;
}

/** Provider-reported quota, read before and after a session. 'unknown' when it could not be read. */
export interface UsageReading {
  status: 'reported' | 'exhausted' | 'unknown';
  /** Short plain summary, e.g. "62% left, resets 18:00". Never contains account data. */
  summary: string;
  /** Credits the provider says were used, when it reports them. Anything above 0 stops the pilot. */
  creditsUsed?: number;
}

export type LiveOutcome = 'completed' | 'failed' | 'timeout' | 'stopped' | 'alert';

export interface LiveSession {
  id: string;
  agentId: string;
  taskId: string;
  approvalId: string;
  startedAt: string;
  /** Calendar day the session started (YYYY-MM-DD, server local time), for the daily cap. */
  day: string;
  usageBefore: UsageReading;
  status: 'running' | LiveOutcome;
  finishedAt?: string;
  exitCode?: number | null;
  durationMs?: number;
  reason?: string;
  usageAfter?: UsageReading;
  /** Folder (git-ignored) holding the prompt, transcript and usage readings. */
  evidenceDir: string;
}

export interface Message {
  id: string;
  ts: string;
  from: Actor;
  /** 'team' for the shared channel, otherwise an agent id or 'founder'. */
  to: string;
  text: string;
  taskId?: string;
  source: Source;
}

export interface Usage {
  requests: number;
  durationMs: number;
  /** null = the provider did not report tokens. */
  tokens: number | null;
  costUsd: number;
}

// ---------------------------------------------------------------- events

interface EventPayloads {
  'agent.registered': { agent: Agent };
  'agent.enabled': { agentId: string; enabled: boolean };
  /** The Founder sets what an agent may do (directly, or by approving a permission request). */
  'agent.scope_set': { agentId: string; scope: AgentScope; approvalId?: string };
  'agent.activity': { agentId: string; activity: AgentActivity; taskId?: string };
  'project.created': { project: Project };
  'task.created': { task: Omit<Task, 'evidence' | 'progress' | 'status'> & { status?: TaskStatus } };
  'task.assigned': { taskId: string; assignee?: string; reviewer?: string };
  'task.moved': { taskId: string; from: TaskStatus; to: TaskStatus; reason?: string };
  'task.progress': { taskId: string; progress: number };
  'task.commented': { taskId: string; comment: Comment };
  'task.dependencies_set': { taskId: string; dependsOn: string[] };
  /** Priority and deadline changes. due: null clears the deadline. */
  'task.updated': { taskId: string; priority?: Priority; due?: string | null };
  'evidence.added': { taskId: string; evidence: Evidence };
  'artifact.handoff': { taskId: string; from: string; to: string; artifact: string };
  'approval.requested': { approval: Omit<Approval, 'status' | 'resolvedAt' | 'note'> };
  'approval.resolved': { approvalId: string; decision: 'approved' | 'rejected'; note?: string };
  'message.sent': { message: Message };
  'usage.recorded': { agentId: string; requests: number; durationMs: number; tokens: number | null; costUsd: number; projectId?: string };
  /** The watchdog saw an agent with work stop showing signs of life, or come back. */
  'agent.health': { agentId: string; status: 'stalled' | 'recovered'; reason: string };
  /** The Founder backed up the journal and settings to a local file. */
  'backup.created': { file: string; events: number; sha256: string };
  'system.paused': { reason?: string };
  'system.resumed': Record<string, never>;
  /** Append-only correction: re-attributes earlier events without editing them. */
  'journal.annotated': { seqs: number[]; attributedTo: Actor; note: string };
  /** The Founder connects, previews or revokes a read-only knowledge source (vault). */
  'knowledge.access': { sourceId: string; sourceName: string; access: 'none' | 'preview' | 'read' };
  /** The Founder connects or revokes a GitHub repository (read-only). Only the name is journaled, never repository content. */
  'github.repo_access': { repo: string; access: 'none' | 'read' };
  /** The system started an approved live AI session. Only ever with an approved, unused approval. */
  'live.session_started': { session: Omit<LiveSession, 'status' | 'finishedAt' | 'exitCode' | 'durationMs' | 'reason' | 'usageAfter'> };
  /** The system observed a live session end (normally, failed, timed out, stopped by the Founder or Pause All, or stopped on an alert). */
  'live.session_finished': { sessionId: string; outcome: LiveOutcome; exitCode: number | null; durationMs: number; reason: string; usageAfter: UsageReading };
}

export type EventType = keyof EventPayloads;

export type EventDraft = {
  [K in EventType]: { type: K; source: Source; actor: Actor; payload: EventPayloads[K] };
}[EventType];

export type JournalEvent = EventDraft & { seq: number; id: string; ts: string };

export type EventOf<K extends EventType> = Extract<JournalEvent, { type: K }>;

// ---------------------------------------------------------------- state

export interface AgentPresence {
  activity: AgentActivity;
  taskId?: string;
  since: string;
}

export interface State {
  seq: number;
  agents: Record<string, Agent>;
  agentOrder: string[];
  presence: Record<string, AgentPresence>;
  projects: Record<string, Project>;
  projectOrder: string[];
  tasks: Record<string, Task>;
  taskOrder: string[];
  approvals: Record<string, Approval>;
  approvalOrder: string[];
  messages: Message[];
  usage: Record<string, Usage>;
  /** The same usage, by project (only events that name a project). */
  usageByProject: Record<string, Usage>;
  /** Founder-set permissions by agent id. Missing = the default scope (see scopeOf). */
  scopes: Record<string, AgentScope>;
  paused: boolean;
  pausedAt?: string;
  resumedAt?: string;
  /** Time of each agent's latest journaled action. */
  lastSeen: Record<string, string>;
  /** Agents the watchdog found stalled, with when and why. */
  stalled: Record<string, { since: string; reason: string }>;
  /** Initial ceiling is $0; only approved spending approvals raise it. */
  baseSpendCeilingUsd: number;
  spentUsd: number;
  /** Corrections from journal.annotated, keyed by the corrected event's seq. */
  annotations: Record<number, { attributedTo: Actor; note: string; bySeq: number }>;
  /** Founder decisions about knowledge sources, by source id (latest wins). */
  knowledgeAccess: Record<string, { access: 'none' | 'preview' | 'read'; at: string; by: Actor }>;
  /** Founder decisions about GitHub repositories, by owner/name (latest wins). Missing = not connected. */
  repoAccess: Record<string, { access: 'none' | 'read'; at: string; by: Actor }>;
  /** Live AI sessions, by id, in start order. */
  liveSessions: Record<string, LiveSession>;
  liveSessionOrder: string[];
}
