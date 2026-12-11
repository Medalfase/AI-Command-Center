# ADR 0002: Knowledge sources (read-only Obsidian vaults)

**Status:** Accepted (Founder, 2026-12-11, by merging PRs 1–3) · **Date:** 2026-12-11 · **Decided by:** the Founder approved reading all five vaults, read-only (2026-12-11)

## Context

The Founder keeps Music Central Intelligence and four other vaults in Obsidian on this Mac and asked that the Command Center read them without changing them.

## Decision

1. **Registry, not code.** `config/knowledge-sources.json` lists each source with an id, a name, a kind and a path. It also records the access the Founder approved and where that approval came from. A source not in the registry is never opened. Adding a source means adding one entry.
2. **Kinds.**
   - `mci` (Music Central Intelligence) reads only `projects/README.md`, `projects/<slug>/README.md`, `founder/DECISION_QUEUE.md` and `executive/reports/*.md`. It has its own section on the Knowledge screen.
   - `notes` (any other vault) lists Markdown notes only: title, folder, tags, last modified.
3. **Access levels:**
   - `read`: connected.
   - `preview`: file names only, nothing opened.
   - `none`: the folder is never touched.

   The Founder changes access from the Knowledge screen (Connect, Preview only, Revoke). Each change is a `knowledge.access` journal event, and only the Founder may emit one. The journal overrides the registry.
4. **Never read:**
   - dot-folders (`.git`, `.obsidian`, `.env`…), `node_modules`, build output, `var/`, recordings and audio
   - symlinks and anything outside the vault
   - non-Markdown files
   - files whose names suggest secrets
   - files over 512 KB
5. **A folder inside another source is listed once,** under its own entry. `~/Documents/GitHub` holds the Auto-Mixing-Co-Pilot vault, so that vault is skipped inside the GitHub folder.
6. **Secrets and personal data stop the source.** Every file is checked before anything from the source is used: private keys, cloud and API tokens, password or key assignments with real values, US SSNs, and card numbers that pass the checksum. One hit stops the whole source. Nothing from it is shown or cached; only the file names are listed so the Founder can look in Obsidian.
7. **Git is only asked, never changed.** The commands used are `rev-parse`, `log`, `status --porcelain`, `rev-list` and `for-each-ref`, run with `GIT_OPTIONAL_LOCKS=0`. There is no fetch, pull, checkout or stage. Freshness compares the checkout with `refs/remotes/origin/<official branch>` as of the last fetch and says so. A copy on another branch, behind, or with uncommitted changes gets a visible warning.
8. **Vault content stays on this Mac.**
   - The parsed index is cached for 10 minutes in `data/knowledge-index/`, next to the journal. The `data/` folder is git-ignored. Revoking or limiting a source deletes its cache.
   - Vault content never goes into the journal, the repository, tests or committed screenshots. Tests and screenshots use made-up vaults (`packages/server/test/vault-fixture.ts`).

## Consequences

- The detector can give false positives (for example long numeric IDs that pass the card checksum). A false positive stops a vault, which is the safe direction. The Founder can check the named note.
- Plain folders (not git) have no branch to compare with. Each note shows its last-modified date instead.
