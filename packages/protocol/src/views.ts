import type { PropertyType, PropertyValue } from "./properties.js";

export const VIEW_LAYOUTS = ["board", "list", "table", "gantt", "lanes"] as const;
export const VIEW_GROUPS = ["status", "assignee", "project", "parent", "none"] as const;
export const VIEW_SORTS = ["manual", "status", "priority", "startOn", "dueOn", "createdAt", "updatedAt", "title"] as const;
export const VIEW_SCOPES = ["workspace", "my", "project"] as const;
export const VIEW_VISIBILITIES = ["private", "workspace"] as const;
export const VIEW_QUALIFIERS = { workspace: ["members", "agents"], project: ["members", "agents"], my: ["assigned", "created", "involved", "awaited", "any"] } as const;
export const VIEW_STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"] as const;
export const VIEW_PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const;
export const FILTER_FIELDS = ["status", "priority", "creator", "label", "assigneeType", "assignee", "project", "projectStatus", "relation", "due", "created", "updated", "working", "unread"] as const;
export const FILTER_ASSIGNEE_TYPES = ["people", "agents", "squads"] as const;
export const FILTER_RELATIONS = ["assigned", "created", "my_agents", "subscribed", "blocked"] as const;
export const FILTER_DUES = ["overdue", "today", "week", "next7", "none"] as const;
export const FILTER_SPANS = ["today", "3d", "7d"] as const;
export const FILTER_PROJECT_STATUSES = ["planned", "in_progress", "paused", "completed", "cancelled"] as const;
export const BUILTIN_VIEWS = ["all", "mine", "working", "subscribed"] as const;
export const VIEW_LIMITS = { name: 80, conditions: 50, values: 500, columns: 50, card: 50, bytes: 128 * 1024, perPerson: 100 } as const;

export const LAYOUT_GROUPS: Record<ViewLayout, readonly ViewGroup[]> = {
  board: ["status", "assignee", "project"],
  list: ["status", "none"],
  table: ["none", "status", "assignee", "project"],
  lanes: ["parent", "project", "assignee"],
  gantt: ["none"],
};

export type ViewLayout = (typeof VIEW_LAYOUTS)[number];
export type ViewGroup = (typeof VIEW_GROUPS)[number];
export type ViewSort = (typeof VIEW_SORTS)[number];
export type ViewScope = (typeof VIEW_SCOPES)[number];
export type ViewVisibility = (typeof VIEW_VISIBILITIES)[number];
export type ViewQualifier = "members" | "agents" | "assigned" | "created" | "involved" | "awaited" | "any";
export type FilterField = (typeof FILTER_FIELDS)[number];
export type FilterValue = string | { from: string; to: string };
export type PropField = `prop:${string}`;

export const propField = (id: string): PropField => `prop:${id}`;
export const propId = (field: string): string | null => (field.startsWith("prop:") ? field.slice(5) : null);

export interface FilterCondition<F extends string = FilterField | PropField> {
  field: F;
  values: FilterValue[];
  not?: boolean;
}

export interface FilterGroup<F extends string = FilterField | PropField> {
  match: "all" | "any";
  rules: FilterCondition<F>[];
}

export interface ViewFilter<F extends string = FilterField | PropField> {
  match: "all" | "any";
  rules: (FilterCondition<F> | FilterGroup<F>)[];
}

export interface ViewDefinition {
  layout: ViewLayout;
  group: ViewGroup | PropField;
  sort: { key: ViewSort | PropField; dir: "asc" | "desc" };
  filter: ViewFilter;
  hidden: string[];
  columns: { id: string; width: number }[];
  card: string[];
  subtasks: boolean;
  hideSubtasks?: boolean;
}

export interface ViewPlace {
  scope: ViewScope;
  projectId?: string | null;
  qualifier?: ViewQualifier | null;
}

export interface TeamView {
  id: string;
  name: string;
  scope: ViewScope;
  projectId: string | null;
  qualifier: ViewQualifier | null;
  visibility: ViewVisibility;
  ownerId: string;
  revision: number;
  definition: ViewDefinition;
  createdAt: number;
  updatedAt: number;
}

