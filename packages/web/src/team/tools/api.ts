import { call } from "../api";
import type { Server, ServerBody, ServerLink } from "./types";

export interface ToolApi {
  /** The library, or with `agentId` the agent's own. */
  list(w: string, agentId?: string): Promise<Server[]>;
  create(w: string, body: ServerBody): Promise<Server>;
  patch(w: string, id: string, body: ServerBody): Promise<Server>;
  remove(w: string, id: string): Promise<void>;
  /** Which agents have it. */
  agents(w: string, id: string): Promise<string[]>;
  links(w: string, agentId: string): Promise<ServerLink[]>;
  /** Gives it, or switches the one the agent has. */
  put(w: string, agentId: string, serverId: string, enabled?: boolean): Promise<ServerLink>;
  take(w: string, agentId: string, serverId: string): Promise<void>;
  accept(w: string, agentId: string, serverId: string, content: number): Promise<ServerLink>;
}

const enc = encodeURIComponent;

export function realTools(): ToolApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}/servers`;
  const given = (w: string, a: string): string => `/workspaces/${enc(w)}/agents/${enc(a)}/servers`;
  return {
    list: async (w, a) => (await call<{ servers: Server[] }>("GET", a === undefined ? ws(w) : `${ws(w)}?agentId=${enc(a)}`)).servers.filter((one) => one.kind !== "app"),
    create: (w, body) => call("POST", ws(w), body),
    patch: (w, id, body) => call("PATCH", `${ws(w)}/${enc(id)}`, body),
    remove: (w, id) => call("DELETE", `${ws(w)}/${enc(id)}`),
    agents: async (w, id) => (await call<{ agents: string[] }>("GET", `${ws(w)}/${enc(id)}/agents`)).agents,
    links: async (w, a) => (await call<{ links: ServerLink[] }>("GET", given(w, a))).links,
    put: (w, a, s, enabled) => call("PUT", `${given(w, a)}/${enc(s)}`, enabled === undefined ? {} : { enabled }),
    take: (w, a, s) => call("DELETE", `${given(w, a)}/${enc(s)}`),
    accept: (w, a, s, content) => call("PUT", `${given(w, a)}/${enc(s)}/accept`, { content }),
  };
}
