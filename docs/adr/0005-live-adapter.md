# ADR 0005: Live AI adapter (Gemini through the Antigravity CLI), switched off

**Status:** Built and tested against fake CLIs only. Switched **off**. · **Date:** 2026-12-11 · **Decided by:** the Founder approved the pilot plan ([live-pilot-plan.md](../live-pilot-plan.md), PR 6) and asked to keep the project moving (2026-12-11).

## Context

The pilot plan picked Google's official Antigravity CLI (`agy`) on the Founder's Gemini Pro plan as the first live agent, at $0. This ADR records how the adapter is built so that nothing reaches Gemini unless the Founder approves that one run.

## Decision

1. **Off by default.** The server runs live AI only when started with `ACC_LIVE=antigravity`, and never on a test harness (`ACC_COMMAND_ACTOR=automated-check`). While off, the live agent is not even registered and every live request is refused with "Live AI is switched off. Nothing was sent anywhere."
2. **One approval is one run.** The Founder writes the prompt on a task he created and asks for approval (`request_live_session`). That creates a `background_session` approval holding the exact prompt, the time limit and `runs: 1`. Only the Founder's approval starts it. The validator refuses a start unless the approval is approved and unused; agents cannot request one; only the system can journal a start; a second run needs a new approval. A restart never resumes or replays an approval.
3. **Limits (code, not settings):** one session at a time, 5 minutes each, at most 3 a day and 5 in the whole pilot (then the Founder decides go or no-go), prompt up to 4,000 characters, output up to 256 KB.
4. **Pause All wins.** Pause All, disabling the agent, or the Founder's Stop sends the program a stop signal and forces it to quit after 5 seconds. Nothing starts or is requested while paused.
5. **$0.** A live agent can never record a cost above $0 (refused by the validator). The CLI starts with `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_GENAI_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GH_TOKEN` and `GITHUB_TOKEN` removed, so only the plan sign-in can be used. Quota is read with `agy usage --json` before and after; a used-up quota refuses the start; if the provider reports credits used after a run, everything is paused and the session is marked ALERT.
6. **Privacy guard.** Only the Founder's own prompt is sent: no task history, no vault, no repository, no files. The prompt is refused if it contains anything that looks like a secret, an email address, a phone number, a file path on the Mac, an Obsidian link or a private network address. It is checked when requested and again just before it runs. A live agent with any vault in its permissions cannot start. Simulated tasks cannot be sent.
7. **Sandbox.** The CLI runs with fixed arguments (`-p <prompt> --output-format text`), no shell, in an empty throwaway folder that is deleted afterwards. Which flag turns off its file and shell tools is **TO VERIFY** at install.
8. **Evidence.** Prompt, output, errors and both usage readings are saved in the git-ignored `data/live-sessions/<id>/`. The journal records the facts (started, how it ended, exit code, duration). "It ran and exited normally" is VERIFIED by the system; the answer itself is UNTESTED (the agent's own claim). The task then waits for the Founder's acceptance.
9. **Labels.** Every live event has source `live`; the agent is "Gemini (live)"; the UI shows a red LIVE AI tag on its requests and panel. The four simulated agents are unchanged.

## Consequences

- The adapter code is in `packages/server/src/live/` (`antigravity.ts`, `session.ts`, `privacy.ts`); rules in `packages/shared/src/live.ts` and the validator.
- 17 tests in `packages/server/test/live.test.ts` prove the rules, including a run of the real adapter against a fake `agy` program. No test can reach Google.
- **Checked at install (2026-12-11, agy 1.5.29, read-only):** the Founder is signed in; `agy usage --json` works without a terminal and reports `command.data.groups[].buckets[].remaining_fraction` and `reset_time` (Gemini 100% of the 5-hour and weekly limits). The parser reads the Gemini group only. `useG1Credits` (Use AI Credits) is not set, so it is off (the default).
- **Still TO VERIFY on the first approved run:** the tool-disabling flag, and a reported bug where `agy -p` prints nothing or hangs when its output is not a terminal (the adapter would then record "printed nothing" or a timeout, never a false success).
- Turning it on is the Founder's step: install and sign in to `agy`, set AI Credit Overages to Never, then restart the server with `ACC_LIVE=antigravity`.
