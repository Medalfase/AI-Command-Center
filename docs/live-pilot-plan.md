# Plan: the first live agent (Phase 3 pilot)

**Status:** Approved. Step 2 is built (adapter, switched off, fake CLI only; see [ADR 0005](adr/0005-live-adapter.md)). No live session has run.
**Author:** Claude, Chief Developer · **Date:** 2026-12-11 · **Builds on:** [provider capability matrix](provider-capability-matrix.md), ADRs 0001 to 0004.

No API key was created, no account was signed up for, no CLI was installed, and no live session was started while writing this. Every price or rule below comes from an official page read on **2026-12-11** (sources at the end). Anything not confirmed there is marked **TO VERIFY**.

## 1. The short answer

**Yes, one live agent at $0 looks possible, and Gemini is the clearest path.** Your Gemini Pro plan on a personal Google account includes Google's **Antigravity CLI**, and Google's own terms explicitly allow running it headless and calling it from another program [G5]. The Command Center would start that official program on your Mac, the same way it already starts `gh` for GitHub. It would never see a password, token or key.

What it costs and what you give up:

- **Money: $0**, as long as Antigravity's "AI Credit Overages" setting is **Never** [G4]. With that setting, running out of quota means the agent stops and waits for the reset (every five hours, up to a weekly limit). It never buys credits.
- **Privacy: your prompts are not private by default.** Google says it uses consumer Antigravity "Interactions" to improve its products, and people at Google may review them [G5]. So the pilot sends only text you write for it and public information. It sends no vault notes, no private repository content and nothing personal.
- **Limits: no exact numbers.** Google describes the Pro quota as "high" and "generous" without figures [G4]. Its `agy usage --json` command does report how much is left and when it resets [G7], and the Command Center would read it before and after each session.

Claude and ChatGPT come later. Each has a possible $0 route, but the terms are less clear (section 7).

## 2. The $0 options, checked today

| Option | Cost | What you would have to do | Limits | Privacy | Verdict |
|---|---|---|---|---|---|
| **A. Antigravity CLI on your Gemini Pro plan** (recommended) | $0 with overages set to Never [G4] | Install the official CLI. Sign in once yourself in an interactive session [G6]. Set overages to Never. | Five-hour refresh up to a weekly limit, no numbers [G4]. Remaining quota and reset time are readable by script [G7]. | Used to improve Google products; human review possible; opt-out setting exists, exact setting **TO VERIFY** [G5] | **Pilot this.** Headless use and "calling it as a tool or subagent from another harness" are explicitly permitted [G5]. |
| B. Gemini API free tier (AI Studio key) | $0 on a project with **no** billing account [G2][G3] | Create an API key in AI Studio (a new credential the app would have to hold) | Per project, reset at midnight Pacific. Text-model numbers are shown only inside AI Studio [G2]. Third-party guides report as low as 20 requests a day on some models (not official). | Free use: content used to improve products, human reviewers may read it, "do not submit sensitive, confidential, or personal information" [G3] | Fallback only. It needs a key the app must store, the terms say the API is for "professional or business purposes" [G3], and some free models change on 2026-12-31 (Gemini 3.8 and 3.6 Flash become paid) [G1]. |
| C. Claude Code `claude -p` on your Claude Max plan | Draws on Max plan limits, no extra charge [C2] | Nothing new to install (already signed in) | Max plan limits (five-hour and weekly), no published numbers | Claude consumer data settings apply (**TO VERIFY** your setting) | Later. See section 7. |
| D. Max plan's monthly API credits ($100) | $0 up to the credit [C3] | Link a Claude Console organization and create an API key | $100 a month of API use, covers `claude -p` and the Agent SDK with that key [C3] | API (commercial) terms | Later. What happens past $100 (card charge or stop) is **TO VERIFY**. |
| E. Codex CLI `codex exec` on ChatGPT Plus | Draws on Plus limits [O1] | Install Codex CLI, sign in | Five-hour window plus possible weekly limits, estimates only [O1] | OpenAI consumer data settings (**TO VERIFY**) | Least clear. OpenAI says API keys "are still the recommended default for automation" [O2]. |
| F. OpenAI API "Free" tier | Listed with a $100/month usage limit [O4] | Create an OpenAI Platform account and key | Whether it works without buying credits is **TO VERIFY** | API terms | Not pursued now. |

