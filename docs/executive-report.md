# Executive report: AI Command Center

**For:** Executive Director (ChatGPT) and the Founder · **From:** Claude, Chief Developer · **Date:** 2026-12-10 (updated)
**Milestone:** M0 (Phase 0 audit) + M1 (Phase 1 vertical slice) + accessibility and provider-research follow-ups · **Branch:** `phase-0-1-foundation` (not merged)

## Summary

A working, local-only prototype exists. It shows a simulated team of four agents moving real tasks through a real state machine, with every change written to an append-only journal.

The Founder can:
- approve or reject work
- drag tasks on a Kanban board
- search the full history
- stop everything with Pause All

Nothing is connected to any AI provider, nothing ran unattended outside this Mac, and **$0 was spent**.

## Evidence labels used in this report

- **VERIFIED:** an automatic check ran and passed, and its output is quoted.
- **SIMULATED:** behavior of the demo engine, not real AI work.
- **DOCUMENTED ONLY:** written down but not checked.
- **UNTESTED:** not run.

## What is done and working

| Item | State | Evidence |
|---|---|---|
| ADR 0001 (architecture), milestone plan | Done | DOCUMENTED ONLY |
| Provider capability matrix, researched from official public docs (18 cited URLs, checked 2026-12-10, no sign-ins) | Done | DOCUMENTED ONLY. A second independent pass re-read the five key pages and confirmed them, with wording nuances noted. Anything unconfirmed stays UNKNOWN / TO VERIFY. |
| Append-only SQLite journal; state rebuilt by replay | Working | **VERIFIED** by tests. Also seen live: after a server restart the log reported `902 events (replayed)`. |
| Task state machine (7 states, Blocked distinct, illegal moves refused with a reason) | Working | **VERIFIED** by tests |
| Approvals as first-class records. Only the Founder can resolve them. Gated tasks cannot complete without approval. | Working | **VERIFIED** by tests. Approve and Reject-with-note were also clicked in the running UI. |
| VERIFIED evidence only from an automatic, passing, system-observed check | Enforced | **VERIFIED** by tests |
| $0 spending ceiling: billed usage refused until a spending approval exists | Enforced | **VERIFIED** by tests. No billed integration exists yet. |
| Pause All halts the engine, survives restart, Founder keeps control | Working | **VERIFIED** by tests and on the running server: the journal stayed at seq 903 for 7 s while paused, then advanced after Resume. |
| Data-driven agent registry (4 agents, not hardcoded to 3) | Working | **VERIFIED** by tests |
| Simulation engine (plan → assign → work → hand-off → review → approval) | Working | SIMULATED. All its events are marked `source: "simulated"`. |
| UI: Mission Control, Kanban (drag and drop), Inbox, History, themes, professional mode, phone layout | Working | Checked by me in a browser, with screenshots in `docs/screenshots/`. Drag and drop and approve/reject were exercised by clicking. |
| Reduced-motion support | Working | **VERIFIED** by `npm run check:ui`. With `prefers-reduced-motion: reduce` emulated in headless Chrome, running animations dropped to 0 (24 without it). |
| Keyboard-only use | Working | **VERIFIED** by `npm run check:ui`, 13/13 checks: skip link first, every screen reachable, Pause All reachable, open a card and move it without drag and drop, Escape returns focus to the card, approve in the Inbox, search History, visible focus ring. |
| Automated accessibility (axe-core 4.14) | Working | **VERIFIED**: 0 violations of any severity on Mission Control, Board, Inbox and History, in both dark and light themes. It found 4 issue types (light-theme contrast, missing ARIA role, unfocusable scroll region, heading order), all fixed. Full results in `docs/evidence/ui-checks.json`. |
| Phase 0 audit of Music Central Intelligence ([doc](music-central-intelligence-audit.md)) | Done | VERIFIED for what was read at commit c89da0c. The recommendations are PROPOSAL. Nothing was written to that repository. Added at the Founder's request. |
| Test actions never recorded as the Founder | Working | **VERIFIED** by 4 new tests and by `npm run check:ui`. The UI check now builds the app and runs its own server on a throwaway journal in a temp folder. That server records every command as `automated-check`, never as the Founder. The last run wrote 7 `automated-check` events and 0 Founder events. History and the activity stream label these AUTOMATED CHECK. |
| Screen-reader use (VoiceOver) | Not run | **UNTESTED.** axe covers labels and roles, but no one has listened with a screen reader. The task drawer was not separately axe-scanned. |
| PWA install on a phone | Manifest present | **UNTESTED.** Not installed on a device, and the server is localhost-only on purpose. |

