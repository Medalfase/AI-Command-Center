# Provider capability matrix

**Rule:** a cell is filled in only when it was checked against an official source and the source is cited. Everything else is **UNKNOWN / TO VERIFY**. Nothing here was used, connected or paid for. Last updated 2026-12-10.

| Provider / agent | How it could be driven (official CLI / API / none) | Cost | Terms status | Usage reporting | State |
|---|---|---|---|---|---|
| **Simulation (built in)** | In-process engine in this repo | $0 (no external calls) | n/a, our own code | Exact: the Command Center counts its own simulated steps | ✅ **Working, VERIFIED by tests** |
| Claude (Founder reports a Max plan) | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Not connected |
| ChatGPT (Founder reports Plus) | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Not connected. Today it works by reading reports on GitHub. |
| Gemini (plan TO VERIFY) | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Not connected |
| Grok | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Future (Phase 5) |
| DeepSeek | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Future |
| Perplexity | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | UNKNOWN / TO VERIFY | ⬜ Future |
| Local models (e.g. on the Mac or home PC) | UNKNOWN / TO VERIFY | Electricity only, no fees expected; hardware limits TO VERIFY | Depends on model licence; TO VERIFY per model | Exact (self-hosted, observable) once built | ⬜ Future |

## Facts observed on this machine (not provider claims)

- GitHub CLI `gh` 2.106.1 is installed and signed in as the Founder's account (observed with `gh auth status`). It is used only for this repository's branch and PR.
- Node 26.13.1, npm 11.20.0 and Python 3.13 are installed.

## What must be verified before Phase 3 (research tasks)

For each provider, from official documentation and terms only:

1. Does an official CLI or API exist that can be driven programmatically by a local app?
2. Does using it with the Founder's existing consumer plan cost anything extra, and do the terms allow that use?
3. Does it report usage or remaining quota? If not, the dashboard shows UNKNOWN and no unattended work is allowed.
4. What are its rate limits and failure modes?

Each answer will be recorded here with a link and a date, and **reviewed by the Founder before any account is connected**.