export interface TeamPin {
  type: "task" | "project" | "view";
  id: string;
  position: number;
}

export interface ViewPreferences {
  order: string[];
  hidden: string[];
  projects: string[];
}

export const DEFAULT_DEFINITION: ViewDefinition = {
  layout: "board",
  group: "status",
  sort: { key: "manual", dir: "asc" },
  filter: { match: "all", rules: [] },
  hidden: ["cancelled"],
  columns: [],
  card: [],
  subtasks: false,
};

export interface ViewProperty {
  id: string;
  type: PropertyType;
  options: readonly { id: string }[];
  archived?: boolean;
}

export interface ViewTask {
  id: string;
  number: number;
  title: string;
  status: string;
  priority: string;
  agentId: string | null;
  personId: string | null;
  squadId?: string | null;
  projectId: string | null;
  parentId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  startOn: string | null;
  dueOn: string | null;
  position: number;
  labelIds: readonly string[];
  properties?: Readonly<Record<string, PropertyValue>>;
  waiting: boolean;
  awaits?: readonly string[];
  run: { status: string } | null;
  category?: string;
}

export const peopleOf = (task: { personId: string | null }): readonly string[] => (task.personId === null ? [] : [task.personId]);

export interface ViewContext {
  me: string;
  statuses?: readonly string[];
  myAgents: Iterable<string>;
  projects: readonly { id: string; status: string }[];
  subscribed: Iterable<string>;
  unread: Iterable<string>;
  today: string;
  tz: string;
  properties?: readonly ViewProperty[];
  place?: ViewPlace | null;
}

export interface ViewSection<T> {
  key: string;
  tasks: T[];
  hidden?: boolean;
}

export interface Applied<T> {
  tasks: T[];
  groups: ViewSection<T>[];
}

const DAY_MS = 86_400_000;

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
}

export const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

function zone(tz: string): Intl.DateTimeFormat {
  const options = { hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" } as const;
  try {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: tz });
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
  }
}

function wall(format: Intl.DateTimeFormat, at: number): number {
  const part: Record<string, number> = {};
  for (const one of format.formatToParts(at)) part[one.type] = Number(one.value);
  return Date.UTC(part["year"] ?? 0, (part["month"] ?? 1) - 1, part["day"] ?? 1, part["hour"] ?? 0, part["minute"] ?? 0, part["second"] ?? 0);
}

export const dayIn = (tz: string, at: number): string => new Date(wall(zone(tz), at)).toISOString().slice(0, 10);

function midnight(format: Intl.DateTimeFormat, day: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const first = utc - (wall(format, utc) - utc);
  return utc - (wall(format, first) - first);
}

type Test = (task: ViewTask) => boolean;

interface Ready {
  me: string;
  statuses: readonly string[];
  any: boolean;
  mine: ReadonlySet<string>;
  subscribed: ReadonlySet<string>;
  unread: ReadonlySet<string>;
  projects: ReadonlyMap<string, string>;
  today: string;
  tz: string;
  properties: ReadonlyMap<string, ViewProperty>;
}

const closed = (task: ViewTask): boolean =>
  task.category === undefined ? task.status === "done" || task.status === "cancelled" : task.category === "done" || task.category === "closed";

function dueTest(value: string, today: string): Test | null {
  const between = (from: string, to: string): Test => (task) => task.dueOn !== null && task.dueOn >= from && task.dueOn <= to;
  switch (value) {
    case "overdue":
      return (task) => task.dueOn !== null && task.dueOn < today && !closed(task);
    case "today":
      return between(today, today);
    case "week": {
      const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
      return between(monday, addDays(monday, 6));
    }
    case "next7":
      return between(today, addDays(today, 6));
    case "none":
      return (task) => task.dueOn === null;
    default:
      return null;
  }
}