**What would cost money (none of it is proposed):** Gemini paid tier (Tier 1 needs $5 prepaid [G2]); Antigravity AI credits; Claude API use past any included credit; OpenAI API credits; ChatGPT Codex extra-usage credits. The Command Center's $0 ceiling refuses any recorded cost above $0 until you approve a spending request, and that rule stays.

## 3. Why Antigravity, and not the Gemini API key

1. **Its terms name our exact use as allowed.** Running headless and being called from another harness are listed as permitted [G5].
2. **No credential in the app.** Like `gh` today, the official program keeps its own sign-in. The Command Center only starts it with fixed arguments. Google forbids taking Antigravity's tokens and using them in other software [G5]; this design never touches them.
3. **It uses the plan you already pay for**, and quota is readable by script, which the matrix found no other consumer plan offers.
4. **Spending can be switched off at the source** (overages: Never) as well as in our own $0 ceiling.

The trade-off is privacy: by default Google may use and review what the agent sends. That is why the pilot's inputs are limited to non-sensitive text (section 6, rule 7).

## 4. How the live agent stays under your control

The pieces below already exist and are tested in simulation. The live agent goes through the same store, state machine and journal as the simulated ones. What is new is marked **NEW**.

| Protection | How it works for the live agent |
|---|---|
| **Per-session approval** | Every session is a `background_session` approval (the type already exists). It shows the agent, the task, the exact prompt, the time limit (5 minutes) and "1 run". Only you can approve it. **NEW:** an approval is used up by one run; a second run needs a new approval. Nothing starts on a schedule or by itself. |
| **Pause All** | Pause All already stops the simulation and refuses agent events. **NEW:** it also stops a running live session at once (the program gets a stop signal, then is forced to quit after 5 seconds), and the journal records "stopped by Pause All". While paused, no live session can start. Pausing only that agent does the same for it. |
| **Usage protection** | **NEW:** before each session the app runs `agy usage --json` and shows what is left and when it resets. It refuses to start if quota is reported as used up. After the session it reads usage again and journals both readings, labelled "provider-reported". If usage cannot be read, the quota shows as UNKNOWN and the approval card says so. The $0 ceiling is unchanged: the live adapter records cost $0, and anything suggesting credits were used stops the session and alerts you. |
| **Spending switched off at Google** | You set "AI Credit Overages" to Never yourself [G4]. The approval card asks you to confirm it is still set, because the app cannot read that setting (**TO VERIFY** whether the CLI exposes it). |
| **No keys in the way** | **NEW:** the adapter starts the CLI with `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` removed from its environment, so it can only use your plan sign-in, never a paid key by accident. |
| **Hard limits** | **NEW:** one session at a time, 5-minute timeout, output capped in size, working folder is an empty throwaway folder (no access to your files). File-editing and shell tools stay off for the pilot; which CLI flags do that is **TO VERIFY** at install. |
| **Evidence** | Evidence rules are unchanged. **NEW:** the full transcript and both usage readings are saved under the git-ignored `data/live-sessions/<id>/`. The journal gets the facts (started, finished or stopped, exit code, duration). "The program ran and exited normally" is recorded as VERIFIED, because the system observed it. What the agent says it did is UNTESTED, because it is the agent's own claim. The task cannot complete without your approval. |
| **Labels** | Live events are marked LIVE everywhere, kept apart from SIMULATED ones, as GitHub data already is. |
| **Health** | **NEW:** output from the running program counts as a heartbeat, so the watchdog can flag a hung session. Today live agents always show UNKNOWN health. |

## 5. What code changes (simulation → live adapter)

