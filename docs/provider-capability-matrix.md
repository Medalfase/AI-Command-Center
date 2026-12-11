# Provider capability matrix

**Rule:** a cell is filled in only from an official public page, cited with its URL. Everything else is **UNKNOWN / TO VERIFY**.

All pages were read on **2026-12-10** without signing in. A second, independent pass re-read the five pages the conclusions rely on most. Nothing was used, connected or paid for.

The consumer plans are as the Founder reported them: Claude Max, ChatGPT Plus, and a Gemini plan whose tier is not yet known.

> Terms are summarised in plain words, not legal advice. "Ambiguous" means the official text can be read more than one way for our use case.

## Summary

| Provider | How it could be driven | Cost on the existing plan | Terms on automation | Usage reporting | State |
|---|---|---|---|---|---|
| **Simulation (built in)** | In-process engine in this repo | $0 | n/a, our own code | Exact (counts its own steps) | ✅ Working, VERIFIED by tests |
| **Claude** (Anthropic) | Official CLI headless mode `claude -p` [1], Agent SDK [1], API | Claude Code is included in Pro/Max by signing in. It shares plan limits (5-hour session, weekly) [2]. API use is billed separately. If `ANTHROPIC_API_KEY` is set, Claude Code bills the API instead of the plan [2]. No API free tier found [3]. | **Ambiguous.** Consumer Terms bar automated access "through a bot, script, or otherwise" except where Anthropic permits it [4]. The Claude Code legal page says OAuth sign-in supports "ordinary use" of Claude Code, products should use API keys, and it does not prevent a user signing in to the unmodified binary [5]. | Yes. `/usage` and `/status` in the CLI. JSON output carries a client-side cost estimate [6]. Exact Max limit numbers: UNKNOWN / TO VERIFY. | ⬜ Not connected |
| **ChatGPT / Codex** (OpenAI) | Official CLI `codex exec` (non-interactive), TypeScript SDK [7], API | Plus includes Codex with an estimated per-5-hour message range per model. Weekly limits "may apply" [8]. API-key use is billed separately and does not draw on the plan [9]. API "Free tier" listed on the rate-limits page: what it covers is UNKNOWN / TO VERIFY [10]. | **Ambiguous.** The docs call API keys "the right default for automation" and describe ChatGPT sign-in in CI as an advanced path [7][9]. The Terms of Use bar programmatic extraction of Output [11]. Neither explicitly addresses personal local use of `codex exec`. | Yes. `/status` in the CLI and a web usage dashboard [8]. API rate-limit headers [10]. | ⬜ Not connected |
| **Gemini / Antigravity** (Google) | Official **Antigravity CLI** headless mode (`-p`) [12]. Google announced that Gemini CLI stops serving free, AI Pro and Ultra users from 2026-06-18 [13]. Gemini API [14]. | Personal Google accounts can sign in on Free, Pro or Ultra. Workspace plans are not included [15]. Plan quotas are qualitative, with no numbers. Paid overage credits can be set to "Never" [16]. Gemini API has a free tier on some models, and free-tier data is used to improve Google products [14]. | **Explicitly permitted.** The terms list headless use and calling the CLI from another harness as permitted. They prohibit using its OAuth tokens outside the official runtime and pooling or reselling entitlements [17]. | Yes, scriptable: `/usage` and a JSON usage command that report remaining quota and reset time [18]. | ⬜ Not connected. The Founder's Gemini tier is TO VERIFY. |
| Grok, DeepSeek, Perplexity | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Future (Phase 5) |
| Local models | UNKNOWN / TO VERIFY | No fees expected; hardware limits TO VERIFY | Per model licence, TO VERIFY | Exact once built | ⬜ Future |

## Notes and caveats

- **Claude `--bare` mode** ignores the claude.ai login. It needs `ANTHROPIC_API_KEY` or an `apiKeyHelper`, both of which mean API billing. The docs say `--bare` will become the default for `-p` in a future release [1], so any pilot must not use it and must be re-checked after CLI updates.
- **Gemini CLI → Antigravity CLI:** the announcement [13] is written in the future tense (dated 2026-05-19). It does not name the binary. That the cutoff actually happened, and the exact CLI command name, are TO VERIFY at install time.
- **OpenAI** docs now redirect from developers.openai.com/codex to learn.chatgpt.com, an OpenAI domain. Exact Plus weekly limits are UNKNOWN / TO VERIFY.
- **No provider publishes exact consumer-plan limits.** Even where a remaining-quota command exists, the Command Center should treat it as provider-reported, and still default to no unattended work.

## Proposal (not a decision): could a $0 live pilot work?

