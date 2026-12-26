/** Git in memory, answering as the server does. */
import { ApiError } from "../../http";
import { HISTORY } from "../demoData";
import type { Task, Workspace } from "../types";
import type { GitApi } from "./api";
import { isMergeRequest, PROVIDER_NAME } from "./model";
import type { AutoComplete, Checks, Connected, Connection, Installation, InstallationRepo, Pull, Resource, TaskPulls } from "./types";

interface Deps {
  me: string;
  tasks: readonly Task[];
  workspaces(): Promise<Workspace[]>;
  publish(event: { kind: "git.changed"; data: Record<string, never> } | { kind: "pulls.changed"; data: { taskId: string } }): void;
}

const NONE: Checks = { available: true, stale: false, conclusion: null, total: 0, passed: 0, failed: 0, running: 0, failedNames: [] };
const PASSED: Checks = { ...NONE, conclusion: "passed", total: 6, passed: 6 };

export function demoGit({ me, tasks, workspaces, publish }: Deps): GitApi {
  const now = Date.now();
  let serial = 0;
  const id = (prefix: string): string => `${prefix}_demo${(serial += 1)}`;
  const task = (taskId: string): Task => {
    const found = tasks.find((one) => one.id === taskId);
    if (found === undefined) throw new ApiError(404, "not_found", "not found");
    return found;
  };
  const made = (number: number, title: string, more: Partial<Pull> = {}): Pull => ({
    id: `pr_${number}`, provider: "github", repo: "lakeside/app", number, title, state: "open", url: `https://github.com/lakeside/app/pull/${number}`, branch: `work/${number}`, author: "mira",
    additions: 120, deletions: 34, changedFiles: 5, checks: PASSED, mergeable: "mergeable", mergeState: "clean", source: "title", ...more,
  });
  const pulls: Pull[] = [
    made(41, "Rate-limit the sign-in route", { checks: { ...NONE, conclusion: "failed", total: 6, passed: 4, failed: 2, failedNames: ["typecheck", "daemoncheck"] }, mergeable: "conflicting", mergeState: "dirty" }),
    made(42, "Count refused sign-ins", { checks: { ...NONE, conclusion: "pending", total: 6, passed: 3, running: 3 }, mergeState: "unstable", source: "branch" }),
    made(43, "Log the address of a refused sign-in", { state: "draft", mergeState: "draft", checks: { ...PASSED, stale: true }, source: "run" }),
    made(44, "A first try at the limiter", { state: "closed", additions: 0, deletions: 0, changedFiles: 0, source: "manual" }),
    made(45, "Dark palette for settings", { source: "auto" }),
    made(39, "Old colours removed", { state: "merged", source: "title" }),
    made(12, "Publish the release notes", { provider: "gitlab", repo: "lakeside/site", url: "https://gitlab.lakeside.dev/lakeside/site/-/merge_requests/12", mergeState: null, mergeable: null }),
  ];
  const links = new Map<string, string[]>();
  const off = new Set<string>();
  const byNumber = (number: number): Task | undefined => tasks.find((one) => one.number === number);
  const link = (number: number, ...ids: string[]): void => {
    const found = byNumber(number);
    if (found !== undefined) links.set(found.id, ids);
  };
  link(7, "pr_44", "pr_43", "pr_42", "pr_41");
  link(10, "pr_45", "pr_39");
  link(12, "pr_12");
  const first = byNumber(7);
  if (first !== undefined) HISTORY.push({ type: "event", id: "h_pr", taskId: first.id, at: now - 3_600_000, kind: "pr_linked", actor: { type: "person", id: me }, data: { pullId: "pr_44", repo: "lakeside/app", number: 44 } });

  let connections: Connection[] = [
    { id: "gc_demo", provider: "github", instanceUrl: "https://github.com", account: "lakeside-bot", webhookPath: "/team/v1/git/hooks/gc_demo", createdAt: now - 86_400_000, lastDeliveryAt: null, lastPolledAt: now - 60_000, problem: null },
    { id: "gc_demo_lab", provider: "gitlab", instanceUrl: "https://gitlab.lakeside.dev", account: "release-bot", webhookPath: "/team/v1/git/hooks/gc_demo_lab", createdAt: now - 3_600_000, lastDeliveryAt: now - 600_000, lastPolledAt: null, problem: null },
  ];
  const installation = (account: string, accountType: string, more: Partial<Installation> = {}): Installation => ({ id: id("ghi"), installationId: (serial += 1), account, accountType, avatarUrl: "", createdAt: now - 7_200_000, connectedBy: me, ...more });
  let installations: Installation[] = [installation("lakeside", "Organization", { missingPermissions: ["checks"], permissionsUrl: "https://github.com/organizations/lakeside/settings/installations/1" })];
  const seen: InstallationRepo[] = ["app", "daemon", "site", "docs", "infra"].map((name, at) => ({
    fullName: `lakeside/${name}`, htmlUrl: `https://github.com/lakeside/${name}`, cloneUrl: `https://github.com/lakeside/${name}.git`, sshUrl: `git@github.com:lakeside/${name}.git`,
    description: name === "docs" ? "What is written for people." : "", private: at > 1, archived: name === "infra", defaultBranch: "main",
  }));
  const bound = (account: string, accountType: string): Installation => {
    const next = installation(account, accountType);
    installations = [...installations, next];
    publish({ kind: "git.changed", data: {} });
    return next;
  };
  const resources = new Map<string, Resource[]>([["p_daemon", [{ id: "res_demo", url: "git@github.com:lakeside/daemon.git", ref: null, defaultBranch: "main", sparsePaths: null, label: "The daemon" }]]]);

  const answer = async (taskId: string): Promise<TaskPulls> => {
    const of = task(taskId);
    const linked = (links.get(taskId) ?? []).flatMap((one) => pulls.find((pull) => pull.id === one) ?? []);
    const github = (await workspaces())[0]?.github;
    const status = github?.mergeStatus ?? "done";
    const target = status === "none" ? null : status;
    const state: AutoComplete["state"] =
      linked.length === 0 ? "none"
      : of.status === "done" || of.status === "cancelled" ? "terminal"
      : target === null ? "workspace_disabled"
      : off.has(taskId) ? "issue_disabled"
      : of.status === target ? "at_target"
      : linked.some((one) => one.state === "open" || one.state === "draft") ? "waiting"
      : linked.every((one) => one.state === "merged") ? "all_merged" : "not_merged";
    return {
      pulls: linked.map((one) => ({ ...one })),
      autoComplete: { state, pullIds: linked.map((one) => one.id), targetStatus: target, enabled: target !== null, issueDisabled: off.has(taskId) },
      autoLink: connections.length === 0 ? { active: false, reason: "no_integration" } : { active: true, reason: null },
    };
  };
  const changed = (taskId: string): Promise<TaskPulls> => {
    publish({ kind: "pulls.changed", data: { taskId } });
    return answer(taskId);
  };
  const told = (connection: Connection): Connected => {
    publish({ kind: "git.changed", data: {} });
    return { connection, webhookSecret: `demo-secret-${(serial += 1)}-not-a-real-one` };
  };
  const held = (projectId: string): Resource[] => resources.get(projectId) ?? [];
  const resourcesChanged = (projectId: string, next: Resource[]): void => {
    resources.set(projectId, next);
    publish({ kind: "git.changed", data: {} });
  };

  return {
    connections: async () => ({ connections: connections.map((one) => ({ ...one })), configured: true, canManage: true }),
    connect: async (_w, { provider, instanceUrl = "https://github.com", token }) => {
      if (token === "bad") throw new ApiError(400, "token_refused", "the server refused that token");
      if (/\/\/(10|127|192\.168)\./.test(instanceUrl)) throw new ApiError(400, "address_not_allowed", "that address is not one this server may reach");
      const old = connections.find((one) => one.instanceUrl === instanceUrl);
      const next: Connection = { id: old?.id ?? id("gc"), provider, instanceUrl, account: provider === "github" ? "lakeside-bot" : `${PROVIDER_NAME[provider].toLowerCase()}-bot`, webhookPath: "", createdAt: Date.now(), lastDeliveryAt: null, lastPolledAt: null, problem: null };
      next.webhookPath = `/team/v1/git/hooks/${next.id}`;
      connections = [...connections.filter((one) => one.instanceUrl !== instanceUrl), next];
      return told(next);
    },
    startApp: async (_w, mode) => {
      bound(mode === "install" ? "mira" : "lakeside-labs", mode === "install" ? "User" : "Organization");
      return { configured: true, url: null };
    },
    setupApp: async ({ state }) => {
      if (state === "stale") throw new ApiError(400, "invalid_state", "that link is not yours or is out of date");
      if (state === "install") return { installUrl: "https://github.com/apps/reemoat-demo/installations/new" };
      if (state !== "choose") return { connected: bound("mira", "User") };
      return { proof: "demo-proof", choices: [{ installationId: 901, account: "mira", accountType: "User", avatarUrl: "" }, { installationId: 902, account: "lakeside-labs", accountType: "Organization", avatarUrl: "" }] };
    },
    bindApp: async (_proof, installationId) => ({ connected: bound(installationId === 901 ? "mira" : "lakeside-labs", installationId === 901 ? "User" : "Organization") }),
    installations: async () => ({ installations: installations.map((one) => ({ ...one })), configured: true, browse: true, canManage: true }),
    installationRepos: async (_w, _i, page) => ({ repositories: seen.slice((page - 1) * 3, page * 3), repositorySelection: "selected", total: seen.length, nextPage: page * 3 < seen.length ? page + 1 : null }),
    removeInstallation: async (_w, i) => {
      installations = installations.filter((one) => one.id !== i);
      publish({ kind: "git.changed", data: {} });
    },
    rotateWebhook: async (_w, c) => told(connections.find((one) => one.id === c)!),
    disconnect: async (_w, c) => {
      connections = connections.filter((one) => one.id !== c);
      publish({ kind: "git.changed", data: {} });
    },
    taskPulls: async (_w, taskId) => answer(taskId),
    link: async (_w, taskId, url) => {
      task(taskId);
      const known = pulls.find((one) => isMergeRequest(one) && one.url === url.trim());
      if (known !== undefined) {
        if (!(links.get(taskId) ?? []).includes(known.id)) links.set(taskId, [known.id, ...(links.get(taskId) ?? [])]);
        return changed(taskId);
      }
      const match = /^(?:https?:\/\/)?github\.com\/([^/]+\/[^/]+)\/pull\/(\d{1,9})(\/.*)?$/.exec(url);
      if (match === null) throw new ApiError(400, "bad_request", "that is not a pull request's address");
      const number = Number(match[2]);
      let pull = pulls.find((one) => one.repo === match[1] && one.number === number);
      if (pull === undefined) {
        pull = made(number, `Pull request ${number}`, { id: id("pr"), repo: match[1]!, url: `https://github.com/${match[1]}/pull/${number}`, checks: { ...NONE, available: false }, mergeState: null, mergeable: null, source: "manual" });
        pulls.push(pull);
      }
      const now = links.get(taskId) ?? [];
      if (!now.includes(pull.id)) links.set(taskId, [pull.id, ...now]);
      return changed(taskId);
    },
    unlink: async (_w, taskId, pullId) => {
      links.set(taskId, (links.get(taskId) ?? []).filter((one) => one !== pullId));
      return changed(taskId);
    },
    setAutoComplete: async (_w, taskId, disabled) => {
      if (disabled) off.add(taskId);
      else off.delete(taskId);
      return changed(taskId);
    },
    summary: async () =>
      [...links].flatMap(([taskId, ids]) => ids.flatMap((one) => pulls.filter((pull) => pull.id === one).map(({ id, state, number, title, url }) => ({ taskId, id, state, number, title, url })))),
    resources: async (_w, projectId) => held(projectId).map((one) => ({ ...one })),
    addResource: async (_w, projectId, { type: _type, ...body }) => {
      if (held(projectId).some((one) => one.url === body.url && one.ref === body.ref)) throw new ApiError(409, "resource_exists", "the project has that repository already");
      const next = { id: id("res"), ...body };
      resourcesChanged(projectId, [...held(projectId), next]);
      return next;
    },
    changeResource: async (_w, projectId, resourceId, { type: _type, ...body }) => {
      const next = { id: resourceId, ...body };
      resourcesChanged(projectId, held(projectId).map((one) => (one.id === resourceId ? next : one)));
      return next;
    },
    deleteResource: async (_w, projectId, resourceId) => resourcesChanged(projectId, held(projectId).filter((one) => one.id !== resourceId)),
  };
}
