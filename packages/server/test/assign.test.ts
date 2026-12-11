import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canTake } from '@acc/shared';
import { setup, runUntil } from './helpers.ts';
import { runCommand } from '../src/commands.ts';

const newTask = (extra: object = {}) => ({ type: 'create_task' as const, projectId: 'studio-site', title: 'Design the pricing page', kind: 'design' as const, priority: 'high' as const, acceptance: 'Looks right on a phone', ...extra });

test('the Founder can create a task; it is a real Founder action in the journal', () => {
  const { store } = setup();
  const before = store.journal.count();
  const r = runCommand(store, newTask());
  assert.ok(r.ok, (r as { error?: string }).error);
  const [e] = store.journal.since(before);
  assert.equal(e.type, 'task.created');
  assert.equal(e.actor, 'founder');
  assert.equal(e.source, 'live');
  const t = Object.values(store.state.tasks).find((x) => x.title === 'Design the pricing page')!;
  assert.equal(t.status, 'backlog');
  assert.equal(t.description, 'Looks right on a phone');
  assert.equal(t.requiresApproval, true);
});

test('creating a task needs a title and a real project', () => {
  const { store } = setup();
  assert.equal(runCommand(store, newTask({ title: '   ' })).ok, false);
  assert.equal(runCommand(store, newTask({ projectId: 'nope' })).ok, false);
  assert.equal(runCommand(store, newTask({ kind: 'dance' })).ok, false);
});

test('a task can be given straight to a capable agent; it goes to Planned', () => {
  const { store } = setup();
  assert.ok(runCommand(store, newTask({ assignee: 'designer' })).ok);
  const t = Object.values(store.state.tasks).find((x) => x.title === 'Design the pricing page')!;
  assert.equal(t.assignee, 'designer');
  assert.equal(t.status, 'planned');
});

test('assigning to an agent that cannot do the work is refused with a clear reason', () => {
  const { store } = setup();
  const r = runCommand(store, newTask({ assignee: 'researcher' }));
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /Gemini \(Lumen\) can’t take design work: it does research and review/);
  assert.equal(canTake(store.state, 'designer', 'design'), null);
  assert.match(canTake(store.state, 'designer', 'research')!, /Prism can’t take research work/);
});

test('assign_task works on Backlog/Planned only and moves Backlog to Planned', () => {
  const { store } = setup();
  runCommand(store, newTask());
  const t = Object.values(store.state.tasks).find((x) => x.title === 'Design the pricing page')!;
  assert.ok(runCommand(store, { type: 'assign_task', taskId: t.id, assignee: 'developer' }).ok);
  assert.equal(store.state.tasks[t.id].assignee, 'developer');
  assert.equal(store.state.tasks[t.id].status, 'planned');
  const started = Object.values(store.state.tasks).find((x) => x.status === 'in_progress');
  if (started) assert.equal(runCommand(store, { type: 'assign_task', taskId: started.id, assignee: 'developer' }).ok, false);
  assert.equal(runCommand(store, { type: 'assign_task', taskId: t.id, assignee: 'director' }).ok, false, 'ChatGPT stand-in does planning and review, not design');
});

test('a disabled agent cannot be given work', () => {
  const { store } = setup();
  runCommand(store, { type: 'set_agent_enabled', agentId: 'designer', enabled: false });
  const r = runCommand(store, newTask({ assignee: 'designer' }));
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /disabled/);
});

test('the simulation gives a Founder-assigned task to that agent, not someone else', () => {
  const { store, engine } = setup();
  assert.ok(runCommand(store, newTask({ assignee: 'designer', title: 'Prism job' })).ok);
  const t = Object.values(store.state.tasks).find((x) => x.title === 'Prism job')!;
  assert.ok(runUntil(engine, () => store.state.tasks[t.id].status !== 'planned', 3000), 'task was started');
  assert.equal(store.state.tasks[t.id].assignee, 'designer');
});

test('a test harness creating tasks is recorded as automated-check, not the Founder', () => {
  const { store } = setup();
  const before = store.journal.count();
  assert.ok(runCommand(store, newTask({ assignee: 'designer' }), 'automated-check').ok);
  assert.ok(store.journal.since(before).every((e) => e.actor === 'automated-check'));
});
