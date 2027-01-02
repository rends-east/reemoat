import { VIEW_PRIORITIES, propId, type FilterCondition, type FilterGroup, type PropField, type ViewFilter, type ViewGroup } from "@reemoat/protocol";

const FILTERED: ReadonlySet<string> = new Set<ViewGroup>(["status", "assignee", "project"]);

function admits(rule: FilterCondition | FilterGroup, field: string, key: string): boolean | null {
  if ("rules" in rule) return joined(rule.match, rule.rules, field, key);
  const words = rule.values.filter((one): one is string => typeof one === "string" && (field !== "priority" || (VIEW_PRIORITIES as readonly string[]).includes(one)));
  if (rule.values.length === 0) return null;
  if (rule.field !== field) return true;
  return words.length === 0 ? null : words.includes(key) !== (rule.not === true);
}

function joined(match: ViewFilter["match"], rules: readonly (FilterCondition | FilterGroup)[], field: string, key: string): boolean | null {
  const known = rules.map((rule) => admits(rule, field, key)).filter((one) => one !== null);
  if (known.length === 0) return null;
  return match === "any" ? known.includes(true) : !known.includes(false);
}

export function columnOpen(filter: ViewFilter, group: ViewGroup | PropField, key: string): boolean {
  return (!FILTERED.has(group) && propId(group) === null) || joined(filter.match, filter.rules, group, key) !== false;
}
