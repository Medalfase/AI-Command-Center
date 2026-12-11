# AI Command Center — Founder's Executive Requirements & Build Report
**Version:** 1.0 — Foundational directive  
**Date:** December 10, 2026  
**Status:** APPROVED FOR FREE-FIRST DESIGN AND PROTOTYPING; not authorization for paid services, unattended AI sessions, deployments, or destructive changes.  
**Repository:** Medalfase/AI-Command-Center  
**Founder and final authority:** Gustavo Garza  
**Executive Director / coordination role:** ChatGPT  
**Lead Developer / Chief R&D role:** Claude  
**Research and independent review role:** Gemini

> This document records the Founder's requirements and directs development. Roles are logical roles implemented through supported integrations; existing consumer ChatGPT, Claude, and Gemini applications are not automatically connected and must remain independently usable.

## 1. Mission and non-negotiables

Create a premium, delightful, responsive, visually alive **AI Command Center**, initially for macOS with a useful phone companion, that shows a real multi-agent team collaborating on **all** Founder-approved projects (music software, audio tools, websites, business projects, and future ideas). Founder retains final authority. A beautiful display without dependable execution is not acceptable; an impressive backend without an intuitive, polished interface is also not acceptable.

Non-negotiables:
1. **Founder control:** approve major decisions, permissions expansions, spending, deployments, destructive/irreversible changes, new projects, and self-updates; globally pause or selectively stop agents at any time.
2. **Free-first, zero unauthorized expenditure:** investigate legitimate features of existing subscriptions, free tiers, open-source tooling, and local simulation before requiring any paid services. Never assume consumer subscription access includes API credits or automated usage. Obtain explicit Founder approval before any paid commitment.
3. **Protect personal usage:** initial requirement: Founder approves **each background AI session** until actual usage safeguards are verified. Never silently burn through consumer AI limits overnight. Where remaining subscription quota is not exposed, say **unknown** and default to no unattended usage against that shared allowance.
4. **Real events, no theater:** agents, messages, animations, usage meters, and completion states must represent actual events or be explicitly labeled SIMULATION/DEMO. Never fake background work, agent thought processes, or unverified progress.
5. **Meaningful proactive updates:** avoid long silent periods. Explain what is working, progress achieved, blockers, and whether activity is queued, processing, sleeping, or disconnected. Notify the Founder only when meaningful; no mandatory daily briefing.
6. **Existing systems remain independent:** GitHub for code/versioning and durable decisions, Obsidian for knowledge and cross-project memory, operational database for live state. Existing Music Central Intelligence and each music project's own vault remain distinct, connected only through authorized interfaces.
7. **Expandable workforce:** no three-agent hardcoding. Support future Grok, DeepSeek, Perplexity, local models, custom agents, and multiple specialized agents per provider when integrations permit.

## 2. Governance and collaboration

### Roles
- **Founder:** controls strategy, priorities, resource budgets, onboarding, approvals, revocations and final decisions.
- **ChatGPT / Executive Director:** interpret objectives, decompose work, coordinate priorities, delegate and reconcile reviews, communicate executive summaries, and escalate decisions. This is an application role, not a claim that a persistent ChatGPT consumer chat is active behind the scenes.
- **Claude / Chief Developer & R&D:** architecture, coding, testing, debugging, documentation and technical design.
- **Gemini / Research & Independent Reviewer:** research, evidence gathering, comparisons, technical challenge and independent quality review.

Role expertise guides assignments but does not supersede permissions or prohibit authorized cross-role tasks. The system **auto-splits approved work**, handles multiple projects concurrently with limits, and may create necessary subtasks inside an approved scope. New projects or major scope changes require Founder approval. Let agents compromise on routine disputes; escalate unresolved or high-impact conflicts with alternatives, evidence, implications, and a recommendation.

### Peer review and completion evidence
- Risk-adaptive automatic mutual review of significant work without forcing every trivial task through three expensive model calls.
- Tests, artifacts, review results, and acceptance criteria must be inspectable.
- A task is **not done** simply because an AI says so; require objective evidence and relevant checks, with evidence labels **VERIFIED / SIMULATED / DOCUMENTED ONLY / UNTESTED**.
- Serious security, destructive action, financial exposure, data loss, or privilege escalation: immediately pause the affected operation even without unanimous agreement. Other safe jobs may proceed. For lower-severity issues, troubleshoot, log, flag for later review, and continue within permissions.
- Include decision logs, audit trails, approval records and rollback points. Never silently self-approve.

## 3. Premium visual experience

**North-star:** within five seconds of launch, the Founder can tell what is active, what is blocked, what finished, and what requires approval.

