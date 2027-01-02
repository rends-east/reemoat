import { FILTER_FIELDS, VIEW_LIMITS, type FilterCondition, type FilterField, type FilterGroup, type PropField, type ViewFilter } from "@reemoat/protocol";
import { CalendarClock, CalendarPlus, Contact, CircleDot, FolderKanban, Folder, History, Link2, Loader, Mail, Plus, RotateCcw, SignalHigh, SlidersHorizontal, Tag, User, UserPen, X } from "lucide-react";
import { Inline, MenuInput, MenuSearch, CheckRow, Segments, Text, Bin } from "@reemoat/ui";
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { DayField } from "../../ui/kit/DayField";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { MenuIcon, MenuItem } from "../../ui/kit/menuModel";
import { today as todayIn } from "../prefs";
import { useApp } from "../context";
import { AgentAvatar, LabelDot, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import { OptionDot, TYPE_ICON } from "../properties/marks";
import { fieldsOf, propertyOf } from "../properties/model";
import type { Priority, TaskStatus, TeamProperty } from "../types";
import { SquadMark } from "../board/Assign";
import { choices, chosenValues, conditionCount, fieldName, invertible as inverts, isGroup, ruleWords, spanValue, spanWords, toggled, toggleValue, valueCount, withRule, type Choice, type Named } from "./filter";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useOrderedProjects } from "../projects/FolderTree";

const SEARCHED = 8;
type Field = FilterField | PropField;
const FOUND = 40;

const FIELD_GLYPH: Record<FilterField, MenuIcon> = {
  status: CircleDot, priority: SignalHigh, creator: UserPen, label: Tag, assigneeType: Contact, assignee: User, project: Folder, projectStatus: FolderKanban, relation: Link2,
  due: CalendarClock, created: CalendarPlus, updated: History, working: Loader, unread: Mail,
};

export interface FilterAt {
  anchor: RefObject<Element | null>;
}

export interface FieldSet<F extends string> {
  groups: readonly (readonly F[])[];
  name(field: F): string;
  icon(field: F): MenuIcon;
  choices(field: F): Choice[];
  mark(field: F, value: string): ReactNode;
}

function Span({ condition, put }: { condition: FilterCondition | undefined; put: (values: FilterCondition["values"]) => void }): ReactNode {
  const held = condition?.values.find(spanValue);
  const [from, setFrom] = useState<string | null>(held?.from ?? null);
  const [to, setTo] = useState<string | null>(held?.to ?? null);
  const set = (a: string | null, b: string | null): void => {
    setFrom(a);
    setTo(b);
    const rest = (condition?.values ?? []).filter((one) => !spanValue(one));
    if (a !== null && b !== null) put([...rest, a <= b ? { from: a, to: b } : { from: b, to: a }]);
    else if (held !== undefined) put(rest);
  };
  return (
    <div className="flex items-center gap-1 text-sm">
      <DayField look="capsule" label="From" placeholder="From" value={from} onChange={(next) => set(next, to)} />
      <span className="text-faint" aria-hidden="true">–</span>
      <DayField look="capsule" label="To" placeholder="To" value={to} onChange={(next) => set(from, next)} />
    </div>
  );
}

function Typed({ type, condition, put }: { type: "number" | "text"; condition: FilterCondition | undefined; put: (values: FilterCondition["values"]) => void }): ReactNode {
  const held = condition?.values.find(spanValue);
  const rest = (condition?.values ?? []).filter((one) => one === "none");
  const [from, setFrom] = useState(held?.from ?? "");
  const [to, setTo] = useState(held?.to ?? "");
  const [part, setPart] = useState((condition?.values ?? []).find((one): one is string => typeof one === "string" && one !== "none") ?? "");
  const box = (label: string, value: string, change: (next: string) => void): ReactNode => <MenuInput label={label} numeric={type === "number"} value={value} onChange={change} />;
  if (type === "text") {
    return box("Contains", part, (next) => {
      setPart(next);
      put(next.trim() === "" ? rest : [...rest, next.trim()]);
    });
  }
  const range = (a: string, b: string): void => {
    const read = (one: string): string => (Number.isFinite(Number(one.replace(",", "."))) && one.trim() !== "" ? one.trim().replace(",", ".") : "");
    const span = { from: read(a), to: read(b) };
    put(span.from === "" && span.to === "" ? rest : [...rest, span]);
  };
  return (
    <Inline gap="xs">
      {box("From", from, (next) => (setFrom(next), range(next, to)))}
      {box("To", to, (next) => (setTo(next), range(from, next)))}
    </Inline>
  );
}

