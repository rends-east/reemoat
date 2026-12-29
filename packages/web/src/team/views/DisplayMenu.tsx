import { LAYOUT_GROUPS, propField, propId, type PropertyType, type PropField, type ViewDefinition, type ViewGroup, type ViewLayout, type ViewSort } from "@reemoat/protocol";
import { ArrowDown, ArrowUp, ChartGantt, Columns3, LayoutList, Rows3, Table2 } from "lucide-react";
import type { ComponentType, ReactNode, RefObject } from "react";
import { Checkbox, Divider, FormRow, Pill, QuietPick as KitPick } from "@reemoat/ui";
import { Icon, IconButton, menuRow } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { SMALL_HEADING, StatusMark, useStatuses } from "../parts";
import { liveStatuses } from "../statuses";
import type { TaskStatus } from "../types";
import { COLUMN_IDS, COLUMN_NAME, columnsOf, widthFor } from "./columns";
import { useApp } from "../context";
import { fieldsOf, living, propertyOf, SORTED_TYPES } from "../properties/model";

export const LAYOUT_NAME: Record<ViewLayout, string> = { board: "Board", list: "List", table: "Table", lanes: "Swimlanes", gantt: "Dates" };
const LAYOUT_GLYPH: Record<ViewLayout, ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>> = {
  board: Columns3, list: LayoutList, table: Table2, gantt: ChartGantt, lanes: Rows3,
};
const LAYOUT_ORDER = ["board", "list", "table", "gantt", "lanes"] as const satisfies readonly ViewLayout[];
const GROUP_NAME: Record<ViewGroup, string> = { status: "Status", assignee: "Assignee", project: "Project", parent: "Parent task", none: "Nothing" };
export const SORT_NAME: Record<ViewSort, string> = {
  manual: "Manual order", status: "Status", priority: "Priority", startOn: "Start date", dueOn: "Due date", createdAt: "Created", updatedAt: "Last updated", title: "Title",
};
const SORT_ORDER = ["manual", "status", "priority", "startOn", "dueOn", "createdAt", "updatedAt", "title"] as const satisfies readonly ViewSort[];
const NEWEST: ReadonlySet<ViewSort> = new Set(["createdAt", "updatedAt"]);

const ROW = "flex min-h-9 items-center justify-between gap-3 [@media(pointer:coarse)]:min-h-11";

export interface ViewRow {
  label: string;
  icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  onPick: () => void;
  danger?: boolean;
}

/** Another layout keeps what it can: the grouping where it has it. */
export function withLayout(definition: ViewDefinition, layout: ViewLayout): ViewDefinition {
  const groups = LAYOUT_GROUPS[layout];
  return { ...definition, layout, group: (groups as readonly string[]).includes(definition.group) || (propId(definition.group) !== null && layout !== "list" && layout !== "gantt") ? definition.group : groups[0]! };
}

function Chip({ on, onToggle, disabled = false, children }: { on: boolean; onToggle: () => void; disabled?: boolean; children: ReactNode }): ReactNode {
  return <Pill bare selected={on} disabled={disabled} onClick={onToggle}><span className="inline-flex items-center gap-1">{children}</span></Pill>;
}

