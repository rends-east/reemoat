import { TROUBLE } from "../demoTrouble";
import { AS } from "../demoMachines";
import type { TeamClient } from "../api";
import { ApiError } from "../../http";
import { isOpen, type Agent, type AgentDetail, type Run, type Task } from "../types";
import type { AgentApi, AgentRun } from "./api";
import { filledAgent, shownArgs } from "./model";

const TREE: Record<string, string[]> = {
  "/home/ada": ["work", "notes", "code", "Downloads"],
  "/home/ada/work": ["site", "api", "docs", "scratch"],
  "/home/ada/code": ["reemoat", "dotfiles"],
  "/srv": ["reemoat", "nightly"],
};
const GIT = new Set(["/home/ada/work/site", "/home/ada/work/api", "/home/ada/code/reemoat", "/home/ada/code/dotfiles", "/srv/reemoat"]);

const dirname = (path: string): string | null => {
  const at = path.lastIndexOf("/");
  return at <= 0 ? null : path.slice(0, at);
};

const ARGS: Record<string, string[]> = { g_builder: ["--add-dir", "/srv/shared", "--api-key", "demo-not-a-key"], g_courier: ["--token", "demo-not-a-token"] };

export function demoAgents(deps: {
  me: string;
  agents: AgentDetail[];
  runs: Run[];
  tasks: Task[];
  publish: (event: { kind: "agent.created"; data: Agent }) => void;
  cancel: (runId: string) => Promise<unknown>;
  id: (prefix: string) => string;
}): { agent: AgentApi } & Pick<TeamClient, "agents" | "createAgent" | "archivedAgents" | "restoreAgent"> {
  const { agents } = deps;
  const envs = new Map<string, { env: Record<string, string>; revision: number }>([
    ["g_builder", { env: { NPM_TOKEN: "demo-token", LOG_LEVEL: "debug" }, revision: 3 }],
    ["g_courier", { env: { SMTP_PASSWORD: "demo-password" }, revision: 1 }],
  ]);
  const images = new Map<string, Blob>();
  agents.push({
    id: "g_old", name: "Nightly", machineId: "m_attic", harness: "codex", cwd: "/srv/nightly", instructions: "", online: false, busy: false, archived: true,
    may: { start: false, edit: true, access: true, secrets: true, words: true }, owner: { id: deps.me, name: deps.me }, access: { mode: "private" }, ready: { state: "no", reason: "target_unavailable" },
  });
  for (const agent of agents) agent.args ??= ARGS[agent.id] ?? [];
  if (AS !== null) for (const agent of agents) if (agent.machineId === "m_studio") Object.assign(agent, { cwd: null, ownFolder: true });
  if (AS === "colleague") Object.assign(agents.find((one) => one.id === "g_builder") ?? {}, { access: { mode: "public_to", targets: [{ type: "member", id: "u_mira" }, { type: "member", id: "u_tom" }] }, lacking: ["u_tom"] });

  const find = (id: string): AgentDetail => {
    const found = agents.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such agent");
    return found;
  };
  const read = (agent: AgentDetail): AgentDetail => ({ ...agent, args: agent.may?.secrets === true ? [...(agent.args ?? [])] : shownArgs(agent.args ?? []) });
  const free = (name: string, but: string): void => {
    if (agents.some((one) => one.id !== but && one.archived !== true && one.name === name)) throw new ApiError(409, "name_taken", "another agent here has that name");
  };
  const said = (agent: AgentDetail): AgentDetail => {
    agent.updatedAt = Date.now();
    deps.publish({ kind: "agent.created", data: filledAgent(agent) });
    return read(agent);
  };
  type Sent = Partial<AgentDetail> & { avatarEmoji?: string | null };
  const taken = (agent: AgentDetail, { avatarEmoji, ...patch }: Sent): void => {
    Object.assign(agent, patch);
    if (avatarEmoji !== undefined) agent.avatar = avatarEmoji === null ? null : { emoji: avatarEmoji };
  };
  const ofAgent = (id: string): Run[] => deps.runs.filter((run) => run.agentId === id).sort((a, b) => b.queuedAt - a.queuedAt);
  const open = (run: Run): boolean => isOpen(run.status);

  const api: AgentApi = {
    get: async (_w, id) => read(find(id)),
    patch: async (_w, id, patch) => {
      const agent = find(id);
      if (typeof patch.name === "string") free(patch.name, id);
      const rewrites = (patch.instructions !== undefined && patch.instructions !== agent.instructions) || (patch.starters !== undefined && JSON.stringify(patch.starters) !== JSON.stringify(agent.starters ?? []));
      if (rewrites && agent.may?.words !== true) throw new ApiError(403, "forbidden", "only the machine's owner changes this agent's words");
      taken(agent, patch as Sent);
      return said(agent);
    },
    archive: async (_w, id) => {
      const agent = find(id);
      agent.archived = true;
      for (const run of ofAgent(id).filter(open)) await deps.cancel(run.id);
      return said(agent);
    },
    release: async (_w, id) => {
      const agent = find(id);
      agent.held = null;
      return said(agent);
    },
    cancelRuns: async (_w, id) => {
      const live = ofAgent(id).filter(open);
      for (const run of live) await deps.cancel(run.id);
      return { cancelled: live.length };
    },
    runs: async (_w, id, before, limit) => {
      const all = ofAgent(id);
      const from = before === null ? 0 : all.findIndex((run) => run.id === before) + 1;
      const page = all.slice(from, from + limit).map((run): AgentRun => {
        const task = deps.tasks.find((one) => one.id === run.taskId);
        return {
          ...(TROUBLE && { startedBy: { id: deps.me, name: "Rin" } }),
          id: run.id, status: run.status, agentId: run.agentId, machineId: run.machineId, queuedAt: run.queuedAt, startedAt: run.startedAt, finishedAt: run.finishedAt,
          about: task === undefined ? null : { type: "task", id: task.id, title: task.title }, error: task === undefined ? null : run.error, cause: task === undefined ? null : (run.cause ?? "assign"), usage: task === undefined ? null : (run.usage ?? null), canStop: open(run),
        };
      });
      return { runs: page, next: from + limit < all.length ? (page.at(-1)?.id ?? null) : null };
    },
    env: async (_w, id) => {
      const held = envs.get(find(id).id) ?? { env: {}, revision: 0 };
      return { env: { ...held.env }, revision: held.revision };
    },
    putEnv: async (_w, id, env, revision) => {
      const agent = find(id);
      const held = envs.get(id) ?? { env: {}, revision: 0 };
      if (revision !== held.revision) throw new ApiError(409, "revision_conflict", "the environment was changed by somebody else");
      const next = Object.fromEntries(Object.entries(env).flatMap(([key, value]) => (value !== "****" ? [[key, value]] : held.env[key] === undefined ? [] : [[key, held.env[key]]])));
      envs.set(id, { env: next, revision: revision + 1 });
      agent.envKeys = Object.keys(next).length;
      said(agent);
      return { keys: Object.keys(next), revision: revision + 1 };
    },
    avatar: async (_w, id) => {
      const image = images.get(id);
      if (image === undefined) throw new ApiError(404, "not_found", "No image");
      return image;
    },
    putAvatar: async (_w, id, image) => {
      images.set(id, image);
      const agent = find(id);
      agent.avatar = { image: deps.id("e") };
      said(agent);
    },
    deleteAvatar: async (_w, id) => {
      const agent = find(id);
      images.delete(id);
      agent.avatar = null;
      said(agent);
    },
    folders: async (_machine, path) => {
      if (path === null) return { path: null, roots: ["/home/ada", "/srv"], recent: ["/home/ada/work/site", "/srv/reemoat", "/home/ada", "/home/ada/notes"] };
      const clean = path.replace(/(.)\/+$/, "$1");
      const names = TREE[clean];
      if (names === undefined && !/^\/(home\/ada|srv)(\/|$)/.test(clean)) throw new ApiError(404, "not_found", "No such folder on this machine");
      const parent = clean === "/home/ada" || clean === "/srv" ? null : dirname(clean);
      return { path: clean, parent, entries: (names ?? []).map((name) => ({ name, path: `${clean}/${name}`, isGitRepo: GIT.has(`${clean}/${name}`) })) };
    },
    models: async () => ({ claude: [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }], codex: [{ id: "default", name: "Default" }] }),
  };

  return {
    agent: api,
    agents: async () => agents.filter((one) => one.archived !== true).map(filledAgent),
    createAgent: async (_w, input) => {
      free(input.name, "");
      const { avatarEmoji, ...rest } = input;
      const agent: AgentDetail = {
        ...rest, cwd: input.cwd ?? null, id: deps.id("g"), instructions: input.instructions ?? "", online: true, busy: false, args: input.args ?? [], envKeys: 0, load: "idle", ready: { state: "ok", reason: null },
        may: { start: true, edit: true, access: true, secrets: true, words: true }, owner: { id: deps.me, name: deps.me }, avatar: avatarEmoji ? { emoji: avatarEmoji } : null,
      };
      agents.push(agent);
      deps.publish({ kind: "agent.created", data: filledAgent(agent) });
      return read(agent);
    },
    archivedAgents: async () => agents.filter((one) => one.archived === true).map(filledAgent),
    restoreAgent: async (_w, id, machineId) => {
      const agent = find(id);
      free(agent.name, id);
      Object.assign(agent, { archived: false, machineId, online: true, ready: { state: "ok", reason: null } });
      said(agent);
      return filledAgent(agent);
    },
  };
}