const assignedTo = (task: ViewTask): readonly string[] => {
  if (task.agentId !== null) return [task.agentId];
  const people = peopleOf(task);
  return people.length === 0 ? ["none"] : people;
};

function typeOf(task: ViewTask): string {
  if (task.squadId != null) return "squads";
  if (task.agentId !== null) return "agents";
  return peopleOf(task).length > 0 ? "people" : "";
}

function relationTest(value: string, ready: Ready): Test | null {
  switch (value) {
    case "assigned":
      return (task) => peopleOf(task).includes(ready.me);
    case "created":
      return (task) => task.createdBy === ready.me;
    case "my_agents":
      return (task) => task.agentId !== null && ready.mine.has(task.agentId);
    case "subscribed":
      return (task) => ready.subscribed.has(task.id);
    case "blocked":
      return (task) => task.waiting;
    default:
      return null;
  }
}

function spanTest(value: unknown, field: "created" | "updated", today: string, format: () => Intl.DateTimeFormat): Test | null {
  let from: string;
  let to = today;
  if (value === "today") from = today;
  else if (value === "3d") from = addDays(today, -2);
  else if (value === "7d") from = addDays(today, -6);
  else if (typeof value === "object" && value !== null && isDay((value as { from?: unknown }).from) && isDay((value as { to?: unknown }).to)) {
    ({ from, to } = value as { from: string; to: string });
  } else return null;
  const zoned = format();
  const low = midnight(zoned, from);
  const high = midnight(zoned, addDays(to, 1));
  const at = field === "created" ? "createdAt" : "updatedAt";
  return (task) => task[at] >= low && task[at] < high;
}

function anyOf(tests: (Test | null)[]): Test | null {
  const known = tests.filter((one): one is Test => one !== null);
  if (known.length === 0) return null;
  return known.length === 1 ? (known[0] as Test) : (task) => known.some((test) => test(task));
}

function propertyTest(property: ViewProperty, values: readonly unknown[]): Test | null {
  const read = (task: ViewTask): PropertyValue | undefined => task.properties?.[property.id];
  const ranged = property.type === "number" || property.type === "date";
  const words = property.type === "text" || property.type === "link";
  return anyOf(
    values.map((one): Test | null => {
      if (one === "none") return (task) => read(task) === undefined;
      if (ranged) {
        const { from, to } = (typeof one === "object" && one !== null ? one : {}) as { from?: unknown; to?: unknown };
        const bound = (raw: unknown): string | number | null => {
          if (typeof raw !== "string" || raw === "") return null;
          if (property.type === "date") return isDay(raw) ? raw : null;
          return Number.isFinite(Number(raw)) ? Number(raw) : null;
        };
        const [low, high] = [bound(from), bound(to)];
        if (low === null && high === null) return null;
        return (task) => {
          const value = read(task);
          return value !== undefined && (low === null || value >= low) && (high === null || value <= high);
        };
      }
      if (typeof one !== "string" || one === "") return null;
      if (!words) return (task) => read(task) !== undefined && String(read(task)) === one;
      const part = one.toLowerCase();
      return (task) => String(read(task) ?? "").toLowerCase().includes(part);
    }),
  );
}

