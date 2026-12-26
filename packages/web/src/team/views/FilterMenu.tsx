import { FILTER_FIELDS, VIEW_LIMITS, type FilterCondition, type FilterField, type FilterGroup, type ViewFilter } from "@reemoat/protocol";
import { ChevronRight, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, Icon, IconButton, SEARCH_FIELD } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { useApp } from "../context";
import { Modal } from "../parts";
import { choices, chosenValues, conditionCount, FIELD_NAME, INVERTIBLE, isGroup, spanValue, toggled, toggleValue, withRule, type Named } from "./filter";

const MANY = 40;

function Check({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }): ReactNode {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
      <input type="checkbox" className={CHECKBOX} checked={on} onChange={onToggle} />
      <span className="min-w-0 truncate">{children}</span>
    </label>
  );
}

/** A span of one's own days, for the two date fields. */
function Range({ condition, put }: { condition: FilterCondition | undefined; put: (values: FilterCondition["values"]) => void }): ReactNode {
  const held = condition?.values.find(spanValue);
  const [from, setFrom] = useState(held?.from ?? "");
  const [to, setTo] = useState(held?.to ?? "");
  const set = (a: string, b: string): void => {
    setFrom(a);
    setTo(b);
    const rest = (condition?.values ?? []).filter((one) => !spanValue(one));
    if (a !== "" && b !== "") put([...rest, { from: a, to: b }]);
    else if (held !== undefined) put(rest);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 py-1 text-xs text-muted">
      <label className="flex items-center gap-1">From<input type="date" value={from} onChange={(event) => set(event.target.value, to)} className={`${FIELD} w-auto`} /></label>
      <label className="flex items-center gap-1">To<input type="date" value={to} onChange={(event) => set(from, event.target.value)} className={`${FIELD} w-auto`} /></label>
    </div>
  );
}

function Values({ field, named, chosen, needle, onToggle }: { field: FilterField; named: Named; chosen: ReadonlySet<unknown>; needle: string; onToggle: (value: string) => void }): ReactNode {
  const all = choices(field, named);
  const found = needle === "" || FIELD_NAME[field].toLowerCase().includes(needle) ? all : all.filter((one) => one.label.toLowerCase().includes(needle));
  const shown = found.slice(0, MANY);
  return (
    <>
      {shown.map((one) => (
        <Check key={one.value} on={chosen.has(one.value)} onToggle={() => onToggle(one.value)}>{one.label}</Check>
      ))}
      {found.length > shown.length && <p className="py-1 text-2xs text-faint">{found.length - shown.length} more; search to find them.</p>}
      {all.length === 0 && <p className="py-1 text-xs text-faint">Nothing to choose from.</p>}
    </>
  );
}

export function FilterMenu({ filter, change, reset, onClose }: { filter: ViewFilter; change: (next: ViewFilter) => void; reset: () => void; onClose: () => void }): ReactNode {
  const { state } = useApp();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<FilterField | null>(null);
  const [advanced, setAdvanced] = useState(() => filter.match === "any" || filter.rules.some(isGroup));
  const named: Named = { members: state.members, agents: state.agents, projects: state.projects, labels: state.labels, statuses: state.statuses };
  const needle = query.trim().toLowerCase();
  const fields = FILTER_FIELDS.filter((field) => needle === "" || FIELD_NAME[field].toLowerCase().includes(needle) || choices(field, named).some((one) => one.label.toLowerCase().includes(needle)));
  const plain = (field: FilterField): number => filter.rules.findIndex((rule) => !isGroup(rule) && rule.field === field);
  const full = conditionCount(filter) >= VIEW_LIMITS.conditions;
  return (
    <Modal
      title="Filter"
      onClose={onClose}
      footer={
        <>
          <Button tone="ghost" onClick={reset} disabled={filter.rules.length === 0}>Reset</Button>
          <Button tone="primary" onClick={onClose}>Done</Button>
        </>
      }
    >
      <input autoFocus type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search filters" placeholder="Search filters" className={`${SEARCH_FIELD} pl-3`} />
      <ul className="mt-2">
        {fields.map((field) => {
          const expanded = needle !== "" || open === field;
          const at = plain(field);
          const condition = at < 0 ? undefined : (filter.rules[at] as FilterCondition);
          const count = condition?.values.length ?? 0;
          return (
            <li key={field} className="border-b border-edge last:border-0">
              <button type="button" aria-expanded={expanded} onClick={() => setOpen(open === field ? null : field)} className="tap flex min-h-11 w-full items-center gap-2 text-left text-sm font-medium sm:min-h-9">
                <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${expanded ? "rotate-90" : ""}`} />
                <span className="flex-1">{FIELD_NAME[field]}</span>
                {count > 0 && <span className="rounded-full bg-brand px-1.5 text-2xs text-on-brand">{count}</span>}
              </button>
              {expanded && (
                <div className="pb-2 pl-5">
                  {condition !== undefined && INVERTIBLE.has(field) && (
                    <Check on={condition.not === true} onToggle={() => change(withRule(filter, at, { ...condition, not: condition.not !== true }))}>Is not one of these</Check>
                  )}
                  <Values field={field} named={named} needle={needle} chosen={chosenValues(filter, field)} onToggle={(value) => change(toggleValue(filter, field, value))} />
                  {(field === "created" || field === "updated") && (
                    <Range condition={condition} put={(values) => change(at < 0 ? { ...filter, rules: [...filter.rules, { field, values }] } : withRule(filter, at, values.length === 0 ? null : { ...condition!, values }))} />
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {fields.length === 0 && <p className="py-4 text-center text-sm text-muted">No filter is called that.</p>}
      <Button size="sm" tone="ghost" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>Advanced</Button>
      {advanced && (
        <section aria-label="Advanced filter" className="mt-2 flex flex-col gap-2">
          <Match label="Tasks must match" value={filter.match} onChange={(match) => change({ ...filter, match })} />
          {filter.rules.map((rule, index) =>
            isGroup(rule) ? <Group key={index} group={rule} named={named} full={full} put={(next) => change(withRule(filter, index, next))} /> : null,
          )}
          <Button size="sm" disabled={full || filter.rules.length >= VIEW_LIMITS.conditions} onClick={() => change({ ...filter, rules: [...filter.rules, { match: "any", rules: [{ field: "status", values: [] }] }] })}>
            <Icon as={Plus} size={13} />
            Add a group
          </Button>
        </section>
      )}
    </Modal>
  );
}

function Match({ label, value, onChange }: { label: string; value: "all" | "any"; onChange: (next: "all" | "any") => void }): ReactNode {
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      {label}
      <Dropdown variant="chip" label={label} items={[{ value: "all", label: "All of these" }, { value: "any", label: "Any of these" }]} value={value} onChange={onChange} trigger={<span className="text-fg">{value === "all" ? "All" : "Any"}</span>} />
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
            <Dropdown
              variant="chip"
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
            <Values field={condition.field} named={named} needle="" chosen={new Set(condition.values)} onToggle={(value) => set(index, toggled(condition, value))} />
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
