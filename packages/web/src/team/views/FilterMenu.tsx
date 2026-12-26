import { FILTER_FIELDS, VIEW_LIMITS, type FilterCondition, type FilterField, type FilterGroup, type ViewFilter } from "@reemoat/protocol";
import { CalendarClock, CalendarPlus, CircleDot, FolderKanban, Folder, History, Link2, Loader, Mail, Plus, SignalHigh, SlidersHorizontal, Tag, Trash2, User, UserPen } from "lucide-react";
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { CHECKBOX } from "../../ui/kit/Field";
import { DayField } from "../../ui/kit/DayField";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { MenuIcon, MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { AgentAvatar, LabelDot, PersonAvatar, PriorityMark, StatusMark } from "../parts";
import type { Priority, TaskStatus } from "../types";
import { choices, chosenValues, conditionCount, FIELD_NAME, INVERTIBLE, isGroup, spanValue, toggled, toggleValue, withRule, type Named } from "./filter";

const SEARCHED = 8;
const FOUND = 40;

const FIELD_GLYPH: Record<FilterField, MenuIcon> = {
  status: CircleDot, priority: SignalHigh, creator: UserPen, label: Tag, assignee: User, project: Folder, projectStatus: FolderKanban, relation: Link2,
  due: CalendarClock, created: CalendarPlus, updated: History, working: Loader, unread: Mail,
};

/** Where a filter opens, and which field it opens at: the funnel opens them all, a chip opens its own. */
export interface FilterAt {
  anchor: RefObject<Element | null>;
  field: FilterField | "advanced" | null;
}

/** A span of one's own days, for the two date fields. */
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
      <DayField label="From" placeholder="From" value={from} onChange={(next) => set(next, to)} />
      <span className="text-faint" aria-hidden="true">–</span>
      <DayField label="To" placeholder="To" value={to} onChange={(next) => set(from, next)} />
    </div>
  );
}

function Check({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }): ReactNode {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
      <input type="checkbox" className={CHECKBOX} checked={on} onChange={onToggle} />
      <span className="min-w-0 truncate">{children}</span>
    </label>
  );
}

function Values({ field, named, chosen, onToggle }: { field: FilterField; named: Named; chosen: ReadonlySet<unknown>; onToggle: (value: string) => void }): ReactNode {
  const all = choices(field, named);
  return (
    <>
      {all.map((one) => (
        <Check key={one.value} on={chosen.has(one.value)} onToggle={() => onToggle(one.value)}>{one.label}</Check>
      ))}
      {all.length === 0 && <p className="py-1 text-xs text-faint">Nothing to choose from.</p>}
    </>
  );
}

function Match({ label, value, onChange }: { label: string; value: "all" | "any"; onChange: (next: "all" | "any") => void }): ReactNode {
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      {label}
      <QuietPick
        look="chip"
        label={label}
        items={[{ value: "all", label: "All of these" }, { value: "any", label: "Any of these" }]}
        value={value}
        onChange={onChange}
        trigger={<span className="text-fg">{value === "all" ? "All" : "Any"}</span>}
      />
    </div>
  );
}

