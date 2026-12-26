import { LAYOUT_GROUPS, type ViewDefinition, type ViewGroup, type ViewLayout, type ViewSort } from "@reemoat/protocol";
import { AlignLeft, ArrowDown, ArrowUp, ChartGantt, Columns3, GitPullRequest, LayoutList, Rows3, Table2 } from "lucide-react";
import type { ComponentType, ReactNode, RefObject } from "react";
import { Icon, IconButton, menuRow } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import { SMALL_HEADING, StatusMark, useStatuses } from "../parts";
import { liveStatuses } from "../statuses";
import type { TaskStatus } from "../types";
import { COLUMN_IDS, COLUMN_NAME, columnsOf, DEFAULT_WIDTH } from "./columns";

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
const CHIP = "tap press inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs [@media(pointer:coarse)]:min-h-11";

export interface ViewRow {
  label: string;
  icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  onPick: () => void;
  danger?: boolean;
}

/** Another layout keeps what it can: the grouping where it has it. */
export function withLayout(definition: ViewDefinition, layout: ViewLayout): ViewDefinition {
  const groups = LAYOUT_GROUPS[layout];
  return { ...definition, layout, group: groups.includes(definition.group) ? definition.group : groups[0]! };
}

function Chip({ on, onToggle, disabled = false, children }: { on: boolean; onToggle: () => void; disabled?: boolean; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
      className={`${CHIP} ${on ? "border-edge-strong bg-raised font-medium text-fg shadow-inner" : "border-dashed border-edge text-muted hover:bg-raised hover:text-fg"} disabled:opacity-60`}
    >
      {children}
    </button>
  );
}

function Chips({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <div role="group" aria-label={label} className="px-2 pt-3">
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
  const statused = layout === "board" || layout === "list" ? group === "status" : layout === "lanes" || group === "status";
  const manual = layout === "lanes" || group === "status";
  const columns = columnsOf(definition);
  const groups = LAYOUT_GROUPS[layout];
  const flip = (field: string): void => change({ ...definition, card: definition.card.includes(field) ? definition.card.filter((one) => one !== field) : [...definition.card, field] });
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
    <Popover anchor={anchor} align="right" label="Display" width="20rem" onClose={onClose} initialFocus={(panel) => panel.querySelector<HTMLElement>("[aria-pressed=true]")}>
      <div role="group" aria-label="Layout" className="grid grid-cols-5 gap-0.5 pb-1">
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
      <div className="px-2">
        {groups.length > 1 && (
          <div className={ROW}>
            <span className="text-sm text-muted">{layout === "lanes" ? "Rows" : "Group by"}</span>
            <QuietPick
              label={layout === "lanes" ? "Rows" : "Group by"}
              value={group}
              align="right"
              items={groups.map((one) => ({ value: one, label: GROUP_NAME[one] }))}
              onChange={(next) => change({ ...definition, group: next })}
              trigger={<span>{GROUP_NAME[group]}</span>}
            />
          </div>
        )}
        <div className={`${ROW} gap-1`}>
          <span className="flex-1 text-sm text-muted">Sort by</span>
          <QuietPick
            label="Sort by"
            value={sortKey}
            align="right"
            items={SORT_ORDER.filter((key) => key !== "manual" || manual).map((key) => ({ value: key, label: SORT_NAME[key] }))}
            onChange={(key) => change({ ...definition, sort: { key, dir: NEWEST.has(key) ? "desc" : "asc" } })}
            trigger={<span>{SORT_NAME[sortKey]}</span>}
          />
          {sort.key !== "manual" && (
            <IconButton
              icon={sort.dir === "asc" ? ArrowUp : ArrowDown}
              label={sort.dir === "asc" ? "Ascending, turn it round" : "Descending, turn it round"}
              size="chip"
              onClick={() => change({ ...definition, sort: { key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" } })}
            />
          )}
        </div>
        {layout === "table" && (
          <label className={ROW}>
            <span className="text-sm text-muted">Subtasks under their parent</span>
            <input type="checkbox" className={CHECKBOX} checked={definition.subtasks} onChange={() => change({ ...definition, subtasks: !definition.subtasks })} />
          </label>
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
              <Chip key={id} on={on} disabled={id === "title"} onToggle={() => change({ ...definition, columns: on ? columns.filter((one) => one.id !== id) : [...columns, { id, width: DEFAULT_WIDTH[id] }] })}>
                {COLUMN_NAME[id]}
              </Chip>
            );
          })}
        </Chips>
      )}
      {(layout === "board" || layout === "lanes") && (
        <Chips label="On the card">
          <Chip on={definition.card.includes("description")} onToggle={() => flip("description")}>
            <Icon as={AlignLeft} size={13} />
            Description
          </Chip>
          <Chip on={definition.card.includes("pulls")} onToggle={() => flip("pulls")}>
            <Icon as={GitPullRequest} size={13} />
            Pull requests
          </Chip>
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
