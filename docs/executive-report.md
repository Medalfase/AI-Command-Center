# Executive report: AI Command Center

**For:** Executive Director (ChatGPT) and the Founder · **From:** Claude, Chief Developer · **Date:** 2026-12-11 (updated)
**Milestone:** M0 (Phase 0 audit) + M1 (Phase 1 vertical slice) + accessibility and provider-research follow-ups + virtual office (game-style Mission Control) + Phase 2 slice: read-only Knowledge screen + Phase 2 core (permissions, task rules, backups, health, usage, workplace) + Phase 2: GitHub, read-only + Phase 3 pilot plan (proposal) · **Branches:** PRs 1 to 3 are merged into `main`. `phase-2-github-read` is open for the Founder's review. `phase-3-live-pilot-plan` (docs only, a proposal) is open after it.

## Summary

**New (Phase 3 step 2): the live Gemini adapter is built and switched OFF.** Gemini can run for real through Google's Antigravity CLI on the Founder's Gemini Pro plan, but only one approved run at a time: he writes the prompt, approves it in the Inbox, and can stop it or Pause All at any moment. Limits: 5 minutes a run, 3 a day, 5 in the pilot, $0 (paid keys removed, quota read before and after, any credit use pauses everything). Only his own text goes out; secrets, emails, phone numbers, file paths and vault links are refused. Each run's transcript is saved locally; "it ran" is VERIFIED, the answer is UNTESTED until he accepts it. **VERIFIED:** 116 tests pass (17 new, fake CLI only), typecheck and UI checks pass. **Not done, his steps:** install and sign in to the Antigravity CLI, set AI Credit Overages to Never, then I turn the switch on. Design: [ADR 0005](adr/0005-live-adapter.md).

A working, local-only prototype exists. It shows a simulated team of four agents moving real tasks through a real state machine, with every change written to an append-only journal.

The Founder can:
- approve or reject work
- drag tasks on a Kanban board
- search the full history
- stop everything with Pause All

**New (2026-12-11): Mission Control is now a game-style 2D virtual office**, at the Founder's request. Pixel-art bots walk between their desks, the planning room, the review table, the Founder's door, the help desk and the lounge. Every move comes from a journal event. The previous dashboard is still there as professional mode (one click in the top bar).

![Virtual office](screenshots/office-desktop.png)

**New (office polish, branch `phase-3-office-polish`, still simulation):** the office now looks and moves like a game.
- **Rooms:** back walls in 3/4 view, windows that show the sky at the Mac's local time, a wall clock with the real time, bookcase, sofa and lamp in the Founder's office, whiteboard and table in planning, projector screen in review, a counter and beacon at the help desk, coffee bar, couch and arcade cabinet in the lounge.
- **Bots:** they blink, their lights pulse, they kick up dust while walking and squash on arrival. A small icon over each head shows the activity from its journal presence (coding, researching, designing, planning, reviewing, waiting). Idle bots in the lounge hold a coffee.
- **Names:** every name tag shows the real AI name, the nickname, and now the role (for example "Claude (Forge), Chief Developer"), always visible. Standing spots were re-spaced so tags do not overlap.
- **Truthfulness is unchanged:** decoration never stands for agent state. Screens light up, steam rises, the help desk turns red, and stickies, cards and envelopes appear only from journal-derived state. Pause All still freezes everything, and nothing animates under reduced motion.
- **VERIFIED:** 99 tests pass, typecheck passes, `npm run check:ui` passes (keyboard, Pause All freeze, reduced motion, axe-core 0 violations in dark and light). Look and feel checked by me in screenshots: desktop dark and light, and phone. **UNTESTED:** a real phone, and more than four agents in one room.

Screenshots: `office-desktop`, `office-light-desktop`, `office-phone`, `give-a-job-desktop`, `give-a-job-phone`, `professional-mode-desktop`, `professional-mode-phone`, `kanban-desktop`, `kanban-phone`, `inbox-desktop`, `history-desktop` (all in `docs/screenshots/`).

