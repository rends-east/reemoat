import type { RunUsage } from "../usage/model";
import { call } from "../api";
import { ApiError } from "../../http";
import type { SessionDeps } from "../session/connection";
import type { AgentDetail, RunStatus } from "../types";

export interface AgentRun {
  id: string;
  status: RunStatus;
  agentId: string;
  machineId: string;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** All three null where the reader does not see what it was about. */
  about: { type: "task" | "chat" | "doc"; id: string; title: string } | null;
  error: { code: string; message: string } | null;
  cause: string | null;
  startedBy?: { id: string; name: string } | null;
  canStop?: boolean;
  usage?: RunUsage | null;
}

export interface ModelChoice {
  id: string;
  name: string;
}

export interface FolderEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
}

/** `null` asks for where to start: the machine's roots and the folders it ran in lately; a path for its folders. */
export type Folders = { path: null; roots: string[]; recent: string[] } | { path: string; parent: string | null; entries: FolderEntry[] };

export interface AgentApi {
  get(w: string, id: string): Promise<AgentDetail>;
  patch(w: string, id: string, patch: Record<string, unknown>): Promise<AgentDetail>;
  archive(w: string, id: string): Promise<AgentDetail>;
  /** Takes the provider's hold off. */
  release(w: string, id: string): Promise<AgentDetail>;
  cancelRuns(w: string, id: string): Promise<{ cancelled: number }>;
  runs(w: string, id: string, before: string | null, limit: number): Promise<{ runs: AgentRun[]; next: string | null }>;
  /** Written down by the server each time it is read. */
  env(w: string, id: string): Promise<{ env: Record<string, string>; revision: number }>;
  putEnv(w: string, id: string, env: Record<string, string>, revision: number): Promise<{ keys: string[]; revision: number }>;
  avatar(w: string, id: string): Promise<Blob>;
  putAvatar(w: string, id: string, image: Blob): Promise<void>;
  deleteAvatar(w: string, id: string): Promise<void>;
  /** By runtime, from the person's own machine while it is online. */
  models(machineId: string, sessions: SessionDeps): Promise<Record<string, ModelChoice[]>>;
  /** From the person's own machine while it is online. */
  folders(machineId: string, path: string | null, sessions: SessionDeps): Promise<Folders>;
}

const enc = encodeURIComponent;

async function refused(response: Response): Promise<ApiError> {
  const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  return new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
}

async function live<T>(deps: SessionDeps, method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<T> {
  const sent = { ...deps.auth(), ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) };
  const response = await deps.fetch(path, { method, headers: sent, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const parsed = (await response.json().catch(() => null)) as ({ error?: { code?: string; message?: string } } & Record<string, unknown>) | null;
  if (!response.ok) throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
  return parsed as T;
}

export function realAgents(auth: () => Record<string, string>): AgentApi {
  const one = (w: string, id: string): string => `/workspaces/${enc(w)}/agents/${enc(id)}`;
  const bytes = async (w: string, id: string, init: RequestInit): Promise<Response> => {
    const response = await fetch(`/team/v1${one(w, id)}/avatar`, { ...init, headers: { ...auth(), ...init.headers } });
    if (!response.ok) throw await refused(response);
    return response;
  };
  return {
    get: (w, id) => call("GET", one(w, id)),
    patch: (w, id, patch) => call("PATCH", one(w, id), patch),
    archive: (w, id) => call("POST", `${one(w, id)}/archive`, {}),
    release: (w, id) => call("POST", `${one(w, id)}/release`, {}),
    cancelRuns: (w, id) => call("POST", `${one(w, id)}/cancel-runs`, {}),
    runs: (w, id, before, limit) => call("GET", `${one(w, id)}/runs?limit=${limit}${before === null ? "" : `&before=${enc(before)}`}`),
    env: (w, id) => call("GET", `${one(w, id)}/env`),
    putEnv: (w, id, env, revision) => call("PUT", `${one(w, id)}/env`, { env, revision }),
    // Revalidated with its etag by the browser's own cache.
    avatar: async (w, id) => (await bytes(w, id, { cache: "no-cache" })).blob(),
    putAvatar: async (w, id, image) => void (await bytes(w, id, { method: "PUT", body: image, headers: { "content-type": "application/octet-stream" } })),
    deleteAvatar: async (w, id) => void (await bytes(w, id, { method: "DELETE" })),
    models: async (machineId, deps) => {
      const { token } = await live<{ token: string }>(deps, "POST", "/v1/tokens", {}, { machine: machineId });
      const answer = await live<{ agents: Record<string, { models: ModelChoice[] }> }>(deps, "GET", `/team/v1/machines/${enc(machineId)}/live/agents/capabilities`, { "x-reemoat-machine-token": token });
      return Object.fromEntries(Object.entries(answer.agents).map(([harness, held]) => [harness, held.models.map(({ id, name }) => ({ id, name }))]));
    },
    folders: async (machineId, path, deps) => {
      const { token } = await live<{ token: string }>(deps, "POST", "/v1/tokens", {}, { machine: machineId });
      const base = `/team/v1/machines/${enc(machineId)}/live/fs`;
      const headers = { "x-reemoat-machine-token": token };
      if (path === null) {
        const answer = await live<{ roots: string[]; recent: string[] }>(deps, "GET", `${base}/roots`, headers);
        return { path: null, roots: answer.roots, recent: answer.recent };
      }
      const answer = await live<{ path: string | null; parent: string | null; entries: FolderEntry[] }>(deps, "GET", `${base}/list?path=${enc(path)}`, headers);
      return { path: answer.path ?? path, parent: answer.parent, entries: answer.entries.map(({ name, path: at, isGitRepo }) => ({ name, path: at, isGitRepo })) };
    },
  };
}