The simulation engine was built to emit exactly the events a live adapter will emit (see the comment at the top of `packages/server/src/engine.ts`). So the swap is an addition, not a rewrite:

- **Keep:** `SimulationEngine` stays and keeps driving the four simulated agents. It already skips any agent whose `source` is not `simulated`, so it will never drive the live one.
- **Add `packages/server/src/live/antigravity.ts`:** starts `agy` through `execFile` with fixed arguments, a scrubbed environment and a timeout, behind an injectable runner, exactly like `ghRunner` in `github.ts`. Tests use a fake runner and never call Google.
- **Add `packages/server/src/live/session.ts`:** turns one approved `background_session` into the same journal events the simulation uses: `agent.activity`, `message.sent`, `usage.recorded` (cost 0, tokens if reported), `evidence.added`, and `task.moved` to In review, then Awaiting approval. It also writes the transcript to `data/live-sessions/`.
- **Agent registry:** a new agent, "Gemini (live)", with `source: 'live'`, `costPerRequestUsd: 0` and a reported quota when `agy usage` gives one. The simulated "Gemini (Lumen)" stays as it is. The state machine already refuses events whose source does not match the agent's.
- **State machine (`packages/shared/src/machine.ts`):** a live session may start only with an approved, unused `background_session` approval and while not paused. Pause All and pausing the agent stop it.
- **Watchdog:** use program output as a heartbeat for live agents.
- **UI:** the approval card shows the prompt, time limit and usage before; the agent's panel shows LIVE, usage before and after, and a link to the transcript.
- **Docs:** ADR 0005 (live adapter) with the same safety rules.
- **Tests:** single-use approvals; Pause All stops a running session; no start while paused or without approval; key variables removed; usage read before and after; quota used up refuses; timeout; a cost above $0 refused; an automated check never recorded as you.

## 6. Step by step

Each step needs the one before it. Steps marked **you** are yours; I will not do them for you.

1. **You:** approve this plan (or change it). Merging PRs 4 and 5 first keeps the branches simple.
2. **Me:** build the adapter, the session runner, the UI and the tests, with a **fake** CLI only. No install, no live call. Delivered as a PR with ADR 0005, test results and screenshots.
3. **You:** review and merge that PR.
4. **You:** install the official Antigravity CLI from Google's site, sign in once in Terminal with your personal Google account, and in its settings set **AI Credit Overages: Never**. Choose whether to turn off use of your Interactions for improving Google's products (recommended for anything beyond the pilot).
5. **Me, with your OK:** check two read-only things only: the CLI's version and `agy usage --json`, so the adapter reads the real usage fields. No prompt is sent.
6. **You:** in the app, give "Gemini (live)" one small task and approve its session. Suggested first task: "Summarise in five bullets what Google's public Antigravity docs say about headless mode." It uses public information only.
7. **Me:** report what happened, with evidence: usage before and after, duration, exit code, transcript, any problem. Then you decide on a second session.
8. **Go or no-go after up to five approved sessions** over about a week. I would write the results into this plan and the executive report. Wider use (more agents, longer sessions, private data) would be a separate decision.

## 7. Rules for the whole pilot

1. $0 ceiling unchanged. No paid tier, no credits, no API keys.
2. One agent, one session at a time, each approved by you. Nothing unattended, nothing scheduled.
3. Official, unmodified CLI only. The app never reads, copies or stores its tokens.
4. Pause All always wins.
5. Every session journaled, with its transcript kept locally.
6. Stop at once and tell you if: usage cannot be read and looks wrong, any sign of credits being used, a terms or pricing change, a CLI update changes behavior, or an unexpected file or network action.
7. **Inputs:** text you write for the task and public information only. No Obsidian vault content, no private repository content, nothing personal, until you decide otherwise.

## 8. Claude and ChatGPT: what is possible later

