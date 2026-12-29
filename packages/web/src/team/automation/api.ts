import { call } from "../api";
import type { Run } from "../types";
import type { Autopilot, BatchDone, ChildDone, Delivery, Firing, ListedAutopilot, Trigger, Wakeup } from "./types";

export type AutopilotBody = Record<string, unknown>;

export interface Detail {
  autopilot: Autopilot;
  triggers: Trigger[];
}

export interface Page {
  limit: number;
  offset: number;
}

/** An empty string asks for all. */
export interface WakeQuery {
  state: string;
  kind: string;
  source: string;
  agentId: string;
  q: string;
  limit: number;
  offset: number;
}

export type WakeRun = Run & { note: string | null; commented: boolean };

export interface AutoApi {
  list(w: string): Promise<ListedAutopilot[]>;
  get(w: string, a: string): Promise<Detail>;
  create(w: string, body: AutopilotBody): Promise<Autopilot & { trigger?: Trigger }>;
  batch(w: string, ids: string[], action: "pause" | "resume" | "archive"): Promise<BatchDone>;
  childDone(w: string, taskId: string): Promise<ChildDone>;
  setChildDone(w: string, taskId: string, body: ChildDone): Promise<ChildDone>;
  patch(w: string, a: string, body: AutopilotBody): Promise<Autopilot>;
  archive(w: string, a: string): Promise<void>;
  addHelper(w: string, a: string, userId: string): Promise<void>;
  removeHelper(w: string, a: string, userId: string): Promise<void>;
  cronPreview(w: string, cron: string, timezone: string): Promise<number[]>;
  createTrigger(w: string, a: string, body: AutopilotBody): Promise<Trigger>;
  patchTrigger(w: string, a: string, g: string, body: AutopilotBody): Promise<Trigger>;
  deleteTrigger(w: string, a: string, g: string): Promise<void>;
  rotateKey(w: string, a: string, g: string): Promise<Trigger>;
  setSecret(w: string, a: string, g: string, secret: string): Promise<Trigger>;
  run(w: string, a: string, key: string): Promise<Firing>;
  firings(w: string, a: string, page: Page): Promise<{ firings: Firing[]; total: number }>;
  firing(w: string, a: string, f: string): Promise<Firing>;
  deliveries(w: string, a: string, page: Page): Promise<{ deliveries: Delivery[]; total: number }>;
  delivery(w: string, a: string, d: string): Promise<Delivery>;
  replay(w: string, a: string, d: string, key: string): Promise<Delivery>;
  wakeups(w: string, taskId: string): Promise<Wakeup[]>;
  allWakeups(w: string, query: WakeQuery): Promise<{ wakeups: Wakeup[]; total: number }>;
  createWakeup(w: string, taskId: string, body: AutopilotBody): Promise<Wakeup>;
  replaceWakeup(w: string, k: string, body: AutopilotBody): Promise<Wakeup>;
  disableWakeup(w: string, k: string): Promise<Wakeup>;
  restoreWakeup(w: string, k: string): Promise<Wakeup>;
  enableWakeup(w: string, k: string, body: { revision: number; rearm?: boolean }): Promise<Wakeup>;
  wakeNow(w: string, k: string): Promise<void>;
  deleteWakeup(w: string, k: string): Promise<void>;
  wakeRuns(w: string, k: string): Promise<WakeRun[]>;
}

const enc = encodeURIComponent;

export function realAutomation(): AutoApi {
  const ws = (w: string): string => `/workspaces/${enc(w)}`;
  const one = (w: string, a: string): string => `${ws(w)}/autopilots/${enc(a)}`;
  const trigger = (w: string, a: string, g: string): string => `${one(w, a)}/triggers/${enc(g)}`;
  const wake = (w: string, k: string): string => `${ws(w)}/wakeups/${enc(k)}`;
  const paged = (page: Page): string => `?limit=${page.limit}&offset=${page.offset}`;
  return {
    list: async (w) => (await call<{ autopilots: ListedAutopilot[] }>("GET", `${ws(w)}/autopilots`)).autopilots,
    get: (w, a) => call("GET", one(w, a)),
    create: (w, body) => call("POST", `${ws(w)}/autopilots`, body),
    patch: (w, a, body) => call("PATCH", one(w, a), body),
    batch: (w, ids, action) => call("POST", `${ws(w)}/autopilots/batch`, { ids, action }),
    childDone: async (w, t) => (await call<{ childDone: ChildDone }>("GET", `${ws(w)}/tasks/${enc(t)}/wakeups`)).childDone,
    setChildDone: (w, t, body) => call("PUT", `${ws(w)}/tasks/${enc(t)}/child-done`, body),
    archive: (w, a) => call("DELETE", one(w, a)),
    addHelper: (w, a, userId) => call("POST", `${one(w, a)}/collaborators`, { userId }),
    removeHelper: (w, a, userId) => call("DELETE", `${one(w, a)}/collaborators/${enc(userId)}`),
    cronPreview: async (w, cron, timezone) => (await call<{ times: number[] }>("GET", `${ws(w)}/autopilots/cron-preview?cron=${enc(cron)}&timezone=${enc(timezone)}`)).times,
    createTrigger: (w, a, body) => call("POST", `${one(w, a)}/triggers`, body),
    patchTrigger: (w, a, g, body) => call("PATCH", trigger(w, a, g), body),
    deleteTrigger: (w, a, g) => call("DELETE", trigger(w, a, g)),
    rotateKey: (w, a, g) => call("POST", `${trigger(w, a, g)}/rotate-key`, {}),
    setSecret: (w, a, g, secret) => call("PUT", `${trigger(w, a, g)}/secret`, { secret }),
    run: (w, a, key) => call("POST", `${one(w, a)}/run`, {}, { "idempotency-key": key }),
    firings: (w, a, page) => call("GET", `${one(w, a)}/firings${paged(page)}`),
    firing: (w, a, f) => call("GET", `${one(w, a)}/firings/${enc(f)}`),
    deliveries: (w, a, page) => call("GET", `${one(w, a)}/deliveries${paged(page)}`),
    delivery: (w, a, d) => call("GET", `${one(w, a)}/deliveries/${enc(d)}`),
    replay: (w, a, d, key) => call("POST", `${one(w, a)}/deliveries/${enc(d)}/replay`, {}, { "idempotency-key": key }),
    wakeups: async (w, t) => (await call<{ wakeups: Wakeup[] }>("GET", `${ws(w)}/tasks/${enc(t)}/wakeups`)).wakeups,
    allWakeups: (w, query) => call("GET", `${ws(w)}/wakeups?${Object.entries(query).filter(([, value]) => value !== "").map(([key, value]) => `${key}=${enc(String(value))}`).join("&")}`),
    createWakeup: (w, t, body) => call("POST", `${ws(w)}/tasks/${enc(t)}/wakeups`, body),
    replaceWakeup: (w, k, body) => call("PUT", wake(w, k), body),
    disableWakeup: (w, k) => call("POST", `${wake(w, k)}/disable`, {}),
    restoreWakeup: (w, k) => call("POST", `${wake(w, k)}/restore`, {}),
    enableWakeup: (w, k, body) => call("POST", `${wake(w, k)}/enable`, body),
    wakeNow: (w, k) => call("POST", `${wake(w, k)}/trigger`, {}),
    deleteWakeup: (w, k) => call("DELETE", wake(w, k)),
    wakeRuns: async (w, k) => (await call<{ runs: WakeRun[] }>("GET", `${wake(w, k)}/runs`)).runs,
  };
}
