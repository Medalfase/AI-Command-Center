# ADR 0001 — Phase 0/1 architecture

- **Status:** Accepted (Founder, 2026-12-11, by merging PRs 1–3) for Phase 0–1 (local, simulation only). Revisit at the Phase 2 and Phase 3 gates.
- **Date:** 2026-12-10
- **Decider:** Founder (final authority). Proposed by Claude (Chief Developer) after a Council review.
- **Scope:** Local development on the Founder's Mac. No paid services, no deployments, no AI provider accounts, no live or background AI sessions.

## Context

The Executive Requirements (docs/AI-Command-Center-Executive-Requirements-2026-12-10.md) ask for:

1. A premium, animated dashboard for macOS with a phone companion.
2. A trustworthy state machine where simulated activity is never confused with real activity.
3. Founder approvals for anything consequential.
4. A $0 spending ceiling.
5. An adapter model that can grow past three agents.

Phase 1 must deliver a polished, interactive **simulation** before any live integration exists.

## Decision (Option A)

One TypeScript repository using **npm workspaces**:

| Package | Role |
|---|---|
| `packages/shared` | Typed domain model: events, tasks, agents, approvals, evidence, usage. One pure **reducer** projects the journal into state, and one **transition table** defines legal task moves. The server and client both use the same code. |
| `packages/server` | Small Node HTTP server (no framework). Holds the **SQLite append-only event journal**, the command handlers (Founder actions → validated events), the **simulation engine**, and Server-Sent Events for live updates. |
| `packages/client` | Vite + React single-page app. Dark-first, responsive desktop and phone layouts, PWA-ready (manifest + offline-friendly shell). It renders state projected from journal events. |

### Why this shape

- **One language, one domain model.** The reducer that builds state on the server is the same one the browser runs on streamed events. Client and server therefore cannot disagree about what a task's state means.
- **Runs at $0 with almost no dependencies.**
  - Node 26 provides `node:sqlite` (checked on this Mac: it works without flags) and native TypeScript type stripping. The server runs `.ts` with no build step and no native compile.
  - Runtime dependencies are only React and React DOM. The dev dependencies are Vite, its React plugin, and TypeScript, all MIT-licensed.
- **Cloud-ready without cloud now.** A browser UI served by a separate backend process can later be hosted elsewhere unchanged (Phase 4), and the phone can use it as a PWA.

### Alternatives not chosen now

- **SwiftUI native app:** the best Mac feel, but it does nothing for the phone (Android/PWA), duplicates the domain model, and slows iteration. Reconsider as an optional shell later.
- **Electron:** heavy (~150 MB), and adds packaging and update concerns before there is anything to package. A browser tab or an installed PWA gives the same experience for Phase 1.
- **Tauri:** lighter than Electron but needs a Rust toolchain and native build steps. The value of a native shell is low until notifications or system integration are approved (Phase 4).

## Event-journal model

- The **single source of truth** is an append-only `events` table: `seq INTEGER PRIMARY KEY, id, ts, type, source, actor, payload JSON`. Nothing is updated or deleted.
- Current state = `events.reduce(reducer, initialState)`. On server start, the journal is replayed, so **state survives a restart**.
- Every event carries `source: "simulated" | "live"`. The simulation engine emits exactly the same typed events a live adapter will emit, and only `source` differs. The UI labels every simulated item and shows a persistent SIMULATION badge while any simulated agent is enabled.
- Founder actions are **commands**. They are validated against current state, for example a move is rejected if it breaks the transition table or skips an approval. Only a valid command becomes an event, and rejected commands return a reason.
- History is a search over the journal itself: the audit trail and the state come from the same rows.

## Task state machine

States: `backlog → planned → in_progress → in_review → awaiting_approval → completed`, plus a distinct `blocked` state reachable from planned, in progress and in review. The transition table lives in `packages/shared/src/machine.ts`. These rules are enforced in code:

- A task that `requiresApproval` cannot reach `completed` without a matching **approved** approval record.
- Agents (simulated or live) can never approve. Only the actor `founder` can resolve an approval. The one exception is `automated-check`: a test harness that runs only on its own throwaway journal and is always shown as a test, never as the Founder.
- Mistakes in the journal are never edited. A `journal.annotated` event is appended that re-attributes earlier events, and the UI shows the corrected attribution.