function Group({ group, named, full, put }: { group: FilterGroup; named: Named; full: boolean; put: (next: FilterGroup | null) => void }): ReactNode {
  const set = (index: number, next: FilterCondition | null): void => {
    const rules = next === null ? group.rules.filter((_, at) => at !== index) : group.rules.map((one, at) => (at === index ? next : one));
    put(rules.length === 0 ? null : { ...group, rules });
  };
  return (
    <fieldset className="rounded-lg border border-edge p-2">
      <legend className="sr-only">Group of conditions</legend>
      <div className="flex items-center justify-between gap-2">
        <Match label="Match" value={group.match} onChange={(match) => put({ ...group, match })} />
        <IconButton icon={Trash2} label="Remove group" size="sm" onClick={() => put(null)} />
      </div>
      {group.rules.map((condition, index) => (
        <div key={index} className="mt-1 border-t border-edge pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <QuietPick
              look="chip"
              label="Field"
              items={FILTER_FIELDS.map((field) => ({ value: field, label: FIELD_NAME[field] }))}
              value={condition.field}
              onChange={(field) => set(index, { field, values: [] })}
              trigger={<span className="text-fg">{FIELD_NAME[condition.field]}</span>}
            />
            {INVERTIBLE.has(condition.field) && <Check on={condition.not === true} onToggle={() => set(index, { ...condition, not: condition.not !== true })}>is not</Check>}
            <span className="flex-1" />
            <IconButton icon={Trash2} label="Remove condition" size="sm" onClick={() => set(index, null)} />
          </div>
          <div className="max-h-44 overflow-y-auto pl-2">
            <Values field={condition.field} named={named} chosen={new Set(condition.values)} onToggle={(value) => set(index, toggled(condition, value))} />
          </div>
        </div>
      ))}
      <Button size="sm" tone="ghost" disabled={full} onClick={() => put({ ...group, rules: [...group.rules, { field: "priority", values: [] }] })}>
        <Icon as={Plus} size={13} />
        Add a condition
      </Button>
    </fieldset>
  );
}

function Advanced({ anchor, filter, named, change, onClose }: { anchor: RefObject<Element | null>; filter: ViewFilter; named: Named; change: (next: ViewFilter) => void; onClose: () => void }): ReactNode {
  const full = conditionCount(filter) >= VIEW_LIMITS.conditions;
  return (
    <Popover anchor={anchor} label="Advanced filter" width="22rem" onClose={onClose}>
      <section aria-label="Advanced filter" className="flex flex-col gap-2 p-1">
        <Match label="Tasks must match" value={filter.match} onChange={(match) => change({ ...filter, match })} />
        {filter.rules.map((rule, index) =>
          isGroup(rule) ? <Group key={index} group={rule} named={named} full={full} put={(next) => change(withRule(filter, index, next))} /> : null,
        )}
        <Button size="sm" disabled={full || filter.rules.length >= VIEW_LIMITS.conditions} onClick={() => change({ ...filter, rules: [...filter.rules, { match: "any", rules: [{ field: "status", values: [] }] }] })}>
          <Icon as={Plus} size={13} />
          Add a group
        </Button>
      </section>
    </Popover>
  );
}

