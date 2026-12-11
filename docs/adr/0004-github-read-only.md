# ADR 0004: GitHub, read-only

**Status:** Proposed · **Date:** 2026-12-11 · **Decided by:** the Founder chose "Connect GitHub, read-only" (2026-12-11)

## Context

The Founder asked that the Command Center list his GitHub repositories, let him approve them one by one, and show their real status in Projects, with nothing written to GitHub. The GitHub sign-in on this Mac (`gh`) has write scopes (`repo`, `workflow`), so "read-only" must be enforced by the app, not assumed from the sign-in.

## Decision

1. **One way out, and it can only read.** All GitHub access goes through one function, `ghGet`, in `packages/server/src/github.ts`. It runs `gh api --method GET <path>` with fixed arguments. The path must match a short allowlist exactly; anything else is refused before `gh` is started. There is no parameter for a method, a body or an extra flag.
2. **The allowlist** (all GET):
   - `user` (who is signed in)
   - `user/repos` (the list, up to 500 repositories)
   - `repos/{owner}/{repo}` (facts about one repository)
   - `repos/{owner}/{repo}/commits?sha={default branch}&per_page=1` (the last commit)
   - `repos/{owner}/{repo}/pulls?state=open` (open pull requests)
   - `repos/{owner}/{repo}/commits/{sha}/check-runs` (check results for the last commit)

   No file contents, no issues text, no secrets, keys, emails, settings or workflow endpoints.
3. **The token is never handled.** The app never asks `gh` for the token, never reads it, never stores it. `gh` uses it inside its own process.
4. **The list is a preview.** It shows only what GitHub's list shows: name, private or public, fork, archived, description, last push. No repository is opened for it.
5. **The Founder connects each repository.** Connect and Revoke are Founder commands (`set_repo_access`), journaled as `github.repo_access` with only the repository name and the access. A repository can be connected only if it was in the list GitHub returned. Status is read for connected repositories only. Revoking deletes that repository's cached status at once.
6. **Repository data stays on this Mac.** Lists and statuses are cached for 10 minutes in `data/github-cache/` (git-ignored). Nothing from GitHub is written to the journal, the repository, tests or committed screenshots. Tests, UI checks and screenshots use made-up repositories (`ACC_GITHUB=fixture`).
7. **Real data is marked LIVE**, apart from the demo projects, which are marked SIMULATED. The made-up repositories are marked MADE-UP DATA.
8. **Secret-looking text is hidden.** Descriptions, commit messages and pull request titles pass the same detector as vault notes (ADR 0002). A hit hides that field and says so.
9. **Honest failure.** If `gh` is missing, signed out, offline or rate-limited, the screen says so in plain words and the rest of the app keeps working. `ACC_GITHUB=off` turns the link off.

## Consequences

- The app cannot write to GitHub even though the sign-in could. Tests prove it: every call is `--method GET` on the allowlist, twenty write or off-list attempts are refused without starting `gh`, and the source contains no other method.
- Showing more (issues text, file contents, workflow runs) means adding an endpoint to the allowlist in a reviewed change.
- Status can be up to 10 minutes old; each card says when it was read, and "Read again" refreshes it.
- "Open issues" is GitHub's open count minus open pull requests; with 50 or more open pull requests it is shown as "many".
