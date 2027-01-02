import { today as todayIn } from "../prefs";
import {
  FILTER_ASSIGNEE_TYPES, FILTER_DUES, FILTER_PROJECT_STATUSES, FILTER_RELATIONS, FILTER_SPANS, VIEW_LIMITS, VIEW_PRIORITIES,
  type FilterCondition, type FilterField, type FilterGroup, type FilterValue, type PropField, type ViewFilter, propId,
} from "@reemoat/protocol";
import { dayText } from "../../ui/kit/days";
import type { TeamProperty } from "../types";
import { liveStatuses, SYSTEM, type Status } from "../statuses";

export const FIELD_NAME: Record<FilterField, string> = {
  status: "Status", priority: "Priority", assigneeType: "Assignee type", assignee: "Assignee", project: "Project", label: "Label", creator: "Created by", relation: "Relation to me",
  due: "Due", created: "Created", updated: "Updated", projectStatus: "Project status", working: "Agent working", unread: "Unread",
};

const own = (field: string, named: Named): TeamProperty | undefined => named.properties?.find((one) => one.id === propId(field));

export const fieldName = (field: FilterField | PropField, named: Named): string => own(field, named)?.name ?? (FIELD_NAME as Readonly<Record<string, string>>)[field] ?? "Property";

const INVERTED: ReadonlySet<string> = new Set<FilterField>(["status", "priority", "creator", "label", "assigneeType", "assignee", "project", "projectStatus", "relation", "due"]);

export const invertible = (field: FilterField | PropField): boolean => propId(field) !== null || INVERTED.has(field);

const WORD: Record<string, string> = {
  in_progress: "In progress", cancelled: "Cancelled",
  people: "People", agents: "Agents", squads: "Squads",
  urgent: "Urgent", high: "High", medium: "Medium", low: "Low", none: "No priority",
  planned: "Planned", paused: "Paused", completed: "Completed",
  assigned: "Assigned to me", created: "Created by me", my_agents: "My agents'", subscribed: "Subscribed",
  overdue: "Overdue", today: "Today", week: "This week", next7: "Next 7 days", "3d": "Last 3 days", "7d": "Last 7 days",
};

export interface Named {
  members: readonly { userId: string; name: string; email: string | null }[];
  agents: readonly { id: string; name: string }[];
  projects: readonly { id: string; name: string }[];
  labels: readonly { id: string; name: string }[];
  squads?: readonly { id: string; name: string }[];
  statuses?: readonly Status[];
  properties?: readonly TeamProperty[];
}

export interface Choice {
  value: string;
  label: string;
  head?: string;
}

const fixed = (values: readonly string[]): Choice[] => values.map((value) => ({ value, label: WORD[value] ?? value }));
const person = (one: Named["members"][number]): Choice => ({ value: one.userId, label: one.name || one.email || "Somebody" });

export function choices(field: FilterField | PropField, named: Named): Choice[] {
  if (propId(field) !== null) {
    const property = own(field, named);
    const none: Choice = { value: "none", label: "No value" };
    if (property === undefined) return [none];
    if (property.type === "select") return [...property.options.map((one) => ({ value: one.id, label: one.name })), none];
    if (property.type === "person") return [...named.members.map(person), none];
    if (property.type === "checkbox") return [{ value: "true", label: "Yes" }, { value: "false", label: "No" }, none];
    return [none];
  }
  switch (field as FilterField) {
    case "status": return liveStatuses(named.statuses ?? SYSTEM).map((one) => ({ value: one.key, label: one.name }));
    case "priority": return fixed(VIEW_PRIORITIES);
    case "projectStatus": return fixed(FILTER_PROJECT_STATUSES);
    case "assigneeType": return fixed(FILTER_ASSIGNEE_TYPES);
    case "relation": return FILTER_RELATIONS.map((value) => ({ value, label: value === "blocked" ? "Waiting for other tasks" : WORD[value]! }));
    case "due": return FILTER_DUES.map((value) => ({ value, label: value === "none" ? "No due date" : WORD[value]! }));
    case "created":
    case "updated": return fixed(FILTER_SPANS);
    case "working":
    case "unread": return [{ value: "true", label: "Yes" }, { value: "false", label: "No" }];
    case "creator": return [...named.members.map(person), ...named.agents.map((one) => ({ value: one.id, label: one.name }))];
    case "assignee": return [
      { value: "none", label: "Unassigned" },
      ...named.members.map((one) => ({ ...person(one), head: "People" })),
      ...named.agents.map((one) => ({ value: one.id, label: one.name, head: "Agents" })),
      ...(named.squads ?? []).map((one) => ({ value: one.id, label: one.name, head: "Squads" })),
    ];
    case "project": return [{ value: "none", label: "No project" }, ...named.projects.map((one) => ({ value: one.id, label: one.name }))];
    case "label": return named.labels.map((one) => ({ value: one.id, label: one.name }));
  }
}

export const spanValue = (value: FilterValue): value is { from: string; to: string } => typeof value === "object";

export function spanWords(span: { from: string; to: string }, today: string): string {
  const from = span.from === "" ? "" : dayText(span.from, today);
  const to = span.to === "" ? "" : dayText(span.to, today);
  if (from !== "" && to !== "") return from === to ? from : `${from} to ${to}`;
  return from !== "" ? `from ${from}` : to !== "" ? `until ${to}` : "";
}

export function numberWords({ from, to }: { from: string; to: string }): string {
  if (from !== "" && to !== "") return from === to ? from : `${from} to ${to}`;
  return from !== "" ? `${from} or more` : to !== "" ? `${to} or less` : "";
}

