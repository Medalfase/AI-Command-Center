# AI Command Center

A Founder-controlled dashboard for a team of AI agents. **Phase 1 is a local simulation**: no AI provider is connected, nothing costs money, and every agent action is labeled SIMULATED.

![Virtual office](docs/screenshots/office-desktop.png)

## Run it

Needs Node 23.6 or newer (built-in `node:sqlite` and TypeScript type stripping). Tested with Node 26.13.

```bash
npm install
```

```bash
npm run dev
```

Open http://127.0.0.1:5173. The API runs on http://127.0.0.1:8787, bound to localhost only.

```bash
npm test
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run typecheck` | Type-checks client and server |
| `npm run build` | Production build of the client into `packages/client/dist` (the server serves it if present) |
| `npm run check:ui` | Reduced-motion, keyboard-only and axe accessibility checks in your local headless Chrome. It builds the app and runs its own server on a throwaway journal, recording its actions as `automated-check`, never as you. Writes `docs/evidence/ui-checks.json`. |
| `npm run screenshots` | With `npm run dev` running, captures `docs/screenshots/` using your local Chrome (`CHROME_PATH` to override) |

State lives in `data/journal.db` (git-ignored). Delete that file to start a fresh simulation.

## What's in the slice

- **Mission Control:** the at-a-glance strip (active, blocked, needs you, completed), the agent floor with animated bots whose poses come only from journal events, activity stream, approvals, usage (quotas UNKNOWN, $0 ceiling), projects and queue.
- **Board:** Backlog → Planned → In Progress → In Review → Awaiting Founder Approval → Completed, plus a distinct Blocked column. Drag and drop, or open a card to move it. Illegal moves are refused with a reason.
- **Inbox:** approval records with one-click Approve, or Reject with a note.
- **History:** search across the append-only journal.
- **GitHub (read-only):** lists the repositories the `gh` sign-in on this Mac can see; you connect them one by one and their real status shows in Projects, marked LIVE. The app can only read (see [ADR 0004](docs/adr/0004-github-read-only.md)). `ACC_GITHUB=off` turns it off; `ACC_GITHUB=fixture` uses made-up repositories.
- **Pause All** stops the simulation engine and survives a restart.
- **Professional mode** (quieter list view instead of the bot floor), light and dark themes, reduced-motion support, and a phone layout with a bottom tab bar.

## How it works

See [ADR 0001](docs/adr/0001-architecture.md). In short:

- An append-only SQLite **event journal** is the single source of truth. State is a pure replay of it.
- Every write goes through one validator (state machine, approval gating, Pause All, $0 ceiling, VERIFIED-only-by-proof).
- The simulation engine emits the same typed events a live adapter will, marked `source: "simulated"`.

```
packages/shared   domain types, state machine, reducer (used by server and client)
packages/server   journal, store, simulation engine, HTTP + SSE API, tests
packages/client   Vite + React UI
docs/             requirements, ADRs, plan, capability matrix, executive report, screenshots
```

## Status and plans

- [Executive report](docs/executive-report.md): current status for review
- [Milestone plan](docs/milestone-plan.md)
- [Provider capability matrix](docs/provider-capability-matrix.md)