function conditionTest(condition: FilterCondition, ready: Ready, format: () => Intl.DateTimeFormat): Test | null {
  const values: readonly unknown[] = Array.isArray(condition.values) ? condition.values : [];
  if (values.length === 0) return null;
  const words = values.filter((one): one is string => typeof one === "string");
  const among = (allowed: readonly string[] | null, read: (task: ViewTask) => string): Test | null => {
    const wanted = new Set(allowed === null ? words : words.filter((one) => allowed.includes(one)));
    return wanted.size === 0 ? null : (task) => wanted.has(read(task));
  };
  let test: Test | null = null;
  let invertible = true;
  const own = propId(condition.field);
  if (own !== null) {
    const property = ready.properties.get(own);
    const held = property === undefined ? null : propertyTest(property, values);
    return held === null || condition.not !== true ? held : (task) => !held(task);
  }
  switch (condition.field) {
    case "status":
      test = among(ready.any ? null : VIEW_STATUSES, (task) => task.status);
      break;
    case "priority":
      test = among(VIEW_PRIORITIES, (task) => task.priority);
      break;
    case "creator":
      test = among(null, (task) => task.createdBy);
      break;
    case "label": {
      const wanted = new Set(words);
      test = wanted.size === 0 ? null : (task) => task.labelIds.some((id) => wanted.has(id));
      break;
    }
    case "assignee": {
      const wanted = new Set(words);
      test = wanted.size === 0 ? null : (task) => assignedTo(task).some((id) => wanted.has(id)) || (task.squadId != null && wanted.has(task.squadId));
      break;
    }
    case "assigneeType": {
      const wanted = new Set(words.filter((one) => (FILTER_ASSIGNEE_TYPES as readonly string[]).includes(one)));
      test = wanted.size === 0 ? null : (task) => wanted.has(typeOf(task));
      break;
    }
    case "project":
      test = among(null, (task) => task.projectId ?? "none");
      break;
    case "projectStatus":
      test = among(FILTER_PROJECT_STATUSES, (task) => (task.projectId === null ? "" : (ready.projects.get(task.projectId) ?? "")));
      break;
    case "relation":
      test = anyOf(words.map((one) => relationTest(one, ready)));
      break;
    case "due":
      test = anyOf(words.map((one) => dueTest(one, ready.today)));
      break;
    case "created":
    case "updated": {
      const field = condition.field;
      test = anyOf(values.map((one) => spanTest(one, field, ready.today, format)));
      invertible = false;
      break;
    }
    case "working":
    case "unread": {
      const is: Test = condition.field === "working" ? (task) => task.run?.status === "running" : (task) => ready.unread.has(task.id);
      test = anyOf(words.map((one): Test | null => (one === "true" ? is : one === "false" ? (task) => !is(task) : null)));
      invertible = false;
      break;
    }
    default:
      return null;
  }
  if (test === null || !invertible || condition.not !== true) return test;
  const plain = test;
  return (task) => !plain(task);
}

function joined(match: unknown, tests: (Test | null)[]): Test | null {
  const known = tests.filter((one): one is Test => one !== null);
  if (known.length === 0) return null;
  if (match === "any") return (task) => known.some((test) => test(task));
  return (task) => known.every((test) => test(task));
}

function filterTest(filter: ViewFilter, ready: Ready): Test | null {
  let held: Intl.DateTimeFormat | null = null;
  const format = (): Intl.DateTimeFormat => (held ??= zone(ready.tz));
  const one = (condition: FilterCondition): Test | null => conditionTest(condition, ready, format);
  return joined(
    filter.match,
    filter.rules.map((rule) => ("rules" in rule ? joined(rule.match, rule.rules.map(one)) : one(rule))),
  );
}

function placeTest(place: ViewPlace, ready: Ready): Test | null {
  if (place.scope === "my") {
    const assigned: Test = (task) => peopleOf(task).includes(ready.me);
    const created: Test = (task) => task.createdBy === ready.me;
    const involved: Test = (task) => task.agentId !== null && ready.mine.has(task.agentId);
    if (place.qualifier === "assigned") return assigned;
    if (place.qualifier === "created") return created;
    if (place.qualifier === "involved") return involved;
    const awaited: Test = (task) => task.awaits?.includes(ready.me) === true;
    if (place.qualifier === "awaited") return awaited;
    return (task) => assigned(task) || created(task) || involved(task) || awaited(task);
  }
  const whose: Test | null = place.qualifier === "members" ? (task) => peopleOf(task).length > 0 : place.qualifier === "agents" ? (task) => task.agentId !== null : null;
  if (place.scope !== "project") return whose;
  return (task) => task.projectId === place.projectId && (whose === null || whose(task));
}

const rank = (list: readonly string[]): ReadonlyMap<string, number> => new Map(list.map((one, i) => [one, i]));
const PRIORITY_RANK = rank(VIEW_PRIORITIES);
let collator: Intl.Collator | null = null;

