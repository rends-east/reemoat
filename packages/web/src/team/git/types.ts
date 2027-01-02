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
  state: "none" | "terminal" | "workspace_disabled" | "issue_disabled" | "not_in_workflow" | "at_target" | "waiting" | "not_merged" | "all_merged";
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
  repositories?: number;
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

export type MergeStatus = string;

export interface GithubSettings {
  enabled: boolean;
  autoLink: boolean;
  sidebar: boolean;
  agentsAs?: AgentsAs;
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

export type Provider = "github" | "gitlab" | "gitea" | "forgejo";

export interface ConnectInput {
  provider: Provider;
  instanceUrl?: string;
  token: string;
}

export interface Installation {
  id: string;
  installationId?: number;
  account: string;
  accountType: string;
  avatarUrl: string;
  createdAt: number;
  connectedBy: string | null;
  missingPermissions?: string[];
  permissionsUrl?: string;
  settingsUrl?: string;
  repositories?: number;
  lastPolledAt?: number | null;
  problem?: string | null;
}

export type AgentsAs = "app" | "machine";

export interface GithubAgents {
  as: AgentsAs;
  bot: string;
  ready: boolean;
  appLacks: string[];
  permissionsUrl?: string;
}

export interface Installations {
  installations: Installation[];
  agents?: GithubAgents;
  configured: boolean;
  browse: boolean;
  canManage: boolean;
}

export interface GithubApp {
  name: string;
  slug: string;
  url: string;
  owner: string | null;
  madeBy: string | null;
  madeAt: number | null;
  from: "page" | "settings";
  problem?: string;
}

export interface GithubAppAnswer {
  app: GithubApp | null;
  canMake: boolean;
  appLacks?: string[];
  permissionsUrl?: string;
}

export interface InstallationRepo {
  fullName: string;
  htmlUrl: string;
  cloneUrl: string;
  sshUrl: string;
  description: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
}

export interface InstallationRepos {
  repositories: InstallationRepo[];
  nextPage: number | null;
}

export interface SetupBody {
  state: string;
  code?: string;
  installationId?: number | string;
}

export interface InstallationChoice {
  installationId: number;
  account: string;
  accountType: string;
  avatarUrl: string;
}

export type SetupAnswer = { connected: Installation } | { installUrl: string } | { authorizeUrl: string } | { choices: InstallationChoice[]; proof: string };

export type RepoState = "followed" | "waiting" | "unseen" | "failing" | "none";

export interface ListedRepo {
  url: string;
  name: string;
  host: string;
  provider: string | null;
  source: { kind: "installation" | "connection"; id: string; account: string } | null;
  state: RepoState;
}

export interface AllowEntry {
  entry: string;
  from: "page" | "settings";
  addedAt: number | null;
}
