export type PullState = "open" | "draft" | "closed" | "merged";

export interface Checks {
  available: boolean;
  stale: boolean;
  conclusion: "passed" | "failed" | "pending" | null;
  total: number;
  passed: number;
  failed: number;
  running: number;
  failedNames: string[];
}

export interface Pull {
  id: string;
  provider: string;
  repo: string;
  number: number;
  title: string;
  state: PullState;
  url: string;
  branch: string;
  author: string;
  additions: number | null;
  deletions: number | null;
  changedFiles: number | null;
  checks: Checks;
  mergeable: string | null;
  mergeState: string | null;
  source: "manual" | "title" | "branch" | "run" | "auto";
}

export interface AutoComplete {
  state: "none" | "terminal" | "workspace_disabled" | "issue_disabled" | "at_target" | "waiting" | "not_merged" | "all_merged";
  pullIds: string[];
  targetStatus: string | null;
  enabled: boolean;
  issueDisabled: boolean;
}

export interface TaskPulls {
  pulls: Pull[];
  autoComplete: AutoComplete;
  autoLink: { active: boolean; reason: string | null };
}

/** One task and pull request of the workspace's summary. */
export interface PullPair {
  taskId: string;
  id: string;
  state: PullState;
  number: number;
  title: string;
  url: string;
}

export interface Connection {
  id: string;
  provider: string;
  instanceUrl: string;
  account: string;
  webhookPath: string;
  createdAt: number;
  lastDeliveryAt: number | null;
  lastPolledAt: number | null;
  problem: string | null;
}

export interface Connections {
  connections: Connection[];
  configured: boolean;
  canManage: boolean;
}

export interface Connected {
  connection: Connection;
  webhookSecret: string;
}

export interface Repo {
  url: string;
  description?: string;
  sparsePaths?: string[];
}

export type MergeStatus = "in_progress" | "in_review" | "done" | "none";

export interface GithubSettings {
  enabled: boolean;
  autoLink: boolean;
  sidebar: boolean;
  /** Not told to a guest. */
  mergeStatus?: MergeStatus;
}

export interface Resource {
  id: string;
  url: string;
  ref: string | null;
  defaultBranch: string | null;
  sparsePaths: string[] | null;
  label: string | null;
}

export interface ResourceBody {
  type: "repo";
  url: string;
  ref: string | null;
  defaultBranch: string | null;
  sparsePaths: string[] | null;
  label: string | null;
}