const SORTABLE: readonly PropertyType[] = ["number", "date", "text", "select"];
const words = (): Intl.Collator => (collator ??= new Intl.Collator("en", { numeric: true, sensitivity: "base" }));

function byProperty(property: ViewProperty, sign: number): (a: ViewTask, b: ViewTask) => number {
  const options = rank(property.options.map((one) => one.id));
  const read = (task: ViewTask): PropertyValue | undefined => {
    const value = task.properties?.[property.id];
    return property.type === "select" && value !== undefined ? options.get(String(value)) : value;
  };
  return (a, b) => {
    const [x, y] = [read(a), read(b)];
    if (x === y) return a.number - b.number;
    if (x === undefined || y === undefined) return x === undefined ? 1 : -1;
    if (property.type === "text") return sign * words().compare(String(x), String(y)) || a.number - b.number;
    return x < y ? -sign : sign;
  };
}

export function effectiveDefinition(definition: ViewDefinition, properties: readonly ViewProperty[]): ViewDefinition {
  const living = (id: string): ViewProperty | undefined => properties.find((one) => one.id === id && one.archived !== true);
  const grouped = propId(definition.group);
  const sorted = propId(definition.sort.key);
  const groups = LAYOUT_GROUPS[definition.layout];
  const lost = grouped !== null && living(grouped)?.type !== "select";
  const type = sorted === null ? null : living(sorted)?.type;
  const unsorted = sorted !== null && (type === undefined || type === null || !SORTABLE.includes(type));
  if (!lost && !unsorted) return definition;
  return {
    ...definition,
    ...(lost ? { group: groups.includes("status") ? ("status" as const) : (groups[0] as ViewGroup) } : {}),
    ...(unsorted ? { sort: { key: "manual" as const, dir: "asc" as const } } : {}),
  };
}

function order(definition: ViewDefinition, ready: Ready): (a: ViewTask, b: ViewTask) => number {
  const STATUS_RANK = rank(ready.statuses);
  let { key, dir } = definition.sort;
  if (key === "manual" && definition.group !== "status" && definition.layout !== "lanes") [key, dir] = ["updatedAt", "desc"];
  const sign = dir === "desc" ? -1 : 1;
  const last = (a: ViewTask, b: ViewTask): number => a.number - b.number;
  const own = propId(key);
  if (own !== null) return byProperty(ready.properties.get(own) as ViewProperty, sign);
  switch (key) {
    case "manual":
      return (a, b) => sign * (a.position - b.position) || (a.id < b.id ? -1 : 1);
    case "status":
      return (a, b) => sign * ((STATUS_RANK.get(a.status) ?? 0) - (STATUS_RANK.get(b.status) ?? 0)) || b.updatedAt - a.updatedAt || last(a, b);
    case "priority":
      return (a, b) => sign * ((PRIORITY_RANK.get(a.priority) ?? 4) - (PRIORITY_RANK.get(b.priority) ?? 4)) || b.updatedAt - a.updatedAt || last(a, b);
    case "startOn":
    case "dueOn": {
      const field = key;
      return (a, b) => {
        const x = a[field];
        const y = b[field];
        if (x === y) return last(a, b);
        if (x === null || y === null) return x === null ? 1 : -1;
        return x < y ? -sign : sign;
      };
    }
    case "title":
      return (a, b) => sign * words().compare(a.title, b.title) || last(a, b);
    default: {
      const field = key === "createdAt" ? "createdAt" : "updatedAt";
      return (a, b) => sign * (a[field] - b[field]) || last(a, b);
    }
  }
}

