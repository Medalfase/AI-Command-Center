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
  | { type: 'set_agent_scope'; agentId: string; scope: AgentScope }
  | { type: 'set_knowledge_access'; sourceId: string; access: 'none' | 'preview' | 'read' };