## Tests

Command `npm test` (Node built-in test runner) last result: **29 passed, 0 failed**. They cover:

- state machine transitions and atomic batches
- journal persistence and replay after restart
- append-only enforcement in SQLite
- approval gating, Founder-only approvals, rejection flow
- VERIFIED rules and the $0 ceiling
- Pause All (engine halt, store refusal, persistence across restart, resume)
- agent disable
- HTTP/SSE API smoke test

`npm run typecheck` and `npm run build` also pass.

Command `npm run check:ui` (local headless Chrome plus axe-core, needs `npm run dev`), last result: **all passed**.
- reduced motion: 0 running animations
- keyboard: 13/13
- axe: 0 violations across 8 screen/theme combinations

The check runs on its own throwaway journal (deleted afterwards) and never touches the demo.

**Correction (honesty fix).** Before this change, some test actions were written to the local demo journal as if the Founder made them:
- 8 by Claude testing by hand: a drag, Pause/Resume through the API, one approve, one reject
- 18 by the first runs of the UI check script

The journal is append-only, so nothing was edited or deleted. Two correction events (`journal.annotated`, #3614 and #3615) were appended. They re-attribute those 26 events to `automated-check`, and History now shows them as TEST · CORRECTED. As far as the journal shows, the Founder has not yet acted in the demo.

## Costs

- **$0.** No paid services, accounts, API keys or cloud resources.
- Dependencies are open source: 121 npm packages (112 MIT, 5 ISC, 2 Apache-2.0, 1 BSD-3-Clause, 1 CC-BY-4.0 browser data). Runtime dependencies are only React and React DOM.
- npm 11 blocked esbuild's install script by default. Vite still works without it.
- Accessibility checks use the Chrome already installed and axe-core (MPL-2.0, dev-only). No browser download.

## Risks and open issues

1. **A $0 live pilot looks possible but is not confirmed** (weakness W1). From official docs, as a proposal:
   - **Google (Antigravity CLI):** the clearest. Its terms explicitly permit headless use from another harness. This depends on the Founder's Gemini tier being a personal (non-Workspace) plan.
   - **Claude Code (`claude -p`):** possible, but Anthropic's Consumer Terms and the "ordinary use" wording are ambiguous for a personal orchestrator.
   - **OpenAI (Codex):** least clear. OpenAI steers automation to paid API keys.
   - Details and sources are in the capability matrix.
   - A safety trap to design for: an API key in the environment silently switches Claude Code to paid API billing.
2. **The phone companion needs an auth design before any remote access** (W6). Today the server only listens on 127.0.0.1.
3. **Quota visibility.** Consumer plans may never report remaining quota. In that case the design keeps all unattended work off.
4. **The simulation can pile up approvals.** That is intended, because only the Founder approves, but the demo needs the Founder to click through the inbox to keep flowing.
5. **Seven Kanban columns do not fit a 1440 px screen** without horizontal scrolling. Collapsing empty columns is planned for M2.

## Next steps (within the approved free scope)

1. M2 polish:
   - agent workplace (per-agent panel, team and private chat)
   - Founder-created tasks
   - projects screen, notification preview, Usage and Operations screen
   - accessibility audit and reduced-motion check
2. Turn the "premium" bar into measurable checks (proposal in the milestone plan).
3. Phase 2 (persistent core, read-only GitHub discovery) only after the Founder says go.

## Approval requests for the Founder

1. **Review and merge** the pull request for `phase-0-1-foundation` once you've tried the demo. I will not merge it myself.
2. **Accept ADR 0001** (TypeScript + npm workspaces, local SQLite journal, Postgres and cloud deferred).
3. **Music Central Intelligence:** the read-only audit is done ([doc](music-central-intelligence-audit.md)). Is the vault checked out on this Mac, and where? May the Command Center read it locally, read-only, in Phase 2?
4. **Gemini plan:** which Google plan do you have, and is it a personal account or Workspace? This decides whether the Google pilot path applies.
5. **Phase 3 direction (later, no action now):** if you approve a live pilot when we get there, which provider first? My proposal is Google if your plan qualifies, otherwise Claude after asking Anthropic support about "ordinary use".