function sections<T extends ViewTask>(tasks: T[], definition: ViewDefinition, ready: Ready): ViewSection<T>[] {
  const group = definition.group;
  if (group === "none") return [{ key: "", tasks }];
  const found = new Map<string, T[]>();
  const own = propId(group);
  const property = own === null ? undefined : ready.properties.get(own);
  if (group === "status") for (const status of ready.statuses) found.set(status, []);
  else if (group === "project") for (const id of ready.projects.keys()) found.set(id, []);
  else if (group === "assignee") found.set(ready.me, []);
  else if (property !== undefined) for (const id of [...property.options.map((one) => one.id), "none"]) found.set(id, []);
  const read: (task: T) => string =
    property !== undefined
      ? (task) => {
          const value = task.properties?.[property.id];
          return typeof value === "string" && found.has(value) ? value : "none";
        }
      : group === "status"
      ? (task) => task.status
      : group === "project"
        ? (task) => task.projectId ?? "none"
        : (task) => task.parentId ?? "none";
  const keys: (task: T) => readonly string[] = group === "assignee" ? assignedTo : (task) => [read(task)];
  for (const task of tasks) {
    for (const key of keys(task)) {
      const held = found.get(key);
      if (held === undefined) found.set(key, [task]);
      else held.push(task);
    }
  }
  const hidden = new Set(definition.hidden);
  if (group === "status") return [...found].map(([key, held]) => ({ key, tasks: held, ...(hidden.has(key) ? { hidden: true } : {}) }));
  const none = found.get("none");
  found.delete("none");
  if (none !== undefined) found.set("none", none);
  const empty = property !== undefined && definition.layout !== "table";
  return [...found].flatMap(([key, held]) => (held.length === 0 && !empty ? [] : [{ key, tasks: held }]));
}

function readyOf(ctx: ViewContext): Ready {
  const ready: Ready = {
    me: ctx.me,
    statuses: ctx.statuses ?? VIEW_STATUSES,
    any: ctx.statuses !== undefined,
    mine: new Set(ctx.myAgents),
    subscribed: new Set(ctx.subscribed),
    unread: new Set(ctx.unread),
    projects: new Map(ctx.projects.map((one) => [one.id, one.status])),
    today: ctx.today,
    tz: ctx.tz,
    properties: new Map((ctx.properties ?? []).filter((one) => one.archived !== true).map((one) => [one.id, one])),
  };
  if (!isDay(ready.today)) ready.today = dayIn(ctx.tz, Date.now());
  return ready;
}

export function shownTasks<T extends ViewTask>(tasks: readonly T[], definition: ViewDefinition): T[] {
  if (definition.group !== "status" && definition.layout !== "lanes") return [...tasks];
  const hidden = new Set(definition.hidden);
  return tasks.filter((task) => !hidden.has(task.status));
}

export function countValues(
  tasks: readonly ViewTask[],
  filter: ViewFilter,
  ctx: ViewContext,
  asked: readonly { field: FilterField | PropField; values: readonly string[] }[],
): Map<string, Map<string, number>> {
  const ready = readyOf(ctx);
  let held: Intl.DateTimeFormat | null = null;
  const format = (): Intl.DateTimeFormat => (held ??= zone(ready.tz));
  const within = ctx.place == null ? null : placeTest(ctx.place, ready);
  const per = asked.map(({ field, values }) => ({
    field,
    others: filter.match === "any" ? null : filterTest({ ...filter, rules: filter.rules.filter((rule) => "rules" in rule || rule.field !== field) }, ready),
    tests: values.flatMap((value) => {
      const test = conditionTest({ field, values: [value] }, ready, format);
      return test === null ? [] : [{ value, test }];
    }),
    found: new Map<string, number>(),
  }));
  for (const task of tasks) {
    if (within !== null && !within(task)) continue;
    for (const { others, tests, found } of per) {
      if (others !== null && !others(task)) continue;
      for (const { value, test } of tests) if (test(task)) found.set(value, (found.get(value) ?? 0) + 1);
    }
  }
  return new Map(per.map((one) => [one.field, one.found]));
}