Default view: **live dashboard**, not a mandatory briefing screen. Design a polished dark-first aesthetic with optional light mode, beautiful typography, thoughtfully animated status indicators, consistent layouts, accessibility, reduced-motion support and responsive desktop/mobile screens. Prefer purposeful animation over clutter.

Visualize lively **little AI bots / avatars** working at virtual stations, exchanging messages, and passing task artifacts; animate real state changes (delegation, coding, researching, reviewing, waiting, failure, completion). Offer a quieter professional mode for focus. Users can open a bot's panel to see its assignment, last real actions, artifacts, tool traces when available, latest messages, status and limitations; never claim access to hidden chain-of-thought.

Core screens:
- **Mission Control:** real-time activity stream, agent presence, project cards, system health, queue, approvals, budget/usage, failures and notifications.
- **Kanban task board:** Backlog → Planned → In Progress → In Review → Awaiting Founder Approval → Completed; with Blocked as distinct state. Drag/drop, filter, dependencies, search, deadlines, priorities, evidence attachments, assignees, comments and history.
- **Agent workplace:** individual agents and shared team chat; messages, real agent-to-agent exchanges, status, capability profiles, permissions, pause/reassign controls.
- **All projects:** workspaces with GitHub repositories, Obsidian vaults, docs, milestones, test evidence, decisions, scope, and status.
- **Knowledge & Music Central Intelligence:** a dedicated visual section preserving that hub's existing architecture while showing authorized links to music apps, shared learning, and related project vaults.
- **Usage & Operations:** accurate provider reports where exposed plus Command Center-observed metrics, unknown markers, estimated spending, per-project consumption and reservations, available quotas if known, throttles, retries, system health, downtime, worker state and notification delivery.
- **Founder inbox:** approval requests and high-impact disagreements with plain-language rationale and one-click controls.
- **History and audit:** searchable task events, agent communications, decisions, approvals, repository links, memory sources and test proof.
- **Settings:** provider onboarding, credentials, per-agent tools/scopes, notifications, spending controls, quiet hours, accessibility, data retention, backup/export and audit.

## 4. Multi-agent runtime and integration principles

Use a provider-neutral **agent adapter interface** with declared capabilities: provider/model identity, roles, supported tools, authorization scopes, usage reporting, quotas (reported vs observed vs unknown), costs, availability, request IDs, rate limits, retries, streaming, and failure modes. Support registration/enabling/disabling of new agents from the UI with Founder approval. Distinguish provider capabilities, consumer app subscriptions, API usage, and local CLI/tools; investigate official supported integration methods and their terms before implementing. Do not automate consumer UIs against terms, scrape private quota indicators, bypass provider restrictions, or falsely suggest consumer chats share state.

Define typed task envelopes with project scope, objective, acceptance criteria, assigned agent, needed permissions, dependencies, time/resource budget, artifact pointers, idempotency key, checkpoint and escalation policy.

A durable work queue and event journal should support concurrency caps, scheduling, cancellation, timeouts, backoff, dependency resolution, lease/heartbeat, retries, stuck-job detection, idempotent restarts, task ownership and crash recovery. Allow direct orchestrated agent-to-agent messages for quick interaction, not GitHub commits for every chat. Preserve meaningful handoffs and decisions in durable records.

No agent should consume resources when idle. Scheduler should select the minimal suitable model/tool, favor deterministic code or retrieval over unnecessary agent calls, reuse cached evidence where safe, avoid duplicate work, and rate-limit reviews based on risk. Measure reliability and rework per agent to improve routing over time.

## 5. Cloud-first / home-PC optional design

Goal: Command Center accessible on MacBook and phone, with backend/queue able to remain online independently of a closed MacBook **once cloud hosting is authorized and configured**. Initially develop locally/free with simulation, and if feasible a no-cost test deployment that respects free-tier conditions. A sleeping Mac cannot perform local jobs; the always-on scheduler must be hosted elsewhere. Optional always-on home PC can serve as an authenticated worker for approved tools, local builds, audio application tasks and specialized environments; never require the PC to remain on for the cloud control plane.

Keep the client UI separate from backend orchestration and workers, use secure remote access, persistent state, backups, graceful offline/reconnect and queued notifications. Make hosting choices based on measured requirements, not promises of perpetual free 24/7 compute. Consider SQLite for local MVP and PostgreSQL for multi-device cloud operation when justified. Avoid vendor lock-in; document migration.

## 6. GitHub, Obsidian and central memory

**GitHub:** canonical version history for code, design reports, ADRs, issues/PRs, major approved decisions, evidence and reviewed releases. The existing workflow of preparing a report, committing it, and directing Claude to pull it remains supported, with optional automation once connectors exist. **Obsidian:** separate Command Center second-brain vault, per-project memories, research, preferences and learned practices. **Operational DB:** rapidly changing real-time task state, conversations, jobs, event log, user settings and notification delivery.

