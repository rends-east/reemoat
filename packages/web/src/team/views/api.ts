import type { Task } from "../types";
import type { TeamPin, TeamView, ViewDefinition, ViewPreferences, ViewQualifier, ViewScope, ViewVisibility } from "@reemoat/protocol";
import { call } from "../api";

export interface NewView {
  name: string;
  scope: ViewScope;
  projectId?: string;
  qualifier?: ViewQualifier;
  visibility?: ViewVisibility;
  definition: ViewDefinition;
}

export interface ViewPatch {
  expectedRevision: number;
  name?: string;
  visibility?: ViewVisibility;
  definition?: ViewDefinition;
}

export type PinRef = Pick<TeamPin, "type" | "id">;

export interface ViewsApi {
  list(w: string): Promise<TeamView[]>;
  create(w: string, input: NewView): Promise<TeamView>;
  patch(w: string, id: string, patch: ViewPatch): Promise<TeamView>;
  remove(w: string, id: string): Promise<void>;
  tasks(w: string, id: string, asked: { today: string; tz: string; limit: number }): Promise<{ tasks: Task[]; total: number }>;
  preferences(w: string): Promise<ViewPreferences>;
  savePreferences(w: string, preferences: ViewPreferences): Promise<ViewPreferences>;
  pins(w: string): Promise<TeamPin[]>;
  pin(w: string, pin: PinRef): Promise<void>;
  unpin(w: string, pin: PinRef): Promise<void>;
  orderPins(w: string, pins: PinRef[]): Promise<void>;
  subscribed(w: string): Promise<string[]>;
}

export function realViews(): ViewsApi {
  const at = (w: string, rest: string): string => `/workspaces/${encodeURIComponent(w)}${rest}`;
  const one = (w: string, id: string): string => at(w, `/views/${encodeURIComponent(id)}`);
  return {
    list: async (w) => (await call<{ views: TeamView[] }>("GET", at(w, "/views"))).views,
    create: (w, input) => call("POST", at(w, "/views"), input),
    patch: (w, id, patch) => call("PATCH", one(w, id), patch),
    remove: (w, id) => call("DELETE", one(w, id)),
    tasks: (w, id, { today, tz, limit }) => call("GET", `${one(w, id)}/tasks?${new URLSearchParams({ today, tz, limit: String(limit), shown: "1" }).toString()}`),
    preferences: (w) => call("GET", at(w, "/view-preferences")),
    savePreferences: (w, preferences) => call("PUT", at(w, "/view-preferences"), preferences),
    pins: async (w) => (await call<{ pins: TeamPin[] }>("GET", at(w, "/pins"))).pins,
    pin: async (w, { type, id }) => {
      await call("POST", at(w, "/pins"), { type, id });
    },
    unpin: (w, { type, id }) => call("DELETE", at(w, `/pins/${type}/${encodeURIComponent(id)}`)),
    orderPins: (w, pins) => call("PUT", at(w, "/pins/order"), { pins: pins.map(({ type, id }) => ({ type, id })) }),
    subscribed: async (w) => (await call<{ taskIds: string[] }>("GET", at(w, "/subscribed"))).taskIds,
  };
}