export function applyView<T extends ViewTask>(tasks: readonly T[], definition: ViewDefinition, ctx: ViewContext): Applied<T> {
  const ready = readyOf(ctx);
  const within = ctx.place == null ? null : placeTest(ctx.place, ready);
  const matches = filterTest(definition.filter, ready);
  const kept: T[] = [];
  for (const task of tasks) if ((within === null || within(task)) && (matches === null || matches(task))) kept.push(task);
  const drawn = effectiveDefinition(definition, [...ready.properties.values()]);
  kept.sort(order(drawn, ready));
  return { tasks: kept, groups: sections(kept, drawn, ready) };
}

export type ReadDefinition = { ok: true; definition: ViewDefinition } | { ok: false; error: string };

class Bad extends Error {}

function bad(error: string): never {
  throw new Bad(error);
}

const record = (value: unknown, what: string): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : bad(`${what} must be an object`);

const list = (value: unknown, what: string, max: number): unknown[] => (Array.isArray(value) && value.length <= max ? value : bad(`${what} must be a list of at most ${max}`));

const one = <T extends string>(value: unknown, allowed: readonly T[], what: string): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : bad(`${what} must be one of ${allowed.join(", ")}`);

const word = (value: unknown, what: string, max: number): string => (typeof value === "string" && value.length > 0 && value.length <= max ? value : bad(`bad ${what}`));

function readValue(field: FilterField, value: unknown, statuses: readonly string[]): FilterValue {
  switch (field) {
    case "status":
      return one(value, statuses, "status");
    case "priority":
      return one(value, VIEW_PRIORITIES, "priority");
    case "assigneeType":
      return one(value, FILTER_ASSIGNEE_TYPES, "assignee type");
    case "projectStatus":
      return one(value, FILTER_PROJECT_STATUSES, "project status");
    case "relation":
      return one(value, FILTER_RELATIONS, "relation");
    case "due":
      return one(value, FILTER_DUES, "due");
    case "working":
    case "unread":
      return one(value, ["true", "false"], field);
    case "created":
    case "updated": {
      if (typeof value === "string") return one(value, FILTER_SPANS, field);
      const span = record(value, `a span of ${field}`);
      const from = span["from"];
      const to = span["to"];
      return isDay(from) && isDay(to) ? { from, to } : bad(`a span of ${field} is from and to, YYYY-MM-DD`);
    }
    default:
      return word(value, field, 100);
  }
}

const INVERTIBLE: readonly FilterField[] = FILTER_FIELDS.slice(0, 10);

const ownField = (value: unknown): value is PropField => typeof value === "string" && /^prop:\w{1,100}$/.test(value);

function readOwnValue(value: unknown): FilterValue {
  if (typeof value === "string") return word(value, "value", 500);
  const span = record(value, "a range");
  const bound = (raw: unknown): string => (typeof raw === "string" && raw.length <= 40 ? raw : bad("a range is from and to, either one empty"));
  const [from, to] = [bound(span["from"]), bound(span["to"])];
  return from === "" && to === "" ? bad("a range has a from or a to") : { from, to };
}

function readFilter(value: unknown, statuses: readonly string[]): ViewFilter {
  let conditions = 0;
  let values = 0;
  const matching = (held: Record<string, unknown>): "all" | "any" => (held["match"] === undefined ? "all" : one(held["match"], ["all", "any"], "match"));
  const condition = (raw: unknown): FilterCondition => {
    const held = record(raw, "a condition");
    if (held["rules"] !== undefined) bad("groups nest one level only");
    const named = held["field"];
    const field: FilterField | PropField = ownField(named) ? named : one(named, FILTER_FIELDS, "field");
    const read = list(held["values"], "values", VIEW_LIMITS.values);
    conditions += 1;
    values += read.length;
    if (conditions > VIEW_LIMITS.conditions) bad(`at most ${VIEW_LIMITS.conditions} conditions`);
    if (values > VIEW_LIMITS.values) bad(`at most ${VIEW_LIMITS.values} values`);
    const not = held["not"];
    if (not !== undefined && typeof not !== "boolean") bad("not must be true or false");
    if (not === true && !ownField(field) && !INVERTIBLE.includes(field)) bad(`${field} cannot be inverted`);
    return { field, values: read.map((each) => (ownField(field) ? readOwnValue(each) : readValue(field, each, statuses))), ...(not === true ? { not: true } : {}) };
  };
  const top = record(value, "filter");
  const rules = list(top["rules"] ?? [], "rules", VIEW_LIMITS.conditions).map((raw): FilterCondition | FilterGroup => {
    const held = record(raw, "a rule");
    if (held["rules"] === undefined) return condition(held);
    return { match: matching(held), rules: list(held["rules"], "rules", VIEW_LIMITS.conditions).map(condition) };
  });
  return { match: matching(top), rules };
}