function Chips({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div role="group" aria-label={label} className="px-4 pt-3">
      <p aria-hidden="true" className={`${SMALL_HEADING} pb-1.5`}>{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function DisplayMenu({
  anchor,
  definition,
  change,
  onClose,
  rows,
}: {
  anchor: RefObject<Element | null>;
  definition: ViewDefinition;
  change: (next: ViewDefinition) => void;
  onClose: () => void;
  rows: readonly ViewRow[];
}): ReactNode {
  const { layout, group, sort } = definition;
  const statuses = useStatuses();
  const { state } = useApp();
  const own = living(state.properties);
  const wordOf = (names: Readonly<Record<string, string>>, key: string): string => propertyOf(state.properties, key)?.name ?? names[key] ?? "Property";
  const theirs = (types: readonly PropertyType[]): { value: PropField; label: string; line?: boolean }[] =>
    fieldsOf(state.properties, types).map((value, at) => ({ value, label: wordOf({}, value), line: at === 0 }));
  const statused = layout === "board" || layout === "list" ? group === "status" : layout === "lanes" || group === "status";
  const manual = layout === "lanes" || group === "status";
  const columns = columnsOf(definition);
  const groups = LAYOUT_GROUPS[layout];
  const grouped = layout === "board" || layout === "table" || layout === "lanes" ? theirs(["select"]) : [];
  const sortKey = sort.key === "manual" && !manual ? "updatedAt" : sort.key;
  const harmless = rows.filter((one) => one.danger !== true);
  const danger = rows.filter((one) => one.danger === true);
  const row = (one: ViewRow): ReactNode => (
    <button
      key={one.label}
      type="button"
      onClick={() => {
        onClose();
        one.onPick();
      }}
      className={`${menuRow("start")} tap press ${one.danger === true ? "text-danger hover:bg-danger/10 focus-visible:bg-danger/10" : "text-fg hover:bg-raised focus-visible:bg-raised"}`}
    >
      <span className="inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center">
        <Icon as={one.icon} size={16} />
      </span>
      <span className="min-w-0 flex-1 truncate">{one.label}</span>
    </button>
  );
  return (
    <Popover anchor={anchor} align="right" label="Display" holds="rows" width="20rem" onClose={onClose} initialFocus={(panel) => panel.querySelector<HTMLElement>("[aria-pressed=true]")}>
      <div role="group" aria-label="Layout" className="grid grid-cols-5 gap-0.5 px-4 pb-1">
        {LAYOUT_ORDER.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={one === layout}
            onClick={() => change(withLayout(definition, one))}
            className={`tap press flex min-h-14 flex-col items-center justify-center gap-1 rounded-md px-0.5 text-2xs [@media(pointer:coarse)]:min-h-16 ${
              one === layout ? "bg-raised font-medium text-fg shadow-inner" : "text-muted hover:bg-raised hover:text-fg"
            }`}
          >
            <Icon as={LAYOUT_GLYPH[one]} size={18} />
            {LAYOUT_NAME[one]}
          </button>
        ))}
      </div>
      <div>
        {groups.length + grouped.length > 1 && (
          <FormRow label={layout === "lanes" ? "Rows" : "Group by"}>
            <KitPick
              label={layout === "lanes" ? "Rows" : "Group by"}
              value={group}
              align="right"
              look="words"
              items={[...groups.map((one): { value: ViewGroup | PropField; label: string; line?: boolean } => ({ value: one, label: GROUP_NAME[one] })), ...grouped]}
              onChange={(next) => change({ ...definition, group: next })}
              trigger={<span>{wordOf(GROUP_NAME, group)}</span>}
            />
          </FormRow>
        )}
        <FormRow label="Sort by">
          <KitPick
            label="Sort by"
            value={sortKey}
            align="right"
            look="words"
            items={[...SORT_ORDER.filter((key) => key !== "manual" || manual).map((key): { value: ViewSort | PropField; label: string; line?: boolean } => ({ value: key, label: SORT_NAME[key] })), ...theirs(SORTED_TYPES)]}
            onChange={(key) => change({ ...definition, sort: { key, dir: (NEWEST as ReadonlySet<string>).has(key) ? "desc" : "asc" } })}
            trigger={<span>{wordOf(SORT_NAME, sortKey)}</span>}
          />
          {sort.key !== "manual" && (
            <IconButton
              icon={sort.dir === "asc" ? ArrowUp : ArrowDown}
              label={sort.dir === "asc" ? "Ascending, turn it round" : "Descending, turn it round"}
              size="chip"
              onClick={() => change({ ...definition, sort: { key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" } })}
            />
          )}
        </FormRow>
        {layout === "table" && (
          <div className={`${ROW} px-4`}>
            <Checkbox label="Subtasks under their parent" checked={definition.subtasks} onChange={(on) => change({ ...definition, subtasks: on })} />
          </div>
        )}
      </div>
      {statused && (
        <Chips label={layout === "board" || layout === "lanes" ? "Columns" : "Statuses"}>
          {liveStatuses(statuses).map(({ key: status, name }) => (
            <Chip
              key={status}
              on={!definition.hidden.includes(status)}
              onToggle={() => change({ ...definition, hidden: definition.hidden.includes(status) ? definition.hidden.filter((one) => one !== status) : [...definition.hidden, status] })}
            >
              <span aria-hidden="true" className="inline-flex"><StatusMark status={status as TaskStatus} /></span>
              {name}
            </Chip>
          ))}
        </Chips>
      )}
      {layout === "table" && (
        <Chips label="Columns">
          {COLUMN_IDS.map((id) => {
            const on = columns.some((one) => one.id === id);
            return (
              <Chip key={id} on={on} disabled={id === "title"} onToggle={() => change({ ...definition, columns: on ? columns.filter((one) => one.id !== id) : [...columns, { id, width: widthFor(id) }] })}>
                {COLUMN_NAME[id]}
              </Chip>
            );
          })}
          {own.length > 0 && <div className="w-full"><Divider /></div>}
          {own.map((one) => {
            const id = propField(one.id);
            const on = columns.some((column) => column.id === id);
            return (
              <Chip key={id} on={on} onToggle={() => change({ ...definition, columns: on ? columns.filter((column) => column.id !== id) : [...columns, { id, width: widthFor(id) }] })}>
                {one.name}
              </Chip>
            );
          })}
        </Chips>
      )}
      {(layout === "board" || layout === "lanes") && own.length > 0 && (
        <Chips label="On cards">
          {own.map((one) => {
            const id = propField(one.id);
            const on = definition.card.includes(id);
            return (
              <Chip key={id} on={on} onToggle={() => change({ ...definition, card: on ? definition.card.filter((other) => other !== id) : [...definition.card, id] })}>
                {one.name}
              </Chip>
            );
          })}
        </Chips>
      )}
      {rows.length > 0 && (
        <>
          <div role="separator" className="mt-3 mb-1 h-px bg-edge" />
          <p className={`${SMALL_HEADING} px-2.5 pt-1 pb-1`}>This view</p>
          {harmless.map(row)}
          {danger.length > 0 && harmless.length > 0 && <div role="separator" className="my-1 h-px bg-edge" />}
          {danger.map(row)}
        </>
      )}
    </Popover>
  );
}