export function conditionWords(condition: FilterCondition, named: Named, today: string = todayIn()): string {
  const all = condition.field === "status" ? (named.statuses ?? SYSTEM).map((one) => ({ value: one.key, label: one.name })) : choices(condition.field, named);
  const known = new Map(all.map((one) => [one.value, one.label]));
  const property = own(condition.field, named);
  const free = property?.type === "text" || property?.type === "link";
  const said = condition.values.map((value) => {
    if (spanValue(value)) return property?.type === "number" ? numberWords(value) : spanWords(value, today);
    return known.get(value) ?? (free ? value : "Unknown");
  });
  const shown = said.length > 3 ? `${said.slice(0, 3).join(", ")} and ${said.length - 3} more` : said.join(", ");
  if (property !== undefined && condition.not === true && condition.values.length === 1 && condition.values[0] === "none") return `${property.name} is set`;
  return `${fieldName(condition.field, named)}${condition.not === true ? " is not" : free && !condition.values.includes("none") ? " has" : ":"} ${shown}`;
}

export function chipWords(condition: FilterCondition, named: Named, today: string = todayIn()): string {
  const words = conditionWords(condition, named, today);
  const name = fieldName(condition.field, named);
  return words.startsWith(`${name}:`) ? `${name} is${words.slice(name.length + 1)}` : words;
}

export const isGroup = <F extends string>(rule: FilterCondition<F> | FilterGroup<F>): rule is FilterGroup<F> => "rules" in rule;

export function ruleWords(rule: FilterCondition | FilterGroup, named: Named, today: string = todayIn()): string {
  if (!isGroup(rule)) return conditionWords(rule, named, today);
  const inner = rule.rules.filter((one) => one.values.length > 0).map((one) => conditionWords(one, named, today));
  return `${rule.match === "any" ? "Any of" : "All of"}: ${inner.join("; ") || "nothing yet"}`;
}

export const conditionCount = <F extends string>(filter: ViewFilter<F>): number => filter.rules.reduce((sum, rule) => sum + (isGroup(rule) ? rule.rules.length : 1), 0);

export function valueCount(condition: { values: readonly FilterValue[] }): number {
  const single = condition.values.filter((one) => !spanValue(one)).length;
  return single + (single < condition.values.length ? 1 : 0);
}

export const tickCount = <F extends string>(filter: ViewFilter<F>): number => filter.rules.reduce((sum, rule) => sum + (isGroup(rule) ? rule.rules.reduce((inner, one) => inner + valueCount(one), 0) : valueCount(rule)), 0);

export function changesFrom<F extends string>(filter: ViewFilter<F>, own: ViewFilter<F>): number {
  const said = (rule: FilterCondition<F> | FilterGroup<F>): string => (isGroup(rule) ? JSON.stringify(rule) : JSON.stringify([rule.field, rule.values, rule.not === true]));
  const held = new Set(filter.rules.map(said));
  const owned = new Set(own.rules.map(said));
  const beyond = (rule: FilterCondition<F> | FilterGroup<F>): FilterCondition<F> | FilterGroup<F> => {
    if (isGroup(rule)) return rule;
    const base = own.rules.find((one): one is FilterCondition<F> => !isGroup(one) && one.field === rule.field && (one.not === true) === (rule.not === true));
    if (base === undefined) return rule;
    const had = new Set(base.values.map((value) => JSON.stringify(value)));
    return { ...rule, values: rule.values.filter((value) => !had.has(JSON.stringify(value))) };
  };
  const added = tickCount({ ...filter, rules: filter.rules.filter((rule) => !owned.has(said(rule))).map(beyond) });
  return Math.max(added, own.rules.filter((rule) => !held.has(said(rule))).length);
}

export function toggled<F extends string>(condition: FilterCondition<F>, value: string): FilterCondition<F> {
  const values = condition.values.includes(value) ? condition.values.filter((one) => one !== value) : [...condition.values, value].slice(0, VIEW_LIMITS.values);
  return { ...condition, values };
}

export function toggleValue<F extends string>(filter: ViewFilter<F>, field: F, value: string): ViewFilter<F> {
  const at = filter.rules.findIndex((rule) => !isGroup(rule) && rule.field === field);
  if (at < 0) return conditionCount(filter) >= VIEW_LIMITS.conditions ? filter : { ...filter, rules: [...filter.rules, { field, values: [value] }] };
  const next = toggled(filter.rules[at] as FilterCondition<F>, value);
  return withRule(filter, at, next.values.length === 0 ? null : next);
}

export function withRule<F extends string>(filter: ViewFilter<F>, index: number, rule: FilterCondition<F> | FilterGroup<F> | null): ViewFilter<F> {
  const rules = rule === null ? filter.rules.filter((_, at) => at !== index) : filter.rules.map((one, at) => (at === index ? rule : one));
  return { ...filter, rules };
}

export const chosenValues = <F extends string>(filter: ViewFilter<F>, field: F): ReadonlySet<FilterValue> =>
  new Set(filter.rules.flatMap((rule) => (!isGroup(rule) && rule.field === field ? rule.values : [])));

export function trimmed(filter: ViewFilter): ViewFilter {
  const rules = filter.rules.flatMap((rule): (FilterCondition | FilterGroup)[] => {
    if (!isGroup(rule)) return rule.values.length === 0 ? [] : [rule];
    const inner = rule.rules.filter((one) => one.values.length > 0);
    return inner.length === 0 ? [] : [{ ...rule, rules: inner }];
  });
  return { ...filter, rules };
}