export function readDefinition(value: unknown, statuses: readonly string[] = VIEW_STATUSES): ReadDefinition {
  try {
    const held = record(value, "definition");
    const layout = one(held["layout"], VIEW_LAYOUTS, "layout");
    const groups = LAYOUT_GROUPS[layout];
    const asked = held["group"];
    const boards = layout === "board" || layout === "table" || layout === "lanes";
    const group = asked === undefined ? (groups[0] as ViewGroup) : boards && ownField(asked) ? asked : one(asked, groups, `group of ${layout}`);
    const sort = record(held["sort"] ?? DEFAULT_DEFINITION.sort, "sort");
    const columns = list(held["columns"] ?? [], "columns", VIEW_LIMITS.columns).map((raw) => {
      const column = record(raw, "a column");
      const width = column["width"];
      if (typeof width !== "number" || !Number.isInteger(width) || width < 0 || width > 4_000) bad("a column's width is 0 to 4000");
      return { id: word(column["id"], "column id", 100), width };
    });
    const subtasks = held["subtasks"] ?? false;
    if (typeof subtasks !== "boolean") bad("subtasks must be true or false");
    const hideSubtasks = held["hideSubtasks"] ?? false;
    if (typeof hideSubtasks !== "boolean") bad("hideSubtasks must be true or false");
    return {
      ok: true,
      definition: {
        layout,
        group,
        sort: { key: ownField(sort["key"]) ? sort["key"] : one(sort["key"], VIEW_SORTS, "sort key"), dir: sort["dir"] === undefined ? "asc" : one(sort["dir"], ["asc", "desc"], "sort dir") },
        filter: readFilter(held["filter"] ?? DEFAULT_DEFINITION.filter, statuses),
        hidden: [...new Set(list(held["hidden"] ?? DEFAULT_DEFINITION.hidden, "hidden", statuses.length).map((each) => one(each, statuses, "hidden")))],
        columns,
        card: list(held["card"] ?? [], "card", VIEW_LIMITS.card).map((each) => word(each, "card field", 100)),
        subtasks,
        ...(hideSubtasks && { hideSubtasks: true }),
      },
    };
  } catch (error) {
    if (error instanceof Bad) return { ok: false, error: error.message };
    throw error;
  }
}

export type TeamHandlerType = "none" | "agent" | "squad" | "member" | "project_lead";

export interface TeamStep {
  status: string;
  handler: { type: TeamHandlerType; id?: string };
  instructions: string;
  next?: string;
  back?: string;
  byInstructions?: boolean;
  problem: null | "handler_gone" | "author_cannot_start" | "not_open_to_all";
}

export interface TeamProcess {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  ownerId: string | null;
  steps: TeamStep[];
  projectIds: string[];
  revision: number;
  may: { change: boolean };
}

export interface TeamProcessPlan {
  required: { status: string; count: number; suggested: string }[];
  unchanged: { status: string; count: number }[];
  total: number;
  affected: number;
}

export type TeamStepHandoff =
  | { handoff: false }
  | {
      handoff: true;
      processName: string;
      from: string;
      to: string;
      handler: { type: "agent" | "squad" | "member"; id: string };
      previous: { type: "none" | "agent" | "squad" | "member"; id?: string };
      previousRuns: { id: string; agentId: string; status: string; startedAt: number | null }[];
      brief: string;
    };
