import { call } from "../api";
import type { Connected, Connections, PullPair, Resource, ResourceBody, TaskPulls } from "./types";

export interface GitApi {
  connections(w: string): Promise<Connections>;
  connect(w: string, token: string): Promise<Connected>;
  rotateWebhook(w: string, c: string): Promise<Connected>;
  disconnect(w: string, c: string): Promise<void>;
  taskPulls(w: string, taskId: string): Promise<TaskPulls>;
  link(w: string, taskId: string, url: string): Promise<TaskPulls>;
  unlink(w: string, taskId: string, pullId: string): Promise<TaskPulls>;
  setAutoComplete(w: string, taskId: string, disabled: boolean): Promise<TaskPulls>;
  summary(w: string): Promise<PullPair[]>;
  resources(w: string, projectId: string): Promise<Resource[]>;
  addResource(w: string, projectId: string, body: ResourceBody): Promise<Resource>;
  changeResource(w: string, projectId: string, id: string, body: ResourceBody): Promise<Resource>;
  deleteResource(w: string, projectId: string, id: string): Promise<void>;
}

const enc = encodeURIComponent;

export function realGit(): GitApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  const connection = (w: string, c: string): string => `${ws(w)}/git/connections/${enc(c)}`;
  const task = (w: string, t: string): string => `${ws(w)}/tasks/${enc(t)}`;
  const resources = (w: string, p: string): string => `${ws(w)}/projects/${enc(p)}/resources`;
  return {
    connections: (w) => call("GET", `${ws(w)}/git/connections`),
    connect: (w, token) => call("POST", `${ws(w)}/git/connections`, { provider: "github", token }),
    rotateWebhook: (w, c) => call("POST", `${connection(w, c)}/rotate-webhook`, {}),
    disconnect: (w, c) => call("DELETE", connection(w, c)),
    taskPulls: (w, t) => call("GET", `${task(w, t)}/pull-requests`),
    link: (w, t, url) => call("POST", `${task(w, t)}/pull-requests`, { url }),
    unlink: (w, t, id) => call("DELETE", `${task(w, t)}/pull-requests/${enc(id)}`),
    setAutoComplete: (w, t, disabled) => call("PUT", `${task(w, t)}/pr-auto-complete`, { disabled }),
    summary: async (w) => (await call<{ pulls: PullPair[] }>("GET", `${ws(w)}/pull-requests`)).pulls,
    resources: async (w, p) => (await call<{ resources: Resource[] }>("GET", resources(w, p))).resources,
    addResource: (w, p, body) => call("POST", resources(w, p), body),
    changeResource: (w, p, id, body) => call("PUT", `${resources(w, p)}/${enc(id)}`, body),
    deleteResource: (w, p, id) => call("DELETE", `${resources(w, p)}/${enc(id)}`),
  };
}
