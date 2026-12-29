/** Git in memory, answering as the server does. */
import { ApiError } from "../../http";
import { HISTORY } from "../demoData";
import type { Task, Workspace } from "../types";
import type { GitApi } from "./api";
import { isMergeRequest, PROVIDER_NAME, refProblem, repoKey, repoName } from "./model";
import type { AllowEntry, AutoComplete, Checks, Connected, Connection, GithubApp, Installation, InstallationRepo, InstallationRepos, Installations, ListedRepo, Pull, Resource, TaskPulls } from "./types";

interface Deps {
  me: string;
  tasks: readonly Task[];
  workspaces(): Promise<Workspace[]>;
  publish(event: { kind: "git.changed"; data: Record<string, never> } | { kind: "pulls.changed"; data: { taskId: string } }): void;
}

const NONE: Checks = { available: true, stale: false, conclusion: null, total: 0, passed: 0, failed: 0, running: 0, failedNames: [] };
const PASSED: Checks = { ...NONE, conclusion: "passed", total: 6, passed: 6 };

/** `?github=` in the demo's address: `none` (an App, nothing connected), `setup` (no App, may make one), `off` (no App, may not), `read` (connected, and the App may only read), else connected. */
export const demoGithub = (): "none" | "setup" | "off" | "read" | "on" => {
  const said = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("github");
  return said === "none" || said === "setup" || said === "off" || said === "read" ? said : "on";
};