The Founder's existing **Music Central Intelligence** must remain a separate, respected hub already connected to music apps. Add a clear Command Center section for it; coordinate via permissioned links and avoid migrating, rewriting or merging its vault without approval. Existing per-music-app vaults remain separated. Non-music project data must not leak into music intelligence without an explicit rule. Implement scoped global preferences and project-specific memory with provenance, visibility, review/edit/delete, change history and corrections. Do not assume every raw conversation or sensitive secret should be archived indefinitely.

**Discovery:** with permitted scopes, discover GitHub repositories and Obsidian vaults; preview them and obtain Founder approval before connecting them. A local Obsidian vault needs a sync or worker strategy before cloud agents can reach it. Secure against conflicting writes, implement incremental indexing and backpressure, source-attributed retrieval, cache invalidation, access revocation, and periodic consistency checks.

**Documentation:** automatically record *all significant decisions* in durable project records, syncing an appropriate technical ADR/report to GitHub and appropriate knowledge notes to Obsidian, while avoiding redundant trivial noise. Distinguish proposed, approved, rejected and implemented decisions; document evidence and provenance. Write safely if one destination is temporarily unavailable and reconcile later.

## 7. Usage monitor, subscriptions and cost firewall

The Founder currently intends to try using existing consumer subscriptions (reported Claude Max, ChatGPT Plus, Gemini plan to verify), avoiding incremental fees. These subscriptions **do not by themselves grant unlimited programmatic API use**; no provider-neutral guarantee of remaining consumer quota exists. Research provider-approved integration options before attempting any live agent connectivity. Report each provider's actual access state and constraints.

Build an honest dashboard per model/agent/project: real observed request counts, tokens where returned, execution duration, provider-reported usage/budgets if exposed, estimated cost for approved billed calls, known rate limits, remaining quota **only when reported**, unknowns prominently marked. Never confuse estimates with verified remaining allowance.

For the MVP, **each background AI session requires explicit Founder approval**. No unapproved unattended work that might exhaust personal AI allowances. In later phases, require independent authorization to loosen restrictions; introduce personal use reserve policies only where measurable and enforceable. Otherwise suspend jobs when shared limits are unknown. Support per-task limits, per-agent/project ceilings, an initial **$0 paid spending ceiling**, warnings, stop-at-threshold and hard stop for billable work without prior authorization. Never silently switch to paid API or another provider/account. Redistribution requires capability, permission, cost and provider terms checks. Allow zero-cost simulated agents for demos.

## 8. Notifications and phone companion

The Founder opens directly to the live dashboard. **No scheduled daily briefing**; send an executive briefing **only when meaningful**. Unified notifications come from the Command Center, not three competing providers, for important milestones, completed tasks, requests for approval, serious failures, consequential discoveries and meaningful changes. The Executive Director role formats summaries; delivery is by an actual permitted notifier service, not assumptions about persistent assistant presence.

Start with a phone-friendly installable web application/PWA if feasible; later consider a native Android app if necessary. On phone: inspect tasks, chat with individual agents/team, approve/reject, reprioritize, assign, pause/cancel, read evidence and receive relevant alerts. Respect privacy on lock-screen content, notification preferences, deduplication, grouping, acknowledgement and quiet-hour controls where appropriate. Distinguish real push notification support from in-app alerts; verify delivery.

## 9. Reliability, security, testing and self-improvement

Include:
- Smart scheduling/priority with Founder override, dependency graph, resource constraints and fair sharing across multiple projects.
- Cross-source knowledge retrieval before repeating research.
- Automated testing and risk-based peer review with evidence-gated completion.
- Cost/usage firewall and efficient routing.
- Crash/stall recovery, checkpoints and rollback.
- Continuous learning from **authorized corrections**, with provenance and scoped sharing.
- Measurable agent quality, rework, performance and usage reporting.
- Full simulation mode for UI, agents, handoffs and approval gates before live usage.
- Least-privilege permissions and explicit scopes for repos, files, cloud workers, vaults and tokens.
- Secure credentials, encryption where appropriate, redacted logs, audit and access revocation, backup/restore, data retention/deletion.
- Health monitoring and trustworthy state (ACTIVE / WAITING / STALLED / PAUSED / DISCONNECTED / UNKNOWN). Meaningful progress updates from agents; no fake typing/progress.
- Global **Pause All**, emergency shutdown for hazardous operations, isolated sandboxes, safe test branches and checkpoints.
- Self-improvement proposals and tests allowed in isolation, but **no deploying changes to Command Center itself until Founder approves**.
- New project suggestions allowed; creating/starting those projects requires Founder approval.

