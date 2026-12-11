// Read-only GitHub link (see docs/adr/0004-github-read-only.md).
// The repository list is a preview: names and the facts GitHub shows in a list. A repository is
// opened only after the Founder connects it, and the Founder can revoke it at any time.

/** read = connected (read-only). none = not connected or revoked. */
export type RepoAccess = 'none' | 'read';

/** One row of the repository list. Nothing beyond what GitHub's list shows. */
export interface RepoListing {
  fullName: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  description?: string;
  defaultBranch: string;
  pushedAt?: string;
  htmlUrl: string;
}

export type CheckState = 'passing' | 'failing' | 'running' | 'none' | 'unknown';

/** Real status of one connected repository, read from GitHub (never written). */
export interface RepoStatus {
  fullName: string;
  private: boolean;
  archived: boolean;
  description?: string;
  defaultBranch: string;
  htmlUrl: string;
  pushedAt?: string;
  lastCommit?: { sha: string; message: string; author?: string; date?: string };
  openPulls: { number: number; title: string; draft: boolean; updatedAt?: string }[];
  /** True when there were more open pull requests than were fetched. */
  morePulls?: boolean;
  /** Open issues, not counting pull requests. Undefined when it cannot be told apart. */
  openIssues?: number;
  checks: { state: CheckState; passed: number; failed: number; running: number; total: number };
  /** One-word summary for the Projects panel. */
  health: 'failing' | 'active' | 'quiet' | 'archived' | 'unknown';
  fetchedAt: string;
  /** True when this came from the local cache in data/github-cache. */
  cached?: boolean;
  /** Fields hidden because they looked like a secret or personal data. */
  hidden?: string[];
  error?: string;
}

export interface GithubAccountView {
  /** gh = the GitHub CLI on this Mac. fixture = made-up repositories for tests and screenshots. off = turned off. */
  mode: 'gh' | 'fixture' | 'off';
  login?: string;
  /** Plain-words reason when GitHub cannot be reached (gh missing, signed out, offline). */
  problem?: string;
}
