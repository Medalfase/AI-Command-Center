# Milestone plan

Status legend: ✅ done · 🟡 in progress · ⬜ not started. Every gate below needs the Founder's sign-off. No phase changes cost or connects an account without explicit approval.

## M0 — Phase 0 audit and architecture (this branch)
- ✅ Read the requirements. A Council review found weaknesses (below).
- ✅ ADR 0001: architecture, event journal, approvals, evidence labels, cost firewall.
- ✅ Provider capability matrix, researched from official public docs with citations. Anything unconfirmed is UNKNOWN / TO VERIFY.
- ✅ Read-only audit of Music Central Intelligence: [music-central-intelligence-audit.md](music-central-intelligence-audit.md) (commit c89da0c, nothing written there). Open questions: where the local checkout lives, and whether Phase 2 may read it.
- **Gate:** realistic architecture accepted, no false live claims, $0 spent.

## M1 — Phase 1 vertical slice (this branch)
- Mission Control: activity stream, bots at stations animated only by journal events, project cards, queue, approvals count, usage panel (UNKNOWN quotas, $0 ceiling).
- Kanban with all seven states (Blocked is distinct) and drag and drop that obeys the state machine.
- Founder inbox: one-click approve/reject on typed approval records.
- History: searchable replay of the journal.
- Global Pause All that halts the engine. Quiet professional mode. Light and dark themes. Reduced motion support.
- Data-driven agent registry. State survives a server restart.
- Tests: state machine, journal persistence/replay, approval gating, Pause All.
- **Gate:** the Founder can click through the demo, every transition works, the UI is attractive and intuitive.

## M2 — Phase 1 polish (next)
- Agent workplace: per-agent panel, team chat and private chat views, reassign and pause one agent.
- Founder can create tasks. Decomposition into subtasks (simulated).
- Projects screen. Notification preview. Usage and Operations screen.
- Accessibility audit (keyboard path through the Kanban, screen-reader labels). Lighthouse run locally.
- Measurable "premium" bar (proposal): 60 fps animations on M-series, first paint < 1 s locally, WCAG AA contrast in both themes, zero layout shift on state updates, every state reachable by keyboard.

## M3 — Phase 2 persistent core and sources (needs approvals)
- Role and permission engine, evidence records with artifact pointers, backup/export of the journal.
- GitHub: discover repositories read-only with the existing `gh` sign-in, preview them, and connect each one only after Founder approval. **Done 2026-12-11** (ADR 0004).
- Obsidian: a new Command Center vault. Read-only links to Music Central Intelligence once its location and rules are approved.

## M4 — Phase 3 controlled live pilot (needs approvals per session)
- Plan written 2026-12-11, awaiting the Founder: [live-pilot-plan.md](live-pilot-plan.md). Proposed first agent: Gemini through the official Antigravity CLI on the Founder's Gemini Pro plan, $0 with overages off.
- First live adapter: one provider through an **officially supported** path chosen from the capability matrix.
- Each background session is a `background_session` approval. Usage is observed, not inferred. Leases, heartbeats, retries and stall detection land here.

## M5 — Phase 4 cloud and phone (needs infrastructure and cost approval)
- Auth model for remote access (see W6), hosted control plane, push notifications with verified delivery, optional home-PC worker.

---

## Council review: weaknesses in the requirements and proposed fixes

| # | Weakness | Proposed fix |
|---|---|---|
| W1 | **No defined $0 path to live agents.** Consumer subscriptions do not include API use, and the report gives no route to a live agent that costs nothing. | Treat Phase 3 as research-gated. Use the capability matrix to find an officially supported path within existing plans, or bring the Founder a costed option to approve. The full simulation is the product until then. |
| W2 | **"Executive Director" ChatGPT is in practice a review role.** Every session needs approval, and no supported always-on ChatGPT link is known, so ChatGPT works by reading GitHub reports. | Make it explicit: ChatGPT reviews `docs/executive-report.md` at milestones. In-app, the "director" is a role any adapter can fill. |
| W3 | **Too much queue machinery too early.** Leases, heartbeats and multi-worker recovery have nothing to manage before real work exists. | Deferred to Phase 3 (ADR 0001). Phase 1 has one in-process engine over the journal. |
| W4 | **No rule on who assigns evidence labels.** | VERIFIED only by automatic proof that the system observed. Agents can't self-certify, and the Founder can't type VERIFIED either (ADR 0001). |
| W5 | **No quota-protection mechanism**, only the intent. | Typed quotas (reported / unknown), a $0 ceiling in state, refusal of any costed action without an approval, Pause All as a persistent event, no unattended sessions. |
| W6 | **No auth or security model for the phone.** | The server binds to localhost only. Before phone access: a design for device pairing, session tokens, TLS through an approved tunnel or host, then a Founder decision. |
| W7 | **"Premium" is not measurable.** | Proposed measurable bar in M2. |
| W8 | **Too many screens for the first slice.** Nine core screens. | Slice = Mission Control, Kanban, Inbox, History. The rest are planned in M2–M3. |
