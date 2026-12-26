/** A session as a daemon would send it, for the sections that need one. */

export const workspaceAt = (cwd: string, repoRoot: string | null = null) => ({
  mode: repoRoot === null ? "plain" : "worktree",
  root: cwd,
  requestedCwd: cwd,
  git: repoRoot === null ? null : { repoRoot, commonDir: `${repoRoot}/.git`, branch: "main", createdBranch: null, baseCommit: null },
  plainReason: repoRoot === null ? "not_requested" : null,
  createdAt: 0,
});

export const snapshot = {
  id: "s_1",
  agent: "kimi",
  cwd: "/tmp",
  workspace: workspaceAt("/tmp"),
  status: "running",
  pendingPermissions: [],
  firstSeq: 1,
  lastSeq: 0,
  dropped: 0,
  createdAt: 0,
  lastEventAt: null,
  exit: null,
};
