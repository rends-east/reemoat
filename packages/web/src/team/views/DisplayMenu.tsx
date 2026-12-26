import { LAYOUT_GROUPS, VIEW_LAYOUTS, VIEW_SORTS, type ViewDefinition, type ViewGroup, type ViewLayout, type ViewSort } from "@reemoat/protocol";
import type { ReactNode } from "react";
import { Button, tabPill } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { Modal, useStatuses } from "../parts";
import { liveStatuses } from "../statuses";
import { COLUMN_IDS, COLUMN_NAME, columnsOf, DEFAULT_WIDTH } from "./columns";

export const LAYOUT_NAME: Record<ViewLayout, string> = { board: "Board", list: "List", table: "Table", lanes: "Swimlanes", gantt: "Dates" };
export const DISPLAY_HEADING = "pt-3 pb-1.5 text-2xs font-semibold tracking-wider text-faint uppercase";
const GROUP_NAME: Record<ViewGroup, string> = { status: "Status", assignee: "Assignee", project: "Project", parent: "Parent task", none: "Nothing" };
export const SORT_NAME: Record<ViewSort, string> = {
  manual: "Manual order", status: "Status", priority: "Priority", startOn: "Start date", dueOn: "Due date", createdAt: "Created", updatedAt: "Last updated", title: "Title",
};
const NEWEST: ReadonlySet<ViewSort> = new Set(["createdAt", "updatedAt"]);

/** Another layout keeps what it can: the grouping where it has it. */
export function withLayout(definition: ViewDefinition, layout: ViewLayout): ViewDefinition {
  const groups = LAYOUT_GROUPS[layout];
  return { ...definition, layout, group: groups.includes(definition.group) ? definition.group : groups[0]! };
}

function Pills<T extends string>({ label, values, name, value, onChange }: { label: string; values: readonly T[]; name: Record<T, string>; value: T; onChange: (next: T) => void }): ReactNode {
  return (
    <fieldset>
      <legend className={DISPLAY_HEADING}>{label}</legend>
      <div className="flex flex-wrap gap-1">
        {values.map((one) => (
          <button key={one} type="button" aria-pressed={one === value} onClick={() => onChange(one)} className={tabPill(one === value)}>
            {name[one]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Toggle({ on, onToggle, children, disabled = false }: { on: boolean; onToggle: () => void; children: ReactNode; disabled?: boolean }): ReactNode {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-8">
      <input type="checkbox" className={CHECKBOX} checked={on} disabled={disabled} onChange={onToggle} />
      {children}
    </label>
  );
}

export function DisplayMenu({ definition, change, onClose, children }: { definition: ViewDefinition; change: (next: ViewDefinition) => void; onClose: () => void; children?: ReactNode }): ReactNode {
  const { layout, group, sort } = definition;
  const statuses = useStatuses();
  const statused = layout === "board" || layout === "list" ? group === "status" : layout === "lanes" || group === "status";
  const manual = layout === "lanes" || group === "status";
  const columns = columnsOf(definition);
  const flip = (field: string): void => change({ ...definition, card: definition.card.includes(field) ? definition.card.filter((one) => one !== field) : [...definition.card, field] });
  return (
    <Modal title="Display" onClose={onClose} footer={<Button tone="primary" onClick={onClose}>Done</Button>}>
      <Pills label="Layout" values={VIEW_LAYOUTS} name={LAYOUT_NAME} value={layout} onChange={(next) => change(withLayout(definition, next))} />
      {LAYOUT_GROUPS[layout].length > 1 && <Pills label={layout === "lanes" ? "Rows" : "Group by"} values={LAYOUT_GROUPS[layout]} name={GROUP_NAME} value={group} onChange={(next) => change({ ...definition, group: next })} />}
      <Pills
        label="Sort by"
        values={VIEW_SORTS.filter((key) => key !== "manual" || manual)}
        name={SORT_NAME}
        value={sort.key === "manual" && !manual ? "updatedAt" : sort.key}
        onChange={(key) => change({ ...definition, sort: { key, dir: NEWEST.has(key) ? "desc" : "asc" } })}
      />
      {sort.key !== "manual" && (
        <Pills label="Direction" values={["asc", "desc"] as const} name={{ asc: "Ascending", desc: "Descending" }} value={sort.dir} onChange={(dir) => change({ ...definition, sort: { key: sort.key, dir } })} />
      )}
      {statused && (
        <fieldset>
          <legend className={DISPLAY_HEADING}>Statuses shown</legend>
          <div className="grid grid-cols-2">
            {liveStatuses(statuses).map(({ key: status, name }) => (
              <Toggle
                key={status}
                on={!definition.hidden.includes(status)}
                onToggle={() => change({ ...definition, hidden: definition.hidden.includes(status) ? definition.hidden.filter((one) => one !== status) : [...definition.hidden, status] })}
              >
                {name}
              </Toggle>
            ))}
          </div>
        </fieldset>
      )}
      {(layout === "board" || layout === "lanes") && (
        <fieldset>
          <legend className={DISPLAY_HEADING}>On the card</legend>
          <Toggle on={definition.card.includes("description")} onToggle={() => flip("description")}>Description</Toggle>
          <Toggle on={definition.card.includes("pulls")} onToggle={() => flip("pulls")}>Pull requests</Toggle>
        </fieldset>
      )}
      {layout === "table" && (
        <fieldset>
          <legend className={DISPLAY_HEADING}>Columns</legend>
          <Toggle on={definition.subtasks} onToggle={() => change({ ...definition, subtasks: !definition.subtasks })}>Subtasks under their parent</Toggle>
          <div className="grid grid-cols-2">
            {COLUMN_IDS.map((id) => {
              const on = columns.some((one) => one.id === id);
              return (
                <Toggle key={id} on={on} disabled={id === "title"} onToggle={() => change({ ...definition, columns: on ? columns.filter((one) => one.id !== id) : [...columns, { id, width: DEFAULT_WIDTH[id] }] })}>
                  {COLUMN_NAME[id]}
                </Toggle>
              );
            })}
          </div>
        </fieldset>
      )}
      {children}
    </Modal>
  );
}