export function demoGit({ me, tasks, workspaces, publish }: Deps): GitApi {
  const mode = demoGithub();
  let app: GithubApp | null = mode === "setup" || mode === "off" ? null : { name: "Reemoat lakeside", slug: "reemoat-lakeside", url: "https://github.com/apps/reemoat-lakeside", owner: "lakeside", madeBy: me, madeAt: Date.now() - 86_400_000, from: "page" };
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

  const token = (at: string, provider: string, instanceUrl: string, account: string, more: Partial<Connection> = {}): Connection => ({
    id: at, provider, instanceUrl, account, webhookPath: `/team/v1/git/hooks/${at}`, createdAt: now - 86_400_000, lastDeliveryAt: null, lastPolledAt: now - 120_000, problem: null, ...more,
  });
  let connections: Connection[] = [
    token("gc_demo", "github", "https://github.com", "lakeside-bot"),
    token("gc_demo_home", "gitea", "https://git.home.lan", "lake", { lastDeliveryAt: now - 600_000 }),
    token("gc_demo_lab", "gitlab", "https://gitlab.lakeside.dev", "release-bot", { lastPolledAt: null, problem: "unauthorized" }),
  ];
  const linked = mode === "on" || mode === "read";
  if (mode === "none") connections = [];
  else if (!linked) connections = connections.filter((one) => one.provider !== "github");
  let allowed: AllowEntry[] = [{ entry: "10.0.0.0/8", from: "settings", addedAt: null }, { entry: "git.home.lan", from: "page", addedAt: now - 86_400_000 }];
  const repository = (host: string, fullName: string, description = "", more: Partial<InstallationRepo> = {}): InstallationRepo => ({
    fullName, htmlUrl: `https://${host}/${fullName}`, cloneUrl: `https://${host}/${fullName}.git`, sshUrl: `git@${host}:${fullName}.git`, description, private: false, archived: false, defaultBranch: "main", ...more,
  });
  const home = [repository("git.home.lan", "lake/notes", "Meeting notes.", { private: true }), repository("git.home.lan", "lake/tools"), repository("git.home.lan", "lake/web", "The house site.")];
  const listedNow = async (): Promise<ListedRepo[]> => {
    const workspace = (await workspaces())[0];
    return (workspace?.repos ?? []).map(({ url }) => {
      const [host = "", owner = ""] = (repoKey(url) ?? url).split("/");
      const name = repoName(url);
      const app = host === "github.com" ? installations.find((one) => one.account.toLowerCase() === owner) ?? installations[0] : undefined;
      const own = connections.find((one) => new URL(one.instanceUrl).hostname === host);
      const source: ListedRepo["source"] = app !== undefined ? { kind: "installation", id: app.id, account: app.account } : own === undefined ? null : { kind: "connection", id: own.id, account: own.account };
      const state: ListedRepo["state"] = source === null ? "none" : app === undefined && own?.problem != null ? "failing" : /\/(vault)$/.test(name) ? "unseen" : /\/(site)$/.test(name) ? "waiting" : "followed";
      return { url, name, host, provider: own?.provider ?? (host === "github.com" ? "github" : null), source, state };
    });
  };
  const installation = (account: string, accountType: string, more: Partial<Installation> = {}): Installation => ({
    id: id("ghi"), installationId: (serial += 1), account, accountType, avatarUrl: "", createdAt: now - 7_200_000, connectedBy: me, settingsUrl: `https://github.com/organizations/${account}/settings/installations/${serial}`, ...more,
  });
  let installations: Installation[] = [installation("lakeside", "Organization", { missingPermissions: ["checks"], permissionsUrl: "https://github.com/organizations/lakeside/settings/installations/1", lastPolledAt: now - 120_000 }),
    installation("lakeside-tools", "Organization", { missingPermissions: ["contents", "pull_requests"], permissionsUrl: "https://github.com/organizations/lakeside-tools/settings/installations/2", lastPolledAt: now - 120_000 })];
  if (!linked) installations = [];
  const appLacks = mode === "read" ? ["contents", "pull_requests"] : [];
  const lacks = (): { appLacks: string[]; permissionsUrl?: string } => ({ appLacks: [...appLacks], ...(appLacks.length > 0 && { permissionsUrl: "https://github.com/organizations/lakeside/settings/apps/reemoat-lakeside/permissions" }) });
  // As the server: a write permission is missing only where agents work as the App and the App asks for it.
  const installed = async (): Promise<Installations> => {
    const as = (await workspaces())[0]?.github?.agentsAs ?? "app";
    const list = (await covered(installations)).map(({ missingPermissions = [], permissionsUrl, ...one }) => {
      const missing = missingPermissions.filter((name) => (name !== "contents" && name !== "pull_requests") || (as === "app" && !appLacks.includes(name)));
      return { ...one, ...(missing.length > 0 && { missingPermissions: missing, ...(permissionsUrl !== undefined && { permissionsUrl }) }) };
    });
    if (app === null) return { installations: list, configured: false, browse: true, canManage: true };
    const ready = as === "app" && appLacks.length === 0 && installations.some((one) => !(one.missingPermissions ?? []).includes("contents"));
    return { installations: list, configured: true, browse: true, canManage: true, agents: { as, bot: `${app.slug}[bot]`, ready, ...lacks() } };
  };
  const seen: InstallationRepo[] = ["app", "daemon", "site", "docs", "infra"].map((name, at) => ({
    fullName: `lakeside/${name}`, htmlUrl: `https://github.com/lakeside/${name}`, cloneUrl: `https://github.com/lakeside/${name}.git`, sshUrl: `git@github.com:lakeside/${name}.git`,
    description: name === "docs" ? "What is written for people." : "", private: at > 1, archived: name === "infra", defaultBranch: "main",
  }));
  // "wait" is a server still thinking, "down" a proxy's page while it restarts.
  const stand = async (state: string): Promise<void> => {
    if (state === "wait") await new Promise(() => {});
    if (state === "down") throw new ApiError(502, "http_502", "HTTP 502");
  };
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
    // The master switch governs GitHub alone.
    const muted = github?.enabled === false && linked.length > 0 && linked.every((one) => one.provider === "github");
    const state: AutoComplete["state"] =
      linked.length === 0 ? "none"
      : of.status === "done" || of.status === "cancelled" ? "terminal"
      : muted || target === null ? "workspace_disabled"
      : off.has(taskId) ? "issue_disabled"
      : of.status === target ? "at_target"
      : linked.some((one) => one.state === "open" || one.state === "draft") ? "waiting"
      : linked.every((one) => one.state === "merged") ? "all_merged" : "not_merged";
    return {
      pulls: linked.map((one) => ({ ...one })),
      autoComplete: { state, pullIds: linked.map((one) => one.id), targetStatus: muted ? null : target, enabled: !muted && target !== null, issueDisabled: off.has(taskId) },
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
  const covered = async <T extends { id: string }>(list: readonly T[]): Promise<(T & { repositories: number })[]> => {
    const listed = await listedNow();
    return list.map((one) => ({ ...one, repositories: listed.filter((repo) => repo.source?.id === one.id).length }));
  };
  const paged = (all: readonly InstallationRepo[], page: number, total: number | null): InstallationRepos => ({ repositories: all.slice((page - 1) * 3, page * 3), repositorySelection: "selected", total, nextPage: page * 3 < all.length ? page + 1 : null });
  const reached = (url: string): boolean => {
    const { hostname, port, protocol } = new URL(url);
    if (!/^(10|127|192\.168)\.|\.(lan|local)$/.test(hostname)) return true;
    const at = port === "" ? (protocol === "http:" ? "80" : "443") : port;
    return allowed.some((one) => one.entry === hostname || one.entry === `${hostname}:${at}` || (one.entry === "10.0.0.0/8" && hostname.startsWith("10.")));
  };
  const resourcesChanged = (projectId: string, next: Resource[]): void => {
    resources.set(projectId, next);
    publish({ kind: "git.changed", data: {} });
  };

  return {
    connections: async () => ({ connections: await covered(connections), configured: true, canManage: true }),
    listed: async () => listedNow(),
    connectionRepos: async (_w, c, page) => {
      const one = connections.find((held) => held.id === c);
      if (one === undefined) throw new ApiError(404, "not_found", "not found");
      if (one.problem !== null) throw new ApiError(400, "token_refused", "the server refused that token");
      if (!reached(one.instanceUrl)) throw new ApiError(400, "address_not_allowed", "that address is not one this server may reach");
      const host = new URL(one.instanceUrl).host;
      const all = one.provider === "github" ? seen : host === "git.home.lan" ? home : [repository(host, `${one.account}/app`), repository(host, `${one.account}/docs`)];
      return paged(all, page, one.provider === "github" ? all.length : null);
    },
    allow: async () => allowed.map((one) => ({ ...one })),
    addAllow: async (entry) => {
      if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(entry) || /^(0\.|169\.254\.)/.test(entry)) throw new ApiError(400, "bad_entry", "not a host and port");
      if (allowed.some((one) => one.entry === entry)) throw new ApiError(409, "entry_exists", "listed already");
      allowed = [...allowed, { entry, from: "page", addedAt: Date.now() }];
      return allowed.map((one) => ({ ...one }));
    },
    removeAllow: async (entry) => {
      if (allowed.some((one) => one.entry === entry && one.from === "settings")) throw new ApiError(409, "entry_from_settings", "set by the server's variables");
      allowed = allowed.filter((one) => one.entry !== entry);
    },
    connect: async (_w, { provider, instanceUrl = "https://github.com", token }) => {
      if (token === "bad") throw new ApiError(400, "token_refused", "the server refused that token");
      if (!reached(instanceUrl)) throw new ApiError(400, "address_not_allowed", "that address is not one this server may reach");
      const old = connections.find((one) => one.instanceUrl === instanceUrl);
      const next: Connection = { id: old?.id ?? id("gc"), provider, instanceUrl, account: provider === "github" ? "lakeside-bot" : new URL(instanceUrl).host === "git.home.lan:3000" ? "lake" : `${PROVIDER_NAME[provider].toLowerCase()}-bot`, webhookPath: "", createdAt: Date.now(), lastDeliveryAt: null, lastPolledAt: null, problem: null };
      next.webhookPath = `/team/v1/git/hooks/${next.id}`;
      connections = [...connections.filter((one) => one.instanceUrl !== instanceUrl), next];
      return told(next);
    },
    startApp: async (_w, mode) => {
      bound(mode === "install" ? "mira" : "lakeside-labs", mode === "install" ? "User" : "Organization");
      return { configured: true, url: null };
    },
    setupApp: async ({ state }) => {
      await stand(state);
      if (state === "authorize") return { authorizeUrl: "/team/git/setup?state=demo&code=demo" };
      if (state === "stale") throw new ApiError(400, "invalid_state", "that link is not yours or is out of date");
      if (state === "install") return { installUrl: "https://github.com/apps/reemoat-demo/installations/new" };
      if (state !== "choose") return { connected: bound("mira", "User") };
      return { proof: "demo-proof", choices: [{ installationId: 901, account: "mira", accountType: "User", avatarUrl: "" }, { installationId: 902, account: "lakeside-labs", accountType: "Organization", avatarUrl: "" }] };
    },
    bindApp: async (_proof, installationId) => ({ connected: bound(installationId === 901 ? "mira" : "lakeside-labs", installationId === 901 ? "User" : "Organization") }),
    installations: installed,
    app: async () => ({ app: app === null ? null : { ...app }, canMake: mode !== "off", ...(app !== null && lacks()) }),
    makeApp: async (organization) => {
      if (app !== null) throw new ApiError(409, "github_app_exists", "this server has a GitHub App already");
      if (organization !== null && !/^[A-Za-z0-9-]{1,39}$/.test(organization)) throw new ApiError(400, "bad_organization", "that is not the name of an organisation");
      return { url: "/team/git/app?state=demo&code=demo", manifest: "{}" };
    },
    finishApp: async (state, code) => {
      await stand(state);
      if (code === "stale") throw new ApiError(400, "code_expired", "GitHub's code is used up or out of date");
      if (app !== null) throw new ApiError(409, "github_app_exists", "this server has a GitHub App already");
      app = { name: "Reemoat lakeside", slug: "reemoat-lakeside", url: "https://github.com/apps/reemoat-lakeside", owner: "lakeside", madeBy: me, madeAt: Date.now(), from: "page" };
      publish({ kind: "git.changed", data: {} });
      return { app: { ...app } };
    },
    removeApp: async () => {
      if (app === null) throw new ApiError(404, "not_found", "not found");
      app = null;
      installations = [];
      publish({ kind: "git.changed", data: {} });
    },
    installationRepos: async (_w, _i, page) => paged(seen, page, seen.length),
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
      if (match === null) {
        if (/\/(pulls|-\/merge_requests)\/\d+/.test(url)) throw new ApiError(404, "pull_not_seen", "no account sees it");
        throw new ApiError(400, "bad_request", "that is not a pull request's address");
      }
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
      if (body.ref !== null && refProblem(body.ref) !== null) throw new ApiError(400, "bad_request", "ref is not a name git takes");
      const twin = held(projectId).find((one) => (repoKey(one.url) ?? one.url) === (repoKey(body.url) ?? body.url) && one.ref === body.ref);
      if (twin !== undefined) throw new ApiError(409, twin.url === body.url ? "resource_exists" : "repo_listed", "the project has that repository already");
      const next = { id: id("res"), ...body };
      resourcesChanged(projectId, [...held(projectId), next]);
      return next;
    },
    changeResource: async (_w, projectId, resourceId, { type: _type, ...body }) => {
      if (body.ref !== null && refProblem(body.ref) !== null) throw new ApiError(400, "bad_request", "ref is not a name git takes");
      const next = { id: resourceId, ...body };
      resourcesChanged(projectId, held(projectId).map((one) => (one.id === resourceId ? next : one)));
      return next;
    },
    deleteResource: async (_w, projectId, resourceId) => resourcesChanged(projectId, held(projectId).filter((one) => one.id !== resourceId)),
  };
}