## Approvals are first-class records

An approval is its own entity (`approval.requested` → `approval.resolved`) with:

- what is requested (kind: `task_completion`, `spending`, `permission`, `deployment`, `background_session`, …)
- the linked task or project
- a plain-language rationale and the requesting agent
- the Founder's decision and timestamp

The Kanban column "Awaiting Founder Approval" is a *view* of tasks with an open approval. It is not the record itself. The same records will gate spending, background sessions and deployments in later phases.

## Evidence labels

Each piece of evidence attached to a task carries one label: `VERIFIED`, `SIMULATED`, `DOCUMENTED ONLY` or `UNTESTED`.

- **VERIFIED may only be set by an automatic proof** (a test run or check whose result the system observed itself, with an artifact pointer). Neither agents nor the Founder can type it in. In Phase 1 nothing is VERIFIED, because there are no live checks.
- Simulated work produces `SIMULATED` evidence.
- An agent's claim without a check is `UNTESTED`. A written-down but unchecked fact is `DOCUMENTED ONLY`.

## Usage and cost firewall (local tracker)

- Every agent action records observed usage: request count, duration, tokens *if reported*, and cost *only if billed*.
- Quotas use the type `{ kind: "reported", value } | { kind: "unknown" }`. Consumer subscription quotas are **UNKNOWN** unless a provider officially reports them, and the UI shows UNKNOWN prominently.
- A global **$0 paid-spending ceiling** is part of state. Any action with a non-zero estimated cost is refused unless an approved `spending` approval covers it. Simulated agents cost $0 by definition.
- **Pause All** is a journal event. The engine checks it before every step and stops its timer, so nothing runs while paused, and the pause survives a restart.

## Presentation: the virtual office (added 2026-12-11)

At the Founder's request, Mission Control's default view is a top-down 2D office with pixel-art bots (original art drawn in code). The rules that keep it honest:

- **Placement is a pure function of journal state** (`officePlacements()` in `packages/shared/src/office.ts`): idle → lounge, planning → planning room, coding/researching/designing → own desk, reviewing → review table (or the Founder's door once the review produced an approval request), waiting with work in review → review table carrying the card, blocked → help desk, disabled → dimmed at its desk. No timers or randomness decide where a bot is.
- **Speech bubbles are `message.sent` events** from the last few seconds. Desk screens light up only for an agent working at its desk; the help-desk beacon only when a task is blocked; envelopes by the door, stickies on the whiteboard and cards on the review table are counts of real records.
- **Pause All freezes the scene** where it was, mid-walk included. Under reduced motion bots jump instead of walking.
- **Data-driven:** desks are laid out from the agent registry; a new agent gets a desk and a bot.
- The previous dashboard stays as **professional mode**, the quiet mode the requirements ask for.
- **Names:** the registry carries `realName` (the real AI an agent stands in for). The UI always shows it first, nickname second. Registry changes reach existing journals as appended `agent.registered` events, never edits.
- **Founder assignment:** `canTake(state, agent, kind)` in `machine.ts` is the one rule for who can take which work. The UI uses it to explain refusals, and the validator enforces it on every `task.assigned` event. The simulation starts a Founder-assigned task only with the chosen agent.

Evidence: placement rules VERIFIED by 6 tests; keyboard, freeze and axe VERIFIED by `npm run check:ui`; look and feel checked in screenshots only.

## Deferred on purpose

- **Leases, heartbeats, multiple workers, retries with backoff:** Phase 3, when there is real external work to lease. Phase 1 has one in-process engine.
- **PostgreSQL:** only once cloud hosting is approved (Phase 4). The journal schema is plain SQL and portable.
- **Auth for remote/phone access:** the server binds to `127.0.0.1` only. Remote access needs an auth design and Founder approval first (see the milestone plan).
- **GitHub / Obsidian / Music Central integrations:** Phase 2, read-only discovery first, each connection approved by the Founder.

## Consequences

- Fast iteration and a single domain model. Very small dependency and supply-chain surface.
- Requires Node ≥ 23.6 for type stripping and `node:sqlite` (this Mac has 26.13.1).
- The UI is a browser app, not a native Mac app. A native shell stays an option.
