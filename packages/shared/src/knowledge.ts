// Read-only knowledge sources (Obsidian vaults / git checkouts on this Mac).
// Only titles, statuses and short fields needed for display are sent to the UI;
// nothing from a vault is written to the journal.

/** none = never touched. preview = only file names are listed. read = files are parsed (read-only). */
export type SourceAccess = 'none' | 'preview' | 'read';

export interface KnowledgeSourceConfig {
  id: string;
  name: string;
  /** mci = Music Central Intelligence (projects, decisions, reports); notes = any Obsidian vault (Markdown notes). */
  kind: 'mci' | 'notes';
  /** Absolute path, or one starting with ~/ */
  path: string;
  /** The access the Founder approved when the source was added. Founder actions in the journal override it. */
  access: SourceAccess;
  /** The branch the vault treats as current (e.g. main). */
  officialBranch: string;
  /** Who approved access and when, in plain words. */
  approval?: string;
}

export interface SourceRef { file: string; branch: string; commit: string }

export interface GitFreshness {
  isGit: boolean;
  branch?: string;
  commit?: string;
  commitDate?: string;
  uncommitted?: number;
  officialBranch: string;
  /** Commit of origin/<officialBranch> as last fetched; undefined when unknown. */
  officialCommit?: string;
  officialCommitDate?: string;
  /** How many commits origin/<officialBranch> has that this copy does not (as of the last fetch). */
  behindOfficial?: number;
  lastFetch?: string;
  warnings: string[];
}

export interface KnowledgeProject { name: string; slug?: string; category?: string; status: string; nextStep?: string; repo?: string; lastVerified?: string; source: SourceRef }
export interface KnowledgeDoc { title: string; date?: string; source: SourceRef }
export interface KnowledgeDecision { title: string; source: SourceRef }
export interface KnowledgeNote { title: string; folder: string; modified: string; tags?: string; source: SourceRef }

export interface KnowledgeSourceView {
  id: string;
  name: string;
  kind: 'mci' | 'notes';
  /** Who set the current access: the approval in the registry, or a Founder action in the journal. */
  accessSetBy?: string;
  path: string;
  access: SourceAccess;
  approval?: string;
  readAt?: string;
  freshness?: GitFreshness;
  projects?: KnowledgeProject[];
  decisions?: KnowledgeDecision[];
  /** null when the decision queue file is not in this copy. */
  decisionQueueFile?: string | null;
  reports?: KnowledgeDoc[];
  previewFiles?: string[];
  notes?: KnowledgeNote[];
  noteCount?: number;
  /** Folders that are separate sources of their own, so they are listed there and not here. */
  nestedSources?: string[];
  /** Set when something that looks like a secret or personal data was found: nothing from the source is shown. */
  stopped?: { reason: string; files: string[] };
  /** True when this came from the local cache in data/knowledge-index. */
  cached?: boolean;
  error?: string;
}
