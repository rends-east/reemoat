/** Changing a view's filter and saying it in words; no React, so the checks can run it. */
import {
  FILTER_DUES, FILTER_PROJECT_STATUSES, FILTER_RELATIONS, FILTER_SPANS, VIEW_LIMITS, VIEW_PRIORITIES,
  type FilterCondition, type FilterField, type FilterGroup, type FilterValue, type ViewFilter,
} from "@reemoat/protocol";
import { dayText, todayOf } from "../../ui/kit/days";
import { liveStatuses, SYSTEM, type Status } from "../statuses";

export const FIELD_NAME: Record<FilterField, string> = {
  status: "Status", priority: "Priority", assignee: "Assignee", project: "Project", label: "Label", creator: "Created by", relation: "Relation to me",
  due: "Due", created: "Created", updated: "Updated", projectStatus: "Project status", working: "Agent working", unread: "Unread",
};

export const INVERTIBLE: ReadonlySet<FilterField> = new Set(["status", "priority", "creator", "label", "assignee", "project", "projectStatus", "relation", "due"]);

const WORD: Record<string, string> = {
  in_progress: "In progress", cancelled: "Cancelled",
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
  /** Left out, the seven. */
  statuses?: readonly Status[];
}

export interface Choice {
  value: string;
  label: string;
}

const fixed = (values: readonly string[]): Choice[] => values.map((value) => ({ value, label: WORD[value] ?? value }));
const person = (one: Named["members"][number]): Choice => ({ value: one.userId, label: one.name || one.email || "Somebody" });

export function choices(field: FilterField, named: Named): Choice[] {
  switch (field) {
    case "status": return liveStatuses(named.statuses ?? SYSTEM).map((one) => ({ value: one.key, label: one.name }));
    case "priority": return fixed(VIEW_PRIORITIES);
    case "projectStatus": return fixed(FILTER_PROJECT_STATUSES);
    case "relation": return FILTER_RELATIONS.map((value) => ({ value, label: value === "blocked" ? "Waiting for other tasks" : WORD[value]! }));
    case "due": return FILTER_DUES.map((value) => ({ value, label: value === "none" ? "No due date" : WORD[value]! }));
    case "created":
    case "updated": return fixed(FILTER_SPANS);
    case "working":
    case "unread": return [{ value: "true", label: "Yes" }, { value: "false", label: "No" }];
    case "creator": return [...named.members.map(person), ...named.agents.map((one) => ({ value: one.id, label: one.name }))];
    case "assignee": return [{ value: "none", label: "Unassigned" }, ...named.members.map(person), ...named.agents.map((one) => ({ value: one.id, label: one.name }))];
    case "project": return [{ value: "none", label: "No project" }, ...named.projects.map((one) => ({ value: one.id, label: one.name }))];
    case "label": return named.labels.map((one) => ({ value: one.id, label: one.name }));
  }
}

export const spanValue = (value: FilterValue): value is { from: string; to: string } => typeof value === "object";

/** A span as the page says days everywhere: "Dec 26", "Dec 1 to Dec 26", "from Dec 1", "until Dec 26". */
export function spanWords(span: { from: string; to: string }, today: string): string {
  const from = span.from === "" ? "" : dayText(span.from, today);
  const to = span.to === "" ? "" : dayText(span.to, today);
  if (from !== "" && to !== "") return from === to ? from : `${from} to ${to}`;
  return from !== "" ? `from ${from}` : to !== "" ? `until ${to}` : "";
}

export function conditionWords(condition: FilterCondition, named: Named, today: string = todayOf(new Date())): string {
  const all = condition.field === "status" ? (named.statuses ?? SYSTEM).map((one) => ({ value: one.key, label: one.name })) : choices(condition.field, named);
  const known = new Map(all.map((one) => [one.value, one.label]));
  const said = condition.values.map((value) => (spanValue(value) ? spanWords(value, today) : (known.get(value) ?? "Unknown")));
  const shown = said.length > 3 ? `${said.slice(0, 3).join(", ")} and ${said.length - 3} more` : said.join(", ");
  return `${FIELD_NAME[condition.field]}${condition.not === true ? " is not" : ":"} ${shown}`;
}

export const isGroup = (rule: FilterCondition | FilterGroup): rule is FilterGroup => "rules" in rule;

export function ruleWords(rule: FilterCondition | FilterGroup, named: Named, today: string = todayOf(new Date())): string {
  if (!isGroup(rule)) return conditionWords(rule, named, today);
  const inner = rule.rules.filter((one) => one.values.length > 0).map((one) => conditionWords(one, named, today));
  return `${rule.match === "any" ? "Any of" : "All of"}: ${inner.join("; ") || "nothing yet"}`;
}

export const conditionCount = (filter: ViewFilter): number => filter.rules.reduce((sum, rule) => sum + (isGroup(rule) ? rule.rules.length : 1), 0);

/** A value put into or taken out of one condition; the condition goes when its last value does. */
export function toggled(condition: FilterCondition, value: string): FilterCondition {
  const values = condition.values.includes(value) ? condition.values.filter((one) => one !== value) : [...condition.values, value].slice(0, VIEW_LIMITS.values);
  return { ...condition, values };
}

/** The quick menu's change: the one plain condition of a field, at the top level. */
export function toggleValue(filter: ViewFilter, field: FilterField, value: string): ViewFilter {
  const at = filter.rules.findIndex((rule) => !isGroup(rule) && rule.field === field);
  if (at < 0) return conditionCount(filter) >= VIEW_LIMITS.conditions ? filter : { ...filter, rules: [...filter.rules, { field, values: [value] }] };
  const next = toggled(filter.rules[at] as FilterCondition, value);
  return withRule(filter, at, next.values.length === 0 ? null : next);
}

export function withRule(filter: ViewFilter, index: number, rule: FilterCondition | FilterGroup | null): ViewFilter {
  const rules = rule === null ? filter.rules.filter((_, at) => at !== index) : filter.rules.map((one, at) => (at === index ? rule : one));
  return { ...filter, rules };
}

export const chosenValues = (filter: ViewFilter, field: FilterField): ReadonlySet<FilterValue> =>
  new Set(filter.rules.flatMap((rule) => (!isGroup(rule) && rule.field === field ? rule.values : [])));

/** As it may be sent: conditions with nothing chosen are left out. */
export function trimmed(filter: ViewFilter): ViewFilter {
  const rules = filter.rules.flatMap((rule): (FilterCondition | FilterGroup)[] => {
    if (!isGroup(rule)) return rule.values.length === 0 ? [] : [rule];
    const inner = rule.rules.filter((one) => one.values.length > 0);
    return inner.length === 0 ? [] : [{ ...rule, rules: inner }];
  });
  return { ...filter, rules };
}