Pilot shape for every provider:
- one agent, one Founder-approved session at a time
- only the Founder's existing plan, through the provider's **official, unmodified CLI**
- no API keys present on the machine, overage spending turned off
- usage checked before and after each session

| Provider | Assessment | Conditions that would have to hold |
|---|---|---|
| **Google (Antigravity)** | **Most clearly allowed**, if the plan qualifies | Personal (not Workspace) account. Overage credits set to "Never". Official runtime only, no token reuse. Quota read with the usage JSON command. First verify the Founder's Gemini tier. |
| **Anthropic (Claude Code)** | **Possible, but the terms are ambiguous** | `claude -p` without `--bare`. `ANTHROPIC_API_KEY` unset, extra usage off. Personal, ordinary-scale use only: no product, no other users, the app never handles tokens. `/usage` before and after. Ideally ask Anthropic support whether a personal orchestrator calling `claude -p` is "ordinary use". |
| **OpenAI (Codex)** | **Least clear** | `codex exec` with the saved sign-in on a trusted local machine. No API key, no credit purchases. `/status` monitoring. Preferably written confirmation from OpenAI before relying on it. |

**Recommendation:** keep Phase 1–2 in simulation. When Phase 3 is approved, pilot **one** provider first. Google is the cleanest on terms, if the plan qualifies. Each session gets its own Founder approval, and the dashboard shows the provider-reported quota next to our own observed counts.

## Update 2026-12-11 (re-check for the pilot plan)

Re-read on official pages for [live-pilot-plan.md](live-pilot-plan.md), which has the full citations. Changes and additions to the above:

- **Gemini API free tier** (pages now redirect to aistudio.google.com): free models include Gemini 4 Hydrogen; Gemini 3.8 and 3.6 Flash are free only through 2026-12-31. Free tier needs no billing account. Free content is used to improve Google products and may be read by human reviewers. Text-model free limits are shown only in AI Studio.
- **Antigravity:** quotas still have no numbers; `agy usage --json` (v1.5.22+) reports what is left and the reset time. Terms still permit headless use and calling from another harness, and prohibit using its tokens outside the official runtime. Consumer Interactions may be used to improve products and reviewed.
- **Claude:** the legal page now says plan limits "assume ordinary, individual usage of Claude Code and the Agent SDK", while product builders should use API keys. `claude -p` is the Agent SDK via the CLI. Max includes $100/month of API credits that cover `claude -p` with a key from a linked Console organization; with plan sign-in, `claude -p` draws on plan limits. `--bare` is still planned to become the default for `-p`. Still no free API tier.
- **OpenAI:** Codex is included in Free, Go and Plus. `codex exec` reuses the saved sign-in, but API keys "are still the recommended default for automation". The API rate-limits page lists a "Free" tier with a $100/month limit; whether it works without buying credits is TO VERIFY.

## Sources (all checked 2026-12-10)

1. Claude Code headless mode: https://code.claude.com/docs/en/headless
2. Using Claude Code with Pro or Max: https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
3. Claude API rate limits: https://platform.claude.com/docs/en/api/rate-limits
4. Anthropic Consumer Terms: https://www.anthropic.com/legal/consumer-terms
5. Claude Code legal and compliance: https://code.claude.com/docs/en/legal-and-compliance
6. Claude Code costs and usage: https://code.claude.com/docs/en/costs
7. Codex non-interactive mode: https://learn.chatgpt.com/docs/non-interactive-mode
8. Codex pricing and plan limits: https://learn.chatgpt.com/docs/pricing
9. Codex authentication: https://learn.chatgpt.com/docs/auth
10. OpenAI API rate limits: https://developers.openai.com/api/docs/guides/rate-limits
11. OpenAI Terms of Use: https://openai.com/policies/terms-of-use/
12. Antigravity CLI headless: https://antigravity.google/docs/cli/headless/
13. Google developers blog, Gemini CLI → Antigravity CLI: https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
14. Gemini API pricing: https://aistudio.google.com/docs/pricing
15. Antigravity install / accounts: https://antigravity.google/docs/install/
16. Antigravity plans: https://antigravity.google/docs/plans/
17. Antigravity terms: https://antigravity.google/terms/
18. Antigravity usage command: https://antigravity.google/docs/cli/commands/usage/

## Facts observed on this machine

- GitHub CLI `gh` 2.106.1 is signed in as the Founder's account. It is used only for this repository's branch and PR.
- Node 26.13.1, npm 11.20.0 and Python 3.13 are installed. Google Chrome is installed and is used headless for local UI checks.
- The Command Center itself calls no AI provider: no provider CLI, API or account is wired into it.