function Check({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }): ReactNode {
  return <CheckRow plain checked={on} onChange={onToggle} label={<span className="block truncate">{children}</span>} />;
}

function free(property: TeamProperty | undefined, condition: FilterCondition | undefined, put: (values: FilterCondition["values"]) => void): ReactNode {
  if (property?.type === "date") return <Span condition={condition} put={put} />;
  if (property?.type === "number") return <Typed type="number" condition={condition} put={put} />;
  return property?.type === "text" || property?.type === "link" ? <Typed type="text" condition={condition} put={put} /> : null;
}

function Values({ named, condition, onToggle, put }: { named: Named; condition: FilterCondition; onToggle: (value: string) => void; put: (values: FilterCondition["values"]) => void }): ReactNode {
  const all = choices(condition.field, named);
  const chosen = new Set<unknown>(condition.values);
  return (
    <>
      {free(propertyOf(named.properties ?? [], condition.field), condition, put)}
      {all.map((one) => (
        <Check key={one.value} on={chosen.has(one.value)} onToggle={() => onToggle(one.value)}>{one.label}</Check>
      ))}
      {all.length === 0 && <p className="py-1 text-xs text-faint">Nothing to choose from.</p>}
    </>
  );
}

const fieldsIn = (named: Named): Field[] => [...FILTER_FIELDS, ...fieldsOf(named.properties ?? [])];

function Match({ value, onChange }: { value: "all" | "any"; onChange: (next: "all" | "any") => void }): ReactNode {
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      Match
      <QuietPick
        look="chip"
        label="Match"
        items={[{ value: "all", label: "All" }, { value: "any", label: "Any" }]}
        value={value}
        onChange={onChange}
        trigger={<span className="text-fg">{value}</span>}
      />
      of the conditions
    </div>
  );
}

function IsNot({ not, onChange }: { not: boolean; onChange: (next: boolean) => void }): ReactNode {
  return <Segments label="Is or is not" items={[{ value: "is", label: "is" }, { value: "not", label: "is not" }]} value={not ? "not" : "is"} onChange={(next) => onChange(next === "not")} />;
}

function Row({ condition, named, set }: { condition: FilterCondition; named: Named; set: (next: FilterCondition | null) => void }): ReactNode {
  return (
    <div className="border-t border-edge pt-1">
      <div className="flex flex-wrap items-center gap-2">
        <QuietPick
          look="chip"
          label="Field"
          items={fieldsIn(named).map((field) => ({ value: field, label: fieldName(field, named) }))}
          value={condition.field}
          onChange={(field) => set({ field, values: [] })}
          trigger={<span className="text-fg">{fieldName(condition.field, named)}</span>}
        />
        {inverts(condition.field) && <IsNot not={condition.not === true} onChange={(not) => set({ ...condition, not })} />}
        <span className="flex-1" />
        <IconButton icon={Bin} label="Remove condition" size="sm" onClick={() => set(null)} />
      </div>
      <div className="max-h-44 overflow-y-auto pl-2">
        <Values key={condition.field} named={named} condition={condition} onToggle={(value) => set(toggled(condition, value))} put={(values) => set({ ...condition, values })} />
      </div>
    </div>
  );
}

const NEW_CONDITION: FilterCondition = { field: "priority", values: [] };

function Group({ group, named, full, put }: { group: FilterGroup; named: Named; full: boolean; put: (next: FilterGroup | null) => void }): ReactNode {
  const set = (index: number, next: FilterCondition | null): void => {
    const rules = next === null ? group.rules.filter((_, at) => at !== index) : group.rules.map((one, at) => (at === index ? next : one));
    put(rules.length === 0 ? null : { ...group, rules });
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-1 rounded-md border border-edge p-2">
      <legend className="sr-only">Group of conditions</legend>
      <div className="flex items-center justify-between gap-2">
        <Match value={group.match} onChange={(match) => put({ ...group, match })} />
        <IconButton icon={Bin} label="Remove group" size="sm" onClick={() => put(null)} />
      </div>
      {group.rules.map((condition, index) => (
        <Row key={index} condition={condition} named={named} set={(next) => set(index, next)} />
      ))}
      <span className="flex">
        <Button size="sm" tone="ghost" disabled={full} onClick={() => put({ ...group, rules: [...group.rules, NEW_CONDITION] })}>
          <Icon as={Plus} size={13} />
          Add condition
        </Button>
      </span>
    </fieldset>
  );
}

