import { peopleOf } from "@reemoat/protocol";
import { applyView, DEFAULT_DEFINITION, readDefinition, shownTasks, type TeamPin, type TeamView, type ViewDefinition, type ViewPreferences } from "@reemoat/protocol";
import { ApiError } from "../../http";
import type { Task } from "../types";
import type { ViewsApi } from "./api";

type Told = { kind: "view.changed" | "view.deleted"; data: { id: string } } | { kind: "pins.changed" | "view_preferences.changed"; data: Record<string, never> };

export function demoViews(me: string, tasks: readonly Task[], publish: (event: Told) => void, statuses?: () => readonly string[]): ViewsApi {
  const now = Date.now();
  const made = (id: string, name: string, visibility: TeamView["visibility"], ownerId: string, definition: Partial<ViewDefinition>): TeamView => ({
    id, name, scope: "workspace", projectId: null, qualifier: null, visibility, ownerId, revision: 1, definition: { ...DEFAULT_DEFINITION, ...definition }, createdAt: now, updatedAt: now,
  });
  const views: TeamView[] = [
    made("v_urgent", "Urgent and high", "workspace", me, { layout: "list", group: "status", filter: { match: "all", rules: [{ field: "priority", values: ["urgent", "high"] }] } }),
    made("v_review", "Waiting for review", "workspace", "u_mira", { layout: "list", filter: { match: "all", rules: [{ field: "status", values: ["in_review", "blocked"] }] } }),
    { ...made("v_own", "My open work", "private", me, { filter: { match: "all", rules: [{ field: "status", values: ["todo", "in_progress"] }, { match: "any", rules: [{ field: "priority", values: ["urgent"] }, { field: "priority", values: ["high"] }] }] } }), scope: "my", qualifier: "any" },
    made("v_dates", "Release dates", "private", me, { layout: "gantt", group: "none", sort: { key: "dueOn", dir: "asc" } }),
  ];
  let pins: TeamPin[] = [{ type: "view", id: "v_urgent", position: 1 }];
  let preferences: ViewPreferences = { order: [], hidden: [], projects: [] };
  let serial = 0;
  const find = (id: string): TeamView => {
    const found = views.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such view");
    return found;
  };
  const checked = (name: string | undefined, definition: unknown): void => {
    if (name !== undefined && (name.trim() === "" || name.length > 80)) throw new ApiError(400, "bad_request", "A name is 1 to 80 characters");
    if (definition === undefined) return;
    const read = readDefinition(definition, statuses?.());
    if (!read.ok) throw new ApiError(400, "bad_request", read.error);
  };
  const pinsChanged = (): void => publish({ kind: "pins.changed", data: {} });
  return {
    list: async () => views.map((one) => ({ ...one })),
    create: async (_w, input) => {
      checked(input.name, input.definition);
      if (input.scope === "my" && input.visibility === "workspace") throw new ApiError(400, "bad_request", "A view of my tasks is private");
      if (views.filter((one) => one.ownerId === me).length >= 100) throw new ApiError(409, "too_many_views", "too many views");
      const view: TeamView = {
        id: `v_new${(serial += 1)}`, name: input.name, scope: input.scope, projectId: input.projectId ?? null, qualifier: input.qualifier ?? null,
        visibility: input.visibility ?? "private", ownerId: me, revision: 1, definition: input.definition, createdAt: Date.now(), updatedAt: Date.now(),
      };
      views.push(view);
      publish({ kind: "view.changed", data: { id: view.id } });
      return { ...view };
    },
    patch: async (_w, id, { expectedRevision, ...patch }) => {
      const view = find(id);
      checked(patch.name, patch.definition);
      if (view.revision !== expectedRevision) throw new ApiError(409, "revision_conflict", "changed meanwhile");
      Object.assign(view, patch, { revision: view.revision + 1, updatedAt: Date.now() });
      publish({ kind: "view.changed", data: { id } });
      return { ...view };
    },
    remove: async (_w, id) => {
      views.splice(views.indexOf(find(id)), 1);
      pins = pins.filter((one) => one.type !== "view" || one.id !== id);
      publish({ kind: "view.deleted", data: { id } });
    },
    tasks: async (_w, id, { today, tz, limit }) => {
      const view = find(id);
      const applied = applyView(tasks, view.definition, { me, myAgents: [], projects: [], subscribed: [], unread: [], today, tz, ...(statuses !== undefined && { statuses: statuses() }), place: view });
      const listed = shownTasks(applied.tasks, view.definition);
      return { tasks: listed.slice(0, limit), total: listed.length };
    },
    preferences: async () => preferences,
    savePreferences: async (_w, next) => {
      preferences = { ...next, projects: next.projects ?? preferences.projects };
      publish({ kind: "view_preferences.changed", data: {} });
      return preferences;
    },
    pins: async () => pins.map((one) => ({ ...one })),
    pin: async (_w, pin) => {
      if (pins.some((one) => one.type === pin.type && one.id === pin.id)) throw new ApiError(409, "already_pinned", "already pinned");
      if (pins.length >= 200) throw new ApiError(409, "too_many_pins", "At most 200 pins");
      pins.push({ ...pin, position: Math.max(0, ...pins.map((one) => one.position)) + 1 });
      pinsChanged();
    },
    unpin: async (_w, pin) => {
      pins = pins.filter((one) => one.type !== pin.type || one.id !== pin.id);
      pinsChanged();
    },
    orderPins: async (_w, order) => {
      pins = order.map((one, index) => ({ type: one.type, id: one.id, position: index + 1 }));
      pinsChanged();
    },
    subscribed: async () => tasks.filter((task) => task.createdBy === me || peopleOf(task).includes(me)).map((task) => task.id),
  };
}
