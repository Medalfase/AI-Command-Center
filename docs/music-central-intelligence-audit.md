# Music Central Intelligence: read-only audit (Phase 0)

**Source:** Medalfase/Music-Central-Intel, branch `main`, commit c89da0c, read 2026-12-11. Nothing was written to that repository.

**Labels:** VERIFIED where read in the source, PROPOSAL otherwise.

## What it is (VERIFIED)

- **A private GitHub repository that is also an Obsidian vault.** It is the Founder's second brain for music projects only, and has been music-only since decision F-14 (2026-12-06). On the Mac it is expected at `~/Projects/Music-Central-Intel`.
- **It also holds the feedback-hub prototype** (`mci/`). That prototype uses only the Python standard library and synthetic data. Nothing is deployed and no model is trained.
- **Structure:**
  - `projects/<slug>/README.md`: one card per project, plus dated `updates/`
  - `projects/README.md`: the index, with a status per project (active, waiting-on-founder, live, paused, unknown, archived)
  - `founder/DECISION_QUEUE.md`: decisions waiting for the Founder
  - `executive/reports/`: reports for the Executive Director
  - `intelligence/`: cross-project map, shared standards, connection audit
  - `docs/`: architecture, integration register, interfaces
- **Ten music projects are indexed:**
  - Music Central Intel
  - Music Transcriber
  - Live Mixing Copilot
  - Sheet Music Transposer
  - Smart Sheet Music
  - Smart Metronome
  - Smart Theater Pan
  - Musician Marketplace (Callsheet)
  - Hearing Calibration
  - CueReady

  Non-music projects are archived there as history.

## Its own rules that the Command Center must respect (VERIFIED, from VAULT_RULES.md)

- **Each folder has one allowed writer.** A project's sessions write only their own project folder. `founder/` records a decision only when the Founder actually made it.
- **Writing conventions:**
  - Statements are labeled VERIFIED or PROPOSAL, with a source.
  - Links are relative Markdown.
  - Commits use `vault(<slug>): ...`.
  - Never force-push.
- **Never stored:** credentials, recordings, user content, other people's personal data.
- **Each project's own repository stays the source of truth.** The vault summarises and links.

## What this means for the Command Center (PROPOSAL)

1. **Read-only link first.** The "Knowledge & Music Central Intelligence" section should read the project index, the cards, the decision queue and the executive reports, and show them with their source and commit. No writes in Phase 2 without a separate Founder approval.
2. **No merge, no migration.** The Command Center gets its own vault for non-music and cross-project knowledge. Music data stays in Music Central Intelligence. Non-music data must not be written into it, because it is music-only by decision F-14.
3. **If writing is ever approved,** the Command Center acts as one more writer under VAULT_RULES.md. It writes only to its own folder or the append-only "Proposed links" list, never to another project's folder, never to `founder/`.
4. **Reuse rather than duplicate.** The decision queue there already models Founder decisions for music projects. The Founder inbox can show those items read-only next to Command Center approvals, clearly marked with their origin.
5. **Evidence labels align.** The vault's VERIFIED / PROPOSAL map onto the Command Center's VERIFIED / DOCUMENTED ONLY. Keep the original label when displaying vault content.
6. **The access path is UNKNOWN until chosen.** Both options below need Founder approval before connecting:
   - a local checkout on the Mac: free, but works only while the Mac is awake
   - the GitHub API with a read-only token scoped to that one repository: needed for any cloud phase

## Open questions for the Founder

- Is the vault checked out on this Mac, and where? The README expects `~/Projects/Music-Central-Intel`. There is also a `Vault` folder on the Desktop that was not opened.
- May the Command Center read it locally, read-only, in Phase 2?