Security rule: if any agent finds a credible security, data loss, privacy, spending or destructive-action risk, stop the *affected operation* immediately, raise urgent attention and preserve evidence. Unanimity is **not** a prerequisite to protecting data.

## 10. Phased roadmap and gates

### Phase 0 — Audit, research, and no-cost feasibility
Inspect repo and the current Music Central Intelligence architecture **read-only with authorized access**, catalog platform constraints, investigate official integrations/subscription entitlement boundaries, phone notification options, supported Obsidian sync/access, possible free hosting and data model. Document what is **supported, unsupported, unknown**, and the known costs. Build a provider capability matrix. Obtain approval before connecting accounts or using subscriptions.

**Gate:** no false claims of live capability; no spending; realistic architecture accepted.

### Phase 1 — Polished local-first interactive prototype
Deliver premium macOS-friendly responsive interface, animated little bots, Kanban, agent panels, group and private chat views, Founder inbox, activity feed, project view, real event log, notification preview, and simulation engine, all with clear SIMULATION badges. Provide click-through flows and accessibility/reduced motion.

**Gate:** Founder can inspect and interact with the demo; full state transitions work; UI is attractive and intuitive.

### Phase 2 — Persistent core and source integrations
Add local durable storage, role/permission engine, task queue, test/evidence records, backups, robust status updates, GitHub source control integration, approved repository discovery, Obsidian second-brain integration and permissioned Music Central link. Validate history and conflict handling.

**Gate:** tasks survive restart, provenance/permissions work, approved read/write source flows are verified.

### Phase 3 — Controlled live agent pilot
Connect **only verified supported integrations**, one provider/agent at a time, with approval before **every background session** and zero surprise fees. Track actual usage, handle rate limits, aborts and errors, add focused project handoffs, independent review, and evidence gates. Compare usage reporting against provider dashboards when available.

**Gate:** capability, user control, usage safety, cost bounds, and task evidence all verified. Do **not** pretend consumer subscription quota is measurable if it isn't.

### Phase 4 — Optional cloud availability and phone notifications
Only with Founder approval for infrastructure and any cost, move the durable control plane to an appropriate cloud service; enable phone control, push notifications after verified delivery, security and backups; optionally register home PC as scoped worker. Test Mac-closed behavior and reconnection.

**Gate:** system remains online as claimed, preserves work, and honors zero-unapproved-cost constraints.

### Phase 5 — Expandable intelligent operations
Introduce supported additional agents (e.g., Grok), sophisticated routing, performance analytics, project recommendation queue, approval-gated self-improvement, deeper cross-project knowledge and cautious automation expansions. Reassess usage controls before authorizing any unattended execution.

**Gate:** all autonomy upgrades independently approved and measurable.

## 11. Founder acceptance criteria

1. Opens to a beautiful, animated live dashboard, instantly understandable.
2. Simulated and real agent activity are never conflated.
3. Founder can assign a task; see safe decomposition, ownership, messages and true progress.
4. Team can handle multiple projects and meaningful cross-agent reviews.
5. Evidence is visible before completion; blocked tasks and disagreements show accurate causes.
6. Every important decision is persistently documented with clear state and source in the right GitHub/Obsidian destinations when integrations are active.
7. Existing apps and Music Central Intelligence remain independent and unbroken.
8. Extensible agent adapter accepts new providers without major rewrites.
9. Every external background AI session needs approval in the initial version.
10. Usage dashboard shows **unknown** where quotas aren't provided; paid spending is impossible without explicit approval.
11. Affected hazardous operations pause automatically, and Founder can Pause All.
12. Crashes and disconnected sessions are detectable, not represented as silent work.
13. Phone interface can view work and issue limited control; meaningful alerts are sent through verified supported channels.
14. Founder can inspect, revoke, and amend access, memories, agent roles, project priorities and approvals.
15. Self-modifying code never deploys without Founder sign-off.

## 12. Implementation directive to Claude

Build this project autonomously **within the approved free/no-cost development scope**, prioritizing visual excellence, a reliable state machine and a working simulation before claiming live autonomous capabilities. Begin by examining this report, auditing feasible options, producing an ADR and milestone plan, then implementing the smallest functional polished vertical slice. At milestones provide concise substantive updates: completed, working, tests, next steps, blockers, costs, risks and approval requests. Do not wait for routine permission within the approved scope. Ask the Founder for major irreversible decisions, new paid spending, integrations requiring account access, live background sessions, production deployment, scope expansion, or any risky action. Keep the Founder informed instead of lengthy unexplained silence. Preserve established systems and avoid speculation about third-party integrations. Do not build fake AI operations and label them real.

**Key success definition:** a Founder-controlled, beautiful, reliable, affordable platform that can ultimately coordinate a modular AI workforce without consuming the Founder's personal usage unexpectedly.