**Claude (your Max plan).** `claude -p` is how the Agent SDK runs from the command line [C4]. With your plan sign-in it draws from your Max limits, not from API billing [C3]. Anthropic's page says plan limits "assume ordinary, individual usage of Claude Code and the Agent SDK", but also that developers "building products or services" should use API keys [C1]. A personal orchestrator on your own Mac is closer to the first than before, but it is a judgment call. Two traps to design for: an `ANTHROPIC_API_KEY` on the machine silently switches to paid API billing [C2], and `--bare` mode ignores your plan sign-in and is planned to become the default for `-p` [C4]. The cleaner alternative is option D: your Max plan includes $100 a month of API credits that cover `claude -p` with a key from a linked Console organization [C3]. That needs you to link the organization and create a key, and what happens past $100 must be checked first. **Proposal:** decide after the Gemini pilot.

**ChatGPT (your Plus plan).** Codex is included in Plus (and Free) [O1], and `codex exec` reuses the saved sign-in [O3]. But OpenAI recommends API keys for automation and calls signed-in CI an advanced option [O2][O3]. The OpenAI API lists a "Free" tier with a $100 monthly limit [O4], but whether it works without buying credits is unclear. **Proposal:** ChatGPT keeps its current role, reading `docs/executive-report.md` in its own app, until OpenAI's position is clearer.

## 9. Decisions for you

1. **Approve this plan** and the Antigravity path (or pick another option from section 2).
2. **Later, at step 4:** install and sign in to the Antigravity CLI yourself, set overages to Never, and choose the training opt-out.
3. **Later, per session:** approve each live session in the app.

## Sources (all read 2026-12-11, without signing in)

Google
- [G1] Gemini API pricing: https://aistudio.google.com/docs/pricing (redirected from ai.google.dev). Free-tier models include Gemini 4 Hydrogen; Gemini 3.8 Flash and 3.6 Flash are free through 2026-12-31, then paid; Gemini 4 Carbon, Neon and Argon are not on the free tier; free content is "used to improve our products".
- [G2] Gemini API rate limits: https://aistudio.google.com/docs/rate-limits. Limits per project, RPD resets at midnight Pacific, free tier needs an active project but no billing; Tier 1 needs billing and $5 prepaid.
- [G3] Gemini API terms (effective 2026-03-23): https://aistudio.google.com/docs/terms. Unpaid Services data use and human review; "Paid Service" only through a Cloud project with active billing; 18+; professional or business purposes.
- [G4] Antigravity plans: https://antigravity.google/docs/plans/. Personal accounts only, no Workspace; Pro quota refreshed every five hours up to a weekly limit, no numbers; AI Credit Overages can be set to "Never".
- [G5] Antigravity terms: https://antigravity.google/terms/. Headless use and calling from another harness permitted; using its OAuth tokens outside the official runtime, using it as a raw model proxy, and sharing entitlements prohibited; Interactions used to improve products and may be reviewed. No date shown on the page.
- [G6] Antigravity CLI headless: https://antigravity.google/docs/cli/headless/. Uses cached credentials; sign in once interactively first.
- [G7] Antigravity usage command: https://antigravity.google/docs/cli/commands/usage/. `agy usage` (v1.5.22+) prints each limit, what is left and when it resets; `--json` for scripts. Exact JSON fields not shown (TO VERIFY at install).

Anthropic
- [C1] Claude Code legal and compliance: https://code.claude.com/docs/en/legal-and-compliance
- [C2] Using Claude Code with Pro or Max: https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
- [C3] Monthly API credits for Max, Ultra and Team: https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans
- [C4] Claude Code headless: https://code.claude.com/docs/en/headless
- [C5] Claude API rate limits (no free tier listed): https://platform.claude.com/docs/en/api/rate-limits

OpenAI
- [O1] Codex pricing: https://learn.chatgpt.com/docs/pricing
- [O2] Codex authentication: https://learn.chatgpt.com/docs/auth
- [O3] Codex non-interactive mode: https://learn.chatgpt.com/docs/non-interactive-mode
- [O4] OpenAI API rate limits: https://developers.openai.com/api/docs/guides/rate-limits
