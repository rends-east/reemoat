import { call } from "../api";
import type { Account, AccountScope, App, AppBody, AppCall, AppLevel, AppLink, AppRules, TaskRequest } from "./types";

export interface AppsApi {
  list(w: string): Promise<App[]>;
  create(w: string, body: AppBody): Promise<App>;
  patch(w: string, id: string, body: AppBody): Promise<App>;
  remove(w: string, id: string): Promise<void>;
  accounts(w: string): Promise<Account[]>;
  /** With `requestId`, finishing also lets the agent of that wish use the account. */
  begin(w: string, serverId: string, scope: AccountScope, requestId?: string): Promise<{ signinId: string; url: string }>;
  finish(w: string, signinId: string, answer: { state: string; code: string }): Promise<Account>;
  disconnect(w: string, accountId: string): Promise<void>;
  rules(w: string, accountId: string, rules: Partial<AppRules>): Promise<Account>;
  allow(w: string, accountId: string, agentId: string, on: boolean): Promise<void>;
  calls(w: string, accountId: string, limit: number, offset: number): Promise<AppCall[]>;
  taskCalls(w: string, taskId: string): Promise<AppCall[]>;
  taskRequests(w: string, taskId: string): Promise<TaskRequest[]>;
  reject(w: string, requestId: string, reason: string): Promise<void>;
  links(w: string, agentId: string): Promise<AppLink[]>;
  /** Gives the app to the agent, or changes the link it has. */
  put(w: string, agentId: string, serverId: string, wanted: { enabled?: boolean; scope?: AccountScope; level?: AppLevel }): Promise<AppLink>;
}

const enc = encodeURIComponent;

export function realApps(): AppsApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  const account = (w: string, c: string): string => `${ws(w)}/accounts/${enc(c)}`;
  return {
    list: async (w) => (await call<{ servers: App[] }>("GET", `${ws(w)}/servers`)).servers.filter((one) => one.kind === "app"),
    create: (w, body) => call("POST", `${ws(w)}/servers`, { ...body, kind: "app" }),
    patch: (w, id, body) => call("PATCH", `${ws(w)}/servers/${enc(id)}`, body),
    remove: (w, id) => call("DELETE", `${ws(w)}/servers/${enc(id)}`),
    accounts: async (w) => (await call<{ accounts: Account[] }>("GET", `${ws(w)}/accounts`)).accounts,
    begin: (w, s, scope, requestId) => call("POST", `${ws(w)}/servers/${enc(s)}/signins`, { scope, requestId }),
    finish: (w, i, answer) => call("POST", `${ws(w)}/signins/${enc(i)}/finish`, answer),
    disconnect: (w, c) => call("DELETE", account(w, c)),
    rules: (w, c, rules) => call("PATCH", account(w, c), { rules }),
    allow: (w, c, a, on) => call(on ? "PUT" : "DELETE", `${account(w, c)}/agents/${enc(a)}`),
    calls: async (w, c, limit, offset) => (await call<{ calls: AppCall[] }>("GET", `${account(w, c)}/calls?limit=${limit}&offset=${offset}`)).calls,
    taskCalls: async (w, t) => (await call<{ calls: AppCall[] }>("GET", `${ws(w)}/tasks/${enc(t)}/app-calls`)).calls,
    taskRequests: async (w, t) => (await call<{ requests: TaskRequest[] }>("GET", `${ws(w)}/tasks/${enc(t)}/app-requests`)).requests,
    reject: (w, q, reason) => call("POST", `${ws(w)}/connect-requests/${enc(q)}/reject`, reason === "" ? {} : { reason }),
    links: async (w, a) => (await call<{ links: AppLink[] }>("GET", `${ws(w)}/agents/${enc(a)}/servers`)).links.filter((one) => one.scope !== undefined),
    put: (w, a, s, wanted) => call("PUT", `${ws(w)}/agents/${enc(a)}/servers/${enc(s)}`, wanted),
  };
}