function Advanced({ anchor, filter, named, change, onClose }: { anchor: RefObject<Element | null>; filter: ViewFilter; named: Named; change: (next: ViewFilter) => void; onClose: () => void }): ReactNode {
  const full = conditionCount(filter) >= VIEW_LIMITS.conditions || filter.rules.length >= VIEW_LIMITS.conditions;
  return (
    <Popover anchor={anchor} label="Advanced filter" width="24rem" onClose={onClose}>
      <section aria-label="Advanced filter" className="flex flex-col gap-2">
        <Match value={filter.match} onChange={(match) => change({ ...filter, match })} />
        {filter.rules.length === 0 && <Text role="small" tone="muted">No conditions yet. Add one to start filtering.</Text>}
        {filter.rules.map((rule, index) =>
          isGroup(rule) ? (
            <Group key={index} group={rule} named={named} full={full} put={(next) => change(withRule(filter, index, next))} />
          ) : (
            <Row key={index} condition={rule} named={named} set={(next) => change(withRule(filter, index, next))} />
          ),
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" tone="ghost" disabled={full} onClick={() => change({ ...filter, rules: [...filter.rules, NEW_CONDITION] })}>
            <Icon as={Plus} size={13} />
            Add condition
          </Button>
          <Button size="sm" tone="ghost" disabled={full} onClick={() => change({ ...filter, rules: [...filter.rules, { match: "any", rules: [{ field: "status", values: [] }] }] })}>
            <Icon as={Plus} size={13} />
            Add condition group
          </Button>
          <span className="flex-1" />
          <Button size="sm" tone="ghost" disabled={filter.rules.length === 0} onClick={() => change({ ...filter, rules: [] })}>Clear all</Button>
        </div>
      </section>
    </Popover>
  );
}

type Counter = (asked: readonly { field: Field; values: string[] }[]) => Map<string, Map<string, number>>;

export function FilterMenu<F extends string = Field>({ at, filter, change, onReset, changes, onClose, set, only, start = false, count }: { at: FilterAt; filter: ViewFilter<F>; change: (next: ViewFilter<F>) => void; onReset?: () => void; changes?: number; onClose: () => void; set?: FieldSet<F>; only?: F; start?: boolean; count?: Counter }): ReactNode {
  const { state } = useApp();
  const [query, setQuery] = useState("");
  const [advanced, setAdvanced] = useState(start);
  const [negated, setNegated] = useState<ReadonlySet<string>>(() => new Set());
  const toAdvanced = useRef(false);
  const projects = useOrderedProjects();
  const named: Named = { squads: state.squads, members: state.members, agents: state.agents, projects, labels: state.labels, statuses: state.statuses, properties: state.properties };
  const needle = query.trim().toLowerCase();
  const plain = (field: F): number => filter.rules.findIndex((rule) => !isGroup(rule) && rule.field === field);
  const choicesOf = (field: F): Choice[] => (set === undefined ? choices(field as string as Field, named) : set.choices(field));
  const nameOf = (field: F): string => (set === undefined ? fieldName(field as string as Field, named) : set.name(field));
  const invertible = (field: F): boolean => set !== undefined || inverts(field as string as Field);

  if (advanced) return <Advanced anchor={at.anchor} filter={filter as unknown as ViewFilter} named={named} change={change as unknown as (next: ViewFilter) => void} onClose={onClose} />;

  const taskMark = (field: Field, value: string): ReactNode => {
    const property = propertyOf(state.properties, field);
    if (property?.type === "select") {
      const option = property.options.find((one) => one.id === value);
      return option === undefined ? undefined : <OptionDot color={option.color} />;
    }
    if (property?.type === "person") {
      const found = state.members.find((one) => one.userId === value);
      return found === undefined ? undefined : <PersonAvatar id={found.userId} name={found.name || found.email || "Somebody"} size={16} />;
    }
    if (field === "project") {
      const found = state.projects.find((one) => one.id === value);
      return found === undefined ? undefined : <ProjectIcon project={found} />;
    }
    if (field === "status") return <StatusMark status={value as TaskStatus} />;
    if (field === "priority") return <PriorityMark priority={value as Priority} choice />;
    if (field === "label") {
      const found = state.labels.find((one) => one.id === value);
      return found === undefined ? undefined : <LabelDot color={found.color} />;
    }
    if (field !== "assignee" && field !== "creator") return undefined;
    if (value === "none") return undefined;
    if (state.squads.some((one) => one.id === value)) return <SquadMark />;
    const agent = state.agents.find((one) => one.id === value);
    if (agent !== undefined) return <AgentAvatar agent={agent} size={16} />;
    const member = state.members.find((one) => one.userId === value);
    return member === undefined ? undefined : <PersonAvatar id={member.userId} name={member.name || member.email || "Somebody"} size={16} />;
  };

  const mark = (field: F, value: string): ReactNode => (set === undefined ? taskMark(field as string as Field, value) : set.mark(field, value));

  const everyField = (set === undefined ? fieldsIn(named) : set.groups.flat()) as F[];
  const counts = count?.(everyField.map((field) => ({ field: field as string as Field, values: choicesOf(field).map((one) => one.value) })));
  const plainRule = (field: F): FilterCondition<F> | undefined => filter.rules[plain(field)] as FilterCondition<F> | undefined;
  const negates = (field: F): boolean => plainRule(field)?.not ?? negated.has(field);
  const withNot = (condition: FilterCondition<F>, not: boolean): FilterCondition<F> => (not ? { ...condition, not: true } : { field: condition.field, values: condition.values });
  const toggle = (field: F, value: string): void => {
    const next = toggleValue(filter, field, value);
    const made = plain(field) < 0 && negated.has(field);
    change(made ? { ...next, rules: next.rules.map((rule) => (!isGroup(rule) && rule.field === field ? withNot(rule, true) : rule)) } : next);
  };
  const negate = (field: F, not: boolean): void => {
    setNegated((held) => new Set(not ? [...held, field] : [...held].filter((one) => one !== field)));
    const index = plain(field);
    if (index >= 0) change(withRule(filter, index, withNot(filter.rules[index] as FilterCondition<F>, not)));
  };

  const pick = (field: F, value: string, label: string): MenuItem => {
    const found = counts?.get(field)?.get(value);
    const single = (field as string) === "assigneeType" && set === undefined;
    return {
      kind: "pick",
      label,
      mark: ((one) => (one === undefined ? undefined : <span aria-hidden="true" className="inline-flex">{one}</span>))(mark(field, value)),
      ...(found !== undefined && { value: String(found) }),
      checked: chosenValues(filter, field).has(value),
      keep: true,
      onPick: () => {
        if (!single) return toggle(field, value);
        const rules = filter.rules.filter((rule) => isGroup(rule) || rule.field !== field);
        change({ ...filter, rules: [...rules, withNot({ field, values: [value] }, negates(field))] });
      },
    };
  };

  const valueItems = (field: F): MenuItem[] => {
    const index = plain(field);
    const condition = index < 0 ? undefined : (filter.rules[index] as FilterCondition<F>);
    const items: MenuItem[] = [];
    if (invertible(field)) {
      items.push({
        kind: "custom",
        label: "Is or is not",
        render: () => <IsNot not={negates(field)} onChange={(not) => negate(field, not)} />,
      });
    }
    if (set === undefined && (field as string) === "assigneeType") {
      items.push({ kind: "pick", label: "Anyone", checked: condition === undefined, keep: true, onPick: () => change({ ...filter, rules: filter.rules.filter((rule) => isGroup(rule) || rule.field !== field) }) });
    }
    const property = set === undefined ? propertyOf(state.properties, field as string as Field) : undefined;
    const put = (values: FilterCondition["values"]): void => {
      if (index < 0) {
        if (values.length > 0 && conditionCount(filter) < VIEW_LIMITS.conditions) change({ ...filter, rules: [...filter.rules, { field, values }] });
      } else change(withRule(filter, index, values.length === 0 ? null : { ...condition!, values }));
    };
    const held = condition as unknown as FilterCondition | undefined;
    if (property !== undefined && free(property, held, put) !== null) items.push({ kind: "custom", label: property.name, render: () => free(property, held, put) });
    const all = choicesOf(field);
    let head: string | undefined;
    for (const one of all) {
      if (one.head !== undefined && one.head !== head) items.push({ kind: "heading", label: (head = one.head) });
      items.push(pick(field, one.value, one.label));
    }
    const known = new Set<unknown>(all.map((one) => one.value));
    const typed = property?.type === "text" || property?.type === "link";
    const spanned = property?.type === "date" || property?.type === "number" || typed || (set === undefined && (field === "created" || field === "updated"));
    const lost = (held?.values ?? []).filter((value) => (spanValue(value) ? !spanned : !typed && !known.has(value)));
    lost.forEach((value, at) => {
      const words = spanValue(value) ? spanWords(value, todayIn()) : (field === "status" ? state.statuses.find((one) => one.key === value)?.name : undefined) ?? "Unknown";
      items.push({ kind: "pick", label: at === 0 ? words : `${words} (${at + 1})`, checked: true, keep: true, onPick: () => put(held!.values.filter((one) => one !== value)) });
    });
    if (all.length === 0) items.push({ kind: "heading", label: "Nothing to choose from" });
    if (set === undefined && (field === "created" || field === "updated")) {
      items.push({ kind: "line" });
      items.push({ kind: "heading", label: "Between" });
      items.push({
        kind: "custom",
        label: "Between two days",
        render: () => <Span condition={held} put={put} />,
      });
    }
    return items;
  };

  const fieldRow = (field: F): MenuItem => {
    const index = plain(field);
    const count = index < 0 ? 0 : valueCount(filter.rules[index] as FilterCondition<F>);
    const property = set === undefined ? propertyOf(state.properties, field as string as Field) : undefined;
    const icon = set !== undefined ? set.icon(field) : property === undefined ? FIELD_GLYPH[field as string as FilterField] : TYPE_ICON[property.type];
    return { kind: "sub", label: nameOf(field), icon, ...(count > 0 && { value: `${count} chosen` }), items: valueItems(field), search: choicesOf(field).length > SEARCHED || choicesOf(field).some((one) => state.members.some((member) => member.userId === one.value) || state.agents.some((agent) => agent.id === one.value)) };
  };

  const onKey = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Escape" && query !== "") {
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.closest("[role=menu]")?.querySelector<HTMLElement>("[data-row]:not([data-row=custom]):not(:disabled)")?.click();
    }
  };
  const search: MenuItem = {
    kind: "custom",
    label: "Search filters",
    pad: "none",
    render: () => (
      <MenuSearch
        role="searchbox"
        aria-label="Search filters"
        placeholder={set === undefined ? "Filter by field or value" : "Search filters"}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKey}
      />
    ),
  };

  const every = everyField;
  const offered = new Set<string>(every);
  const strays = filter.rules.flatMap((rule, index): MenuItem[] => {
    if (isGroup(rule) || (offered.has(rule.field) && plain(rule.field) === index)) return [];
    const words = set === undefined ? ruleWords(rule as unknown as FilterCondition, named) : nameOf(rule.field);
    return [{ kind: "act", label: words, icon: X, onPick: () => change(withRule(filter, index, null)) }];
  });
  const grouped = filter.rules.reduce((sum, rule) => sum + (isGroup(rule) ? rule.rules.length : 0), 0);
  const reset: MenuItem[] = (changes ?? filter.rules.length) === 0 ? [] : [{ kind: "line" }, { kind: "act", label: "Reset filters", icon: RotateCcw, onPick: onReset ?? (() => change({ ...filter, rules: [] })) }];
  let items: MenuItem[];
  if (needle === "") {
    if (set !== undefined) {
      items = [search, ...strays, ...(strays.length > 0 ? [{ kind: "line" } satisfies MenuItem] : []), ...set.groups.flatMap((group, index): MenuItem[] => [...(index > 0 ? [{ kind: "line" } satisfies MenuItem] : []), ...group.map(fieldRow)]), ...reset];
    } else {
      const own = (fieldsOf(state.properties) as string[] as F[]).map(fieldRow);
      items = [search, ...strays, ...(strays.length > 0 ? [{ kind: "line" } satisfies MenuItem] : []), ...(FILTER_FIELDS as readonly string[] as readonly F[]).map(fieldRow), ...(own.length > 0 ? [{ kind: "line" } satisfies MenuItem, ...own] : []), { kind: "line" }, { kind: "act", label: "Advanced…", icon: SlidersHorizontal, ...(grouped > 0 && { value: `${grouped} chosen` }), onPick: () => void (toAdvanced.current = true) }, ...reset];
    }
  } else {
    const fields = every.filter((field) => nameOf(field).toLowerCase().includes(needle)).map(fieldRow);
    const values = every.flatMap((field) =>
      choicesOf(field)
        .filter((one) => one.label.toLowerCase().includes(needle))
        .map((one) => pick(field, one.value, `${nameOf(field)}: ${one.label}`)),
    ).slice(0, FOUND);
    items = [search, ...fields, ...values];
    if (fields.length + values.length === 0) items.push({ kind: "heading", label: "No filter is called that" });
  }

  if (only !== undefined) items = valueItems(only);

  return (
    <ActionMenu
      anchor={at.anchor}
      label={only === undefined ? "Filter" : nameOf(only)}
      {...(only !== undefined && { search: choicesOf(only).length > SEARCHED })}
      items={items}
      onClose={() => {
        if (toAdvanced.current) {
          toAdvanced.current = false;
          setAdvanced(true);
        } else onClose();
      }}
    />
  );
}