**New (Phase 2 slice): a read-only Knowledge screen** reads the five Obsidian vaults the Founder approved, without changing them. Music Central Intelligence has its own section: projects, decision queue and executive reports, each with file, branch and commit. Each other vault lists its notes. It warns honestly when a copy is not current. Screenshots `knowledge-desktop` and `knowledge-phone` use made-up vaults only.

**New (Phase 2 core, PR 3):**
- **Settings:** per-agent permissions, which actions always need you, and backups.
- **Task rules:** evidence before completion, comments, dependencies, deadlines, and Board filters. Empty Board columns fold, so all seven fit at 1440 px.
- **Watchdog:** it notices stalled agents, and the office shows them at the help desk.
- **Usage & Operations:** $0 spent, a hard $0 ceiling, every quota UNKNOWN.
- **Workplace:** a team chat built from journaled agent messages, all SIMULATION.
- **Design notes:** [ADR 0003](adr/0003-permissions-health-backups.md).
- **Screenshots:** `settings-*`, `usage-*`, `workplace-*`, `task-drawer-desktop`, `kanban-desktop` (from the demo's simulated data).

**New (Phase 2: GitHub, read-only):** a GitHub screen lists the repositories the GitHub sign-in on this Mac can see, as a preview. The Founder connects them one by one and can revoke any of them. Connected repositories show their real status (last commit, checks, open pull requests, open issues) on that screen and in Mission Control → Projects, marked LIVE and kept apart from the SIMULATED demo projects. The app cannot write to GitHub: it can only send GET requests to six allowlisted read endpoints, and it never handles the sign-in's token. Design notes: [ADR 0004](adr/0004-github-read-only.md). Screenshots `github-desktop`, `github-phone` and `projects-live-desktop` use made-up repositories only.

![GitHub, read-only](screenshots/github-desktop.png)

**New (Phase 3 plan, PROPOSAL): how the first live agent would work.** [docs/live-pilot-plan.md](live-pilot-plan.md) answers whether a hub where the Founder's AIs work for real can run at $0. Short answer: **yes for one agent, and Gemini is the clearest path**, using the official Antigravity CLI that comes with the Founder's personal Gemini Pro plan. Google's terms explicitly allow running it headless from another program, it keeps its own sign-in (the app holds no key or token), spending can be switched off at Google ("AI Credit Overages: Never"), and it reports remaining quota by script. The cost of $0 is privacy: Google may use and review what the agent sends, so pilot inputs are limited to non-sensitive text. Claude (Max plan) and ChatGPT (Plus) have possible routes with less clear terms and come later. The plan covers per-session approval, Pause All stopping a running session, usage read before and after each session, evidence, and the code that would be added (the simulation stays). Pricing and terms re-checked on official pages 2026-12-11. **Nothing was installed, no key created, no live session started.** Status: DOCUMENTED ONLY.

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
| Provider capability matrix, researched from official public docs (18 cited URLs, checked 2026-12-10, no sign-ins; key pages re-checked 2026-12-11) | Done | DOCUMENTED ONLY. A second independent pass re-read the five key pages and confirmed them, with wording nuances noted. Anything unconfirmed stays UNKNOWN / TO VERIFY. |
| Append-only SQLite journal; state rebuilt by replay | Working | **VERIFIED** by tests. Also seen live: after a server restart the log reported `902 events (replayed)`. |
| Task state machine (7 states, Blocked distinct, illegal moves refused with a reason) | Working | **VERIFIED** by tests |
| Approvals as first-class records. Only the Founder can resolve them. Gated tasks cannot complete without approval. | Working | **VERIFIED** by tests. Approve and Reject-with-note were also clicked in the running UI. |
| VERIFIED evidence only from an automatic, passing, system-observed check | Enforced | **VERIFIED** by tests |
| $0 spending ceiling: billed usage refused until a spending approval exists | Enforced | **VERIFIED** by tests. No billed integration exists yet. |
| Pause All halts the engine, survives restart, Founder keeps control | Working | **VERIFIED** by tests and on the running server: the journal stayed at seq 903 for 7 s while paused, then advanced after Resume. |
| Data-driven agent registry (4 agents, not hardcoded to 3) | Working | **VERIFIED** by tests |
| Simulation engine (plan → assign → work → hand-off → review → approval) | Working | SIMULATED. All its events are marked `source: "simulated"`. |
| Virtual office (default Mission Control view) | Working (first version) | **VERIFIED** where stated. Bot locations come from one pure function of journal state (`officePlacements`, in `packages/shared/src/office.ts`), and 6 tests check it: over 800 simulated steps every location is explained by the bot's journal activity and task status; bots never overlap; a new agent in the registry gets a desk and a bot with no code change; a disabled agent shows offline. `npm run check:ui` verifies one bot per agent, keyboard access to bots, rooms and the Founder's door, and that **Pause All freezes every bot** (positions unchanged over 2 s, 0 office animations running). Look and feel: checked by me in screenshots, desktop and phone, dark and light. |
| Real names first | Working | **VERIFIED** by 2 tests and `npm run check:ui`. Every place an agent is named (office name tags, bot panel, activity stream, Board, task drawer, Inbox, History) shows the real AI first and the nickname second: ChatGPT (Atlas), Claude (Forge), Gemini (Lumen). Prism has no real AI behind it and is labeled "extra agent". This comes from a `realName` field in the agent registry. The existing demo journal got the names through 3 appended `agent.registered` profile updates; nothing was edited. All agents remain SIMULATED. |
| New task, "Give a job", Assign to | Working | **VERIFIED** by 8 tests and `npm run check:ui`. The Founder can create a task (title, project, type, priority, acceptance criteria), optionally choosing who does it, from the office HUD, from a bot's panel ("Give Prism a job") or from the Board. Open tasks in Backlog or Planned get an "Assign to" control in the task drawer. Only agents whose skills fit the type of work can be chosen; the others are listed with the reason (for example "Gemini (Lumen) can't take design work: it does research and review"). The server enforces the same rule. These are real Founder actions (`source: live`). The simulation then starts the task with the agent you chose. Works by keyboard and at phone width. |
| Office art | Original | All art is drawn in code by me (SVG pixel sprites and furniture). No asset packs, nothing third-party, no imitation of an existing game. |
| UI: Mission Control, Kanban (drag and drop), Inbox, History, themes, professional mode, phone layout | Working | Checked by me in a browser, with screenshots in `docs/screenshots/`. Drag and drop and approve/reject were exercised by clicking. |
| Reduced-motion support | Working | **VERIFIED** by `npm run check:ui`. With `prefers-reduced-motion: reduce` emulated in headless Chrome, running animations dropped to 0 (15 to 40 without it, depending on what the bots are doing). Under reduced motion bots jump to their spots instead of walking. |
| Keyboard-only use | Working | **VERIFIED** by `npm run check:ui`, 47/47 checks as of PR 3 (23 at PR 1): skip link first, every screen reachable, Pause All reachable, every office bot, room and the Founder's door reachable, name tags show real names first, Pause All freezes the office, give a bot a job from its panel, Assign refuses an unfit agent with a reason and accepts a fit one, open a card and move it without drag and drop, Escape returns focus to the card, approve in the Inbox, search History, visible focus ring. |
| Automated accessibility (axe-core 4.14) | Working | **VERIFIED**: 0 violations of any severity on the virtual office, professional mode, Board, Inbox and History, and, since Phase 2, Knowledge, Workplace, Usage and Settings, in both dark and light themes (18 combinations as of PR 3). The office first had 2 issue types (button names not matching visible text, heading order), both fixed. It found 4 issue types (light-theme contrast, missing ARIA role, unfocusable scroll region, heading order), all fixed. Full results in `docs/evidence/ui-checks.json`. |
| Phase 0 audit of Music Central Intelligence ([doc](music-central-intelligence-audit.md)) | Done | VERIFIED for what was read at commit c89da0c. The recommendations are PROPOSAL. Nothing was written to that repository. Added at the Founder's request. |
| Test actions never recorded as the Founder | Working | **VERIFIED** by 4 new tests and by `npm run check:ui`. The UI check now builds the app and runs its own server on a throwaway journal in a temp folder. That server records every command as `automated-check`, never as the Founder. The last run wrote 7 `automated-check` events and 0 Founder events. History and the activity stream label these AUTOMATED CHECK. |
| Knowledge screen: 5 vaults, read-only ([ADR 0002](adr/0002-knowledge-sources.md)) | Working | **VERIFIED** by 18 tests on made-up vaults and by `npm run check:ui`: each vault is its own panel, Music Central first; nothing outside the allowed files is read (no `.git`, `.obsidian`, `node_modules`, `var/`, symlinks, code, secret-named files); vault files and `.git` are byte-for-byte unchanged after a read; a nested vault is listed once; a note with a secret-like value stops its whole vault; Revoke and Connect work by keyboard, are journaled, and revoking deletes the local index; axe 0 violations, dark and light. |
| Knowledge on the real vaults | Read | Counts only. Music Central Intelligence: 11 projects, 3 executive reports, no `founder/DECISION_QUEUE.md` in this copy (shown as missing). Vault (Desktop): 48 notes. GitHub folder: 0 notes of its own (only the nested Auto-Mixing vault, listed separately). Music Transcriber: 22 notes. **Auto-Mixing Co-Pilot: stopped**, because 1 note has number runs shaped like payment card numbers. Nothing from it is shown or indexed; it needs a Founder look. The index is cached only in the git-ignored `data/` folder. |
| Live pilot plan ([doc](live-pilot-plan.md)) | Proposal | DOCUMENTED ONLY. Prices and terms from 16 official pages read 2026-12-11; anything unconfirmed is TO VERIFY. Nothing was installed or run. |
| GitHub, read-only ([ADR 0004](adr/0004-github-read-only.md)) | Working | **VERIFIED** by 8 tests on made-up repositories and by `npm run check:ui` (99 tests in all; 51/51 UI checks; axe 0 violations on 20 screen and theme combinations). Every call is `gh api --method GET` on an allowlisted path with no body or extra flag; 20 write or off-list attempts are refused before `gh` starts; the source has no other method and never asks for the token. The list opens no repository. Only a listed repository can be connected; status is read for connected repositories only; revoking deletes the cached status. Only the repository name and access are journaled. An automated check is never recorded as the Founder. Secret-looking text is hidden. Connect, Revoke and reaching the screen work by keyboard. |
| GitHub on the real account | Read once, by me, outside the app | Counts only: the sign-in lists 14 repositories (12 private). To confirm the real answers parse, I read the status of this project's own repository once: last commit `ef03791` on `main`, 1 open pull request, no checks. **No repository is connected in the app; connecting is the Founder's click.** Nothing was written to GitHub by the app. |
| Freshness of the copies | Warned | Music Central: on branch `ccr-5504c5a0-y443uk` at 217baaf (2026-12-05 local), not `main`; `main` is 24 commits ahead as of the last fetch (2026-12-10); 4 uncommitted changes. Music Transcriber: also on a side branch, with warnings shown. I did not update any copy. |
| Permissions (Settings) | Working | **VERIFIED** by 7 tests and `npm run check:ui`. Each agent's allowed work, projects and vaults are editable by keyboard and journaled as the Founder's action. Assign to, the simulation and the server enforce the same rule and refuse with a reason. A permission can never exceed what the agent is able to do. Agents cannot change permissions, create projects or spend; they can only request a typed approval. Approving a permission request applies exactly what it asked for. |
| Evidence, dependencies, comments, deadlines | Working | **VERIFIED** by 6 tests and `npm run check:ui`. No task reaches Completed without an evidence record, plus your approval where required. You can add DOCUMENTED ONLY or UNTESTED evidence; VERIFIED still comes only from a passing automatic check. A task that waits on unfinished tasks cannot start, says why on its card, and loops are refused. The Board filters by priority, assignee, waiting, due soon and gated, and its search also covers comments. |
| Backup and restore | Working | **VERIFIED** by 3 tests and `npm run check:ui`. "Back up now" writes the journal and settings, with a checksum, to `data/backups/` and journals that it did. `npm run restore` builds a new database only, refuses a damaged file, and the restored state equals the original. Restoring onto your real data has not been done (by design it never overwrites). |
| Stall detection and honest health | Working | **VERIFIED** by 4 tests and `npm run check:ui`: a quiet agent was flagged by the watchdog and seen greyed out at the help desk. States are ACTIVE, WAITING, STALLED, PAUSED, DISCONNECTED and UNKNOWN. A pause or a restart is not counted as a stall. |
| Usage & Operations | Working | **VERIFIED** by 4 tests and `npm run check:ui`: $0.00 spent, a $0.00 ceiling that refuses any billed use from anyone, UNKNOWN quota for all 4 agents, and journal counts by type and by who wrote them. Usage by project counts only events recorded since this version. |
| Backpressure on approvals | Working | **VERIFIED** by 4 tests and `npm run check:ui`. When 5 approval requests are open (`ACC_APPROVAL_CAP`), simulated agents stop starting new work and stop adding requests. They wait in the lounge marked "waiting for the Founder", the office shows a banner, and work resumes as you decide. Nothing is approved or rejected automatically. The Inbox groups requests by project and type. "Reject all simulated requests" needs two clicks, touches simulated requests only, and records each rejection as your decision. The existing demo backlog (154) was left for you. |
| Workplace (team chat) | Working | **VERIFIED** by a test and `npm run check:ui`: it shows only journaled agent messages, each labeled SIMULATION, per agent or for the team, by keyboard. |
| Office on a real phone, touch panning | Not run | **UNTESTED** on a device. Checked only in a 390 px emulated phone screenshot: the HUD fits, the scene pans sideways, and a "Who's where" list under it gives the same information as text. |
| Screen-reader use (VoiceOver) | Not run | **UNTESTED.** axe covers labels and roles, but no one has listened with a screen reader. The task drawer was not separately axe-scanned. |
| PWA install on a phone | Manifest present | **UNTESTED.** Not installed on a device, and the server is localhost-only on purpose. |

## Tests

Command `npm test` (Node built-in test runner) last result: **91 passed, 0 failed**. They cover:

- Phase 2 core (24): permissions and risky classes, evidence and dependency rules, backup/restore identity, watchdog and health states, the $0 ceiling, usage totals

- knowledge sources (18): allowed files only, read-only snapshots, freshness warnings, secret stop, nested vaults, connect/preview/revoke journaled, local index removed on revoke

- state machine transitions and atomic batches
- journal persistence and replay after restart
- append-only enforcement in SQLite
- approval gating, Founder-only approvals, rejection flow
- VERIFIED rules and the $0 ceiling
- Pause All (engine halt, store refusal, persistence across restart, resume)
- agent disable
- HTTP/SSE API smoke test
- virtual office placement (6 tests, listed above)
- real names first, and the profile update for older journals (2)
- New task / Assign to: capability rules, reasons, Founder attribution, the simulation honoring your choice (8)

`npm run typecheck` and `npm run build` also pass.

Command `npm run check:ui` (local headless Chrome plus axe-core, needs `npm run dev`), last result: **all passed**.
- reduced motion: 0 running animations
- keyboard: 23/23
- axe: 0 violations across 10 screen/theme combinations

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

1. **A $0 live agent looks possible; not yet tried** (weakness W1). Re-checked 2026-12-11 on official pages, details in the [pilot plan](live-pilot-plan.md):
   - **Google (Antigravity CLI on Gemini Pro):** the clearest. Its terms permit headless use from another harness. $0 if overages are set to Never. Prompts may be used and reviewed by Google unless the Founder opts out.
   - **Gemini API free tier:** possible fallback, but it needs an API key the app must hold, free content is used for training with human review, and two free models become paid after 2026-12-31.
   - **Claude Code (`claude -p`) on Max:** draws on plan limits. Anthropic now says plan limits assume "ordinary, individual usage of Claude Code and the Agent SDK", but product builders should use API keys: still a judgment call. Max also includes $100/month of API credits for `claude -p` with a key; overrun behavior is TO VERIFY.
   - **OpenAI (Codex on Plus):** least clear. OpenAI recommends API keys for automation.
   - Safety traps designed for: an API key in the environment switches Claude Code to paid billing; `--bare` mode ignores the plan sign-in.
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

## Founder answers received (2026-12-11)

- **Gemini:** Gemini Pro on a personal Google account. This is the plan type the Google pilot path needs (still to be confirmed against Google's terms when Phase 3 starts).
- **Music Central Intelligence:** kept in Obsidian; the Command Center may read the vaults (read-only). Location found without opening any note: `~/Projects/Music-Central-Intel`, a git checkout on branch `ccr-5504c5a0-y443uk`, last commit `217baaf` (2026-12-06), 4 uncommitted local changes left untouched. Obsidian also knows 4 other vaults (`~/Desktop/Vault`, `~/Documents/GitHub`, `~/Documents/GitHub/Auto-Mixing-Co-Pilot`, `~/Projects/Music-Transcriber`). No integration is built yet; that is Phase 2.
- **Design:** wants a video-game look, "a virtual 2D office with AI bots moving around", to refine later. Done as a first version (above).

## Merged (2026-12-11)

The Founder approved merging PRs 1, 2 and 3 into `main`, in order. They were merged with regular merge commits:
- PR 1: `d9ea201`
- PR 2: `0b18197`
- PR 3: `ef03791`

That accepts ADR 0001, 0002 and 0003 as the current design. `npm test` on `main` gave 91 passed, 0 failed. The demo now runs from `main` with the existing local data folder.

## Approval requests for the Founder

1. **Try the virtual office and "Give a job"** (`npm run dev`, then http://localhost:5173) and say what to change. It is a first version.
2. ~~Review and merge PR 1~~ Done (merged 2026-12-11).
3. ~~Accept ADR 0001~~ Accepted with the merge.
4. **Phase 2 slice:** PR 2 merged; ADR 0002 accepted. Answered: all five vaults, read-only.
   - **Auto-Mixing Co-Pilot is stopped:** the note `docs/rnd/M1-RnD-Report.md` has number runs that look like card numbers. Please check it in Obsidian. If it is harmless, say so and I will add a narrow, documented exception for that note.
   - **Old copy:** your Music Central copy is 24 commits behind `main`. Updating it is your call; I will not pull or check out.
5. **Phase 2 core:** PR 3 merged; ADR 0003 accepted. Try Settings, Workplace and Usage in the demo.
   - The demo has 154 simulated approval requests waiting from before the cap existed. They are harmless. New ones stop at 5. You can clear them with "Reject all simulated requests" in the Inbox (your click), or leave them.
6. **GitHub, read-only:** review the pull request for `phase-2-github-read` and accept ADR 0004. Then open GitHub in the demo and connect the repositories you want to see in Projects.
7. **Phase 3, first live agent:** read [the pilot plan](live-pilot-plan.md) and approve it, change it, or pick another option. If approved, I build the live adapter against a fake CLI only (no install, no live call) and bring it as a PR. Installing and signing in to the Antigravity CLI, setting overages to Never, the training opt-out, and approving each session stay yours.
