# ADR 0003: Permissions, agent health and backups

**Status:** Accepted (Founder, 2026-12-11, by merging PRs 1–3) · **Date:** 2026-12-11

## Permissions

- **Capabilities and scope are separate.**
  - Capabilities (registry) say what an agent *can* do.
  - A scope (Founder) says what it *may* do: kinds of work, projects ('all' or a list), and vaults it may read.
  - A scope can only allow kinds of work the agent is capable of.
- **One check everywhere.** `canTake(state, agent, kind, project)` checks both. Assign to, the simulation and the validator all use it, so they cannot disagree. A refusal names the reason and where to change it.
- **Risky classes** are spending, deploying, deleting or overwriting, a new project, starting a live or background session, and widening permissions.
  - Agents may never carry these out directly; the validator refuses them (`riskOf`).
  - An agent can only request a typed approval.
  - Approving a permission request applies exactly the scope it asked for, as a Founder event that names the approval.
  - The Founder's own edits in Settings are Founder actions and are journaled as such.

## Health

- **The six states are derived from the journal only:** ACTIVE, WAITING, STALLED, PAUSED, DISCONNECTED and UNKNOWN.
  - UNKNOWN means nothing was observed, or the agent is a live agent with no adapter to ask. It is never guessed.
- **Stalls are noticed by a watchdog, not reported by agents.**
  - The watchdog journals `agent.health` events, as `system`, when an agent has work in progress but no journaled action for 45 s, and when it comes back.
  - Pauses and server restarts reset the clock, so they are not mistaken for stalls.
  - Agents cannot emit health events.
- **In the demo, the simulation now and then makes an agent go quiet**, as if it crashed. This happens in the engine only and is not journaled, so the watchdog has something real to notice. A stalled bot greys out and waits at the help desk.

## Backups

- **One file per backup.** It holds every journal event, the settings files and a SHA-256 checksum, and is written to `data/backups/`, which is git-ignored. The backup itself is journaled after the file is written.
- **Restore never overwrites the journal in use.**
  - It refuses an existing database file and a damaged backup.
  - It inserts events with their original sequence numbers, ids and times.
  - A test proves that the restored state equals the original.
- **Switching to a restored database is a manual step:** `ACC_DB=… npm run dev`. That keeps an accidental overwrite impossible.

## Consequences

- Health is only as fresh as the watchdog interval (5 s in the app).
- Live adapters, later, must report their own signs of life into the journal, or their agents stay UNKNOWN.
