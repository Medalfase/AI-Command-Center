// Where each agent stands in the virtual office. This is a pure function of the
// journal-derived state: no timers, no randomness, no decoration. If the office
// shows a bot somewhere, a journal event put it there (see officePlacement()).
import type { State } from './types.ts';
import { openApprovals, waitingForFounder } from './machine.ts';

export type OfficeZone =
  | 'desk'     // working on its own task (coding, researching, designing)
  | 'meeting'  // planning: breaking work down and handing it out
  | 'review'   // reviewing, or waiting at the review table with its finished work
  | 'door'     // delivering an approval request to the Founder's door
  | 'blocked'  // stuck on a blocked task
  | 'lounge'   // no work assigned
  | 'offline'; // disabled in the registry

export interface OfficePlacement {
  zone: OfficeZone;
  /** Index among the agents in the same zone (agent order), so bots never overlap. */
  slot: number;
  taskId?: string;
  /** Carrying a task card (to the review table or the Founder's door). */
  carrying: boolean;
  /** Plain-language reason, shown in the bot's panel. */
  reason: string;
  /** The watchdog found it stalled. */
  stalled?: boolean;
  /** Idle because the Founder's inbox is full (backpressure). */
  waitingForFounder?: boolean;
}

export const ZONE_LABEL: Record<OfficeZone, string> = {
  desk: 'At their desk', meeting: 'Planning room', review: 'Review table', door: "Founder's door",
  blocked: 'Help desk (blocked or stalled)', lounge: 'Lounge', offline: 'Offline',
};

function zoneFor(state: State, agentId: string, cap?: number): Omit<OfficePlacement, 'slot'> {
  const agent = state.agents[agentId];
  if (!agent?.enabled) return { zone: 'offline', carrying: false, reason: 'Disabled in the agent registry.' };
  const stall = state.stalled?.[agentId];
  if (stall) {
    const work = state.taskOrder.map((id) => state.tasks[id]).find((t) => t.assignee === agentId && t.status === 'in_progress');
    return { zone: 'blocked', taskId: work?.id, carrying: false, stalled: true, reason: `Stalled: ${stall.reason}. The watchdog sent it to the help desk.` };
  }
  const p = state.presence[agentId];
  const task = p?.taskId ? state.tasks[p.taskId] : undefined;
  const taskId = task?.id;
  switch (p?.activity ?? 'idle') {
    case 'idle':
      if (waitingForFounder(state, cap)) return { zone: 'lounge', carrying: false, waitingForFounder: true, reason: `Waiting for the Founder: ${openApprovals(state)} approval requests are open, so no new work starts until some are decided.` };
      return { zone: 'lounge', carrying: false, reason: 'No assigned work right now.' };
    case 'blocked':
      return { zone: 'blocked', taskId, carrying: false, reason: task?.blockedReason ? `Blocked: ${task.blockedReason}` : 'Blocked.' };
    case 'planning':
      return { zone: 'meeting', taskId, carrying: false, reason: 'Planning and assigning work.' };
    case 'reviewing':
      if (task?.status === 'awaiting_approval') return { zone: 'door', taskId, carrying: true, reason: 'Review passed; delivered an approval request to the Founder.' };
      return { zone: 'review', taskId, carrying: false, reason: 'Reviewing finished work.' };
    case 'waiting':
      if (task?.status === 'in_review') return { zone: 'review', taskId, carrying: true, reason: 'Brought the finished work to the review table and is waiting for review.' };
      return { zone: 'desk', taskId, carrying: false, reason: 'Waiting.' };
    default:
      return { zone: 'desk', taskId, carrying: false, reason: 'Working on the assigned task.' };
  }
}

/** Placement for every registered agent, in registry order. */
export function officePlacements(state: State, opts: { approvalCap?: number } = {}): Record<string, OfficePlacement> {
  const out: Record<string, OfficePlacement> = {};
  const counts: Partial<Record<OfficeZone, number>> = {};
  for (const id of state.agentOrder) {
    const z = zoneFor(state, id, opts.approvalCap);
    // Desks and offline agents use their own desk, so their slot is their registry index.
    const slot = z.zone === 'desk' || z.zone === 'offline' ? state.agentOrder.indexOf(id) : (counts[z.zone] ?? 0);
    counts[z.zone] = (counts[z.zone] ?? 0) + 1;
    out[id] = { ...z, slot };
  }
  return out;
}
