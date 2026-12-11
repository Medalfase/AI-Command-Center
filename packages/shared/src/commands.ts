// Founder commands: the only way the UI changes anything. Shared so the server and client agree.
import type { AgentScope, Priority, TaskStatus, WorkKind } from './types.ts';

export type Command =
  | { type: 'move_task'; taskId: string; to: TaskStatus }
  | { type: 'resolve_approval'; approvalId: string; decision: 'approved' | 'rejected'; note?: string }
  | { type: 'pause_all'; reason?: string }
  | { type: 'resume_all' }
  | { type: 'set_agent_enabled'; agentId: string; enabled: boolean }
  | { type: 'message_team'; text: string }
  | { type: 'create_task'; projectId: string; title: string; kind: WorkKind; priority: Priority; acceptance?: string; assignee?: string }
  | { type: 'assign_task'; taskId: string; assignee: string }
  | { type: 'backup_now' }
  | { type: 'reject_simulated_approvals'; note?: string }
  | { type: 'comment_task'; taskId: string; text: string }
  | { type: 'set_dependencies'; taskId: string; dependsOn: string[] }
  | { type: 'update_task'; taskId: string; priority?: Priority; due?: string | null }
  | { type: 'add_evidence'; taskId: string; label: 'DOCUMENTED ONLY' | 'UNTESTED'; summary: string }
  | { type: 'set_agent_scope'; agentId: string; scope: AgentScope }
  | { type: 'set_knowledge_access'; sourceId: string; access: 'none' | 'preview' | 'read' }
  | { type: 'set_repo_access'; repo: string; access: 'none' | 'read' }
  /** Ask for one live AI session on a task, with the Founder's own prompt. Runs only after the Founder approves it. */
  | { type: 'request_live_session'; taskId: string; prompt: string }
  /** Stop the live session that is running now. */
  | { type: 'stop_live_session' };