export function FilterMenu({ at, filter, change, onClose }: { at: FilterAt; filter: ViewFilter; change: (next: ViewFilter) => void; onClose: () => void }): ReactNode {
  const { state } = useApp();
  const [query, setQuery] = useState("");
  const [advanced, setAdvanced] = useState(at.field === "advanced");
  const toAdvanced = useRef(false);
  const named: Named = { members: state.members, agents: state.agents, projects: state.projects, labels: state.labels, statuses: state.statuses };
  const needle = query.trim().toLowerCase();
  const plain = (field: FilterField): number => filter.rules.findIndex((rule) => !isGroup(rule) && rule.field === field);

  if (advanced) return <Advanced anchor={at.anchor} filter={filter} named={named} change={change} onClose={onClose} />;

  const mark = (field: FilterField, value: string): ReactNode => {
    if (field === "status") return <StatusMark status={value as TaskStatus} />;
    if (field === "priority") return <PriorityMark priority={value as Priority} choice />;
    if (field === "label") {
      const found = state.labels.find((one) => one.id === value);
      return found === undefined ? undefined : <LabelDot color={found.color} />;
    }
    if (field !== "assignee" && field !== "creator") return undefined;
    if (value === "none") return undefined;
    const agent = state.agents.find((one) => one.id === value);
    if (agent !== undefined) return <AgentAvatar agent={agent} size={16} />;
    const member = state.members.find((one) => one.userId === value);
    return member === undefined ? undefined : <PersonAvatar id={member.userId} name={member.name || member.email || "Somebody"} size={16} />;
  };

  const pick = (field: FilterField, value: string, label: string): MenuItem => ({
    kind: "pick",
    label,
    mark: ((one) => (one === undefined ? undefined : <span aria-hidden="true" className="inline-flex">{one}</span>))(mark(field, value)),
    checked: chosenValues(filter, field).has(value),
    keep: true,
    onPick: () => change(toggleValue(filter, field, value)),
  });

  const valueItems = (field: FilterField): MenuItem[] => {
    const index = plain(field);
    const condition = index < 0 ? undefined : (filter.rules[index] as FilterCondition);
    const items: MenuItem[] = [];
    const all = choices(field, named);
    for (const one of all) items.push(pick(field, one.value, one.label));
    if (all.length === 0) items.push({ kind: "heading", label: "Nothing to choose from" });
    if (field === "created" || field === "updated") {
      items.push({ kind: "line" });
      items.push({ kind: "heading", label: "Between" });
      items.push({
        kind: "custom",
        label: "Between two days",
        render: () => (
          <Span
            condition={condition}
            put={(values) => {
              if (index < 0) {
                if (values.length > 0 && conditionCount(filter) < VIEW_LIMITS.conditions) change({ ...filter, rules: [...filter.rules, { field, values }] });
              } else change(withRule(filter, index, values.length === 0 ? null : { ...condition!, values }));
            }}
          />
        ),
      });
    }
    if (INVERTIBLE.has(field)) {
      items.push({ kind: "line" });
      items.push({
        kind: "pick",
        label: "Is not one of these",
        checked: condition?.not === true,
        keep: true,
        onPick: () => condition !== undefined && change(withRule(filter, index, { ...condition, not: condition.not !== true })),
      });
    }
    return items;
  };

  const fieldRow = (field: FilterField): MenuItem => {
    const index = plain(field);
    const count = index < 0 ? 0 : (filter.rules[index] as FilterCondition).values.length;
    return { kind: "sub", label: FIELD_NAME[field], icon: FIELD_GLYPH[field], ...(count > 0 && { value: `${count} chosen` }), items: valueItems(field), search: choices(field, named).length > SEARCHED };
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
    render: () => (
      <input
        type="text"
        role="searchbox"
        aria-label="Search filters"
        placeholder="Search filters"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKey}
        autoComplete="off"
        spellCheck={false}
        className="min-h-9 w-full rounded-md border border-edge-strong bg-surface px-3 text-sm outline-none [@media(pointer:coarse)]:min-h-11"
      />
    ),
  };

  let items: MenuItem[];
  if (typeof at.field === "string" && at.field !== "advanced") {
    const field = at.field;
    const all = valueItems(field);
    const found = needle === "" ? all : all.filter((one) => one.kind === "pick" && one.label.toLowerCase().includes(needle));
    items = [{ kind: "heading", label: FIELD_NAME[field] }, ...(choices(field, named).length > SEARCHED ? [search] : []), ...found];
  } else if (needle === "") {
    items = [search, ...FILTER_FIELDS.map(fieldRow), { kind: "line" }, { kind: "act", label: "Advanced…", icon: SlidersHorizontal, onPick: () => void (toAdvanced.current = true) }];
  } else {
    const fields = FILTER_FIELDS.filter((field) => FIELD_NAME[field].toLowerCase().includes(needle)).map(fieldRow);
    const values = FILTER_FIELDS.flatMap((field) =>
      choices(field, named)
        .filter((one) => one.label.toLowerCase().includes(needle))
        .map((one) => pick(field, one.value, `${FIELD_NAME[field]}: ${one.label}`)),
    ).slice(0, FOUND);
    items = [search, ...fields, ...values];
    if (fields.length + values.length === 0) items.push({ kind: "heading", label: "No filter is called that" });
  }

  return (
    <ActionMenu
      anchor={at.anchor}
      label="Filter"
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
