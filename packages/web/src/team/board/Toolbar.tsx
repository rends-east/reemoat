import { Check, ChevronDown, LayoutGrid, ListFilter, SlidersHorizontal, X } from "lucide-react";
import type { ReactNode } from "react";
import { Dropdown, Icon, IconButton, Menu, menuRow, MENU_HEADING } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { useApp } from "../context";
import { personName } from "./Assign";
import { PRIORITY_NAME, STATUS_NAME } from "../parts";
import { STATUSES, type Priority } from "../types";
import { NOBODY, SORT_NAME, VIEW_NAME, working, type BoardView, type SortKey, type ViewName } from "./view";

function Choice({ chosen, onClick, children }: { chosen: boolean; onClick: () => void; children: ReactNode }): ReactNode {
  return (
    <button type="button" role="menuitemradio" aria-checked={chosen} onClick={onClick} className={`${menuRow("center")} hover:bg-raised`}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {chosen && <Icon as={Check} size={14} />}
    </button>
  );
}

export function ViewTitle({ view, change }: { view: BoardView; change: (next: BoardView) => void }): ReactNode {
  return (
    <Dropdown<ViewName>
      variant="chip"
      label="View"
      items={(Object.keys(VIEW_NAME) as ViewName[]).map((value) => ({ value, label: VIEW_NAME[value] }))}
      value={view.name}
      onChange={(name) => change({ ...view, name })}
      trigger={<span className="truncate text-sm font-semibold text-fg">{VIEW_NAME[view.name]}</span>}
    />
  );
}

export function BoardActions({ view, change }: { view: BoardView; change: (next: BoardView) => void }): ReactNode {
  const { state } = useApp();
  const busy = state.tasks.filter(working).length;
  return (
    <>
      {busy > 0 && (
        <button
          type="button"
          aria-pressed={view.name === "working"}
          onClick={() => change({ ...view, name: view.name === "working" ? "all" : "working" })}
          className={`tap press inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap ${
            view.name === "working" ? "border-brand bg-brand/10 text-brand" : "border-edge text-brand hover:bg-raised"
          }`}
        >
          <WorkingMark />
          {busy}
          <span className="hidden lg:inline">{busy === 1 ? "agent working" : "agents working"}</span>
        </button>
      )}
      <Menu
        align="right"
        panelClassName="w-60"
        trigger={(open, toggle) => <IconButton icon={ListFilter} label="Filter" size="nav" expanded={open} onClick={toggle} active={view.assignee !== null || view.priority !== null || view.project !== null} />}
      >
        {() => (
          <>
            <p className={MENU_HEADING}>Assignee</p>
            {[{ id: null, name: "Anyone" }, { id: NOBODY, name: "Unassigned" }, ...state.members.map((one) => ({ id: one.userId, name: one.name || one.email || "Somebody" })), ...state.agents].map((one) => (
              <Choice key={one.id ?? "any"} chosen={view.assignee === one.id} onClick={() => change({ ...view, assignee: one.id })}>
                {one.name}
              </Choice>
            ))}
            <p className={MENU_HEADING}>Project</p>
            {[{ id: null, name: "Any" }, { id: NOBODY, name: "No project" }, ...state.projects].map((one) => (
              <Choice key={one.id ?? "any"} chosen={view.project === one.id} onClick={() => change({ ...view, project: one.id })}>
                {one.name}
              </Choice>
            ))}
            <p className={MENU_HEADING}>Priority</p>
            {([null, ...Object.keys(PRIORITY_NAME)] as (Priority | null)[]).map((one) => (
              <Choice key={one ?? "any"} chosen={view.priority === one} onClick={() => change({ ...view, priority: one })}>
                {one === null ? "Any" : PRIORITY_NAME[one]}
              </Choice>
            ))}
          </>
        )}
      </Menu>
      <Menu
        align="right"
        panelClassName="w-60"
        trigger={(open, toggle) => <IconButton icon={SlidersHorizontal} label="Display" size="nav" expanded={open} onClick={toggle} />}
      >
        {() => (
          <>
            <p className={MENU_HEADING}>Sort by</p>
            {(Object.keys(SORT_NAME) as SortKey[]).map((key) => (
              <Choice key={key} chosen={view.sort === key} onClick={() => change({ ...view, sort: key })}>
                {SORT_NAME[key]}
              </Choice>
            ))}
            <p className={MENU_HEADING}>On the card</p>
            <Choice chosen={view.description} onClick={() => change({ ...view, description: !view.description })}>Description</Choice>
            <p className={MENU_HEADING}>Columns</p>
            {STATUSES.map((status) => (
              <Choice
                key={status}
                chosen={!view.hidden.includes(status)}
                onClick={() => change({ ...view, hidden: view.hidden.includes(status) ? view.hidden.filter((one) => one !== status) : [...view.hidden, status] })}
              >
                {STATUS_NAME[status]}
              </Choice>
            ))}
          </>
        )}
      </Menu>
      <Dropdown
        variant="chip"
        label="Layout"
        align="right"
        className="hidden sm:block"
        items={[
          { value: "board", label: "Board" },
          { value: "list", label: "List", disabled: true, description: "Not built yet" },
          { value: "table", label: "Table", disabled: true, description: "Not built yet" },
          { value: "lanes", label: "Swimlanes", disabled: true, description: "Not built yet" },
        ]}
        value="board"
        onChange={() => {}}
        trigger={
          <span className="flex items-center gap-1.5 text-xs">
            <Icon as={LayoutGrid} size={14} />
            <span className="hidden lg:inline">Board</span>
          </span>
        }
      />
    </>
  );
}

export function FilterBar({ view, change }: { view: BoardView; change: (next: BoardView) => void }): ReactNode {
  const { state } = useApp();
  const chips: { key: string; text: string; off: BoardView }[] = [];
  if (view.assignee !== null) {
    const name = view.assignee === NOBODY ? "Unassigned" : (state.agents.find((one) => one.id === view.assignee)?.name ?? personName(state.members, view.assignee) ?? "Unknown");
    chips.push({ key: "assignee", text: `Assignee: ${name}`, off: { ...view, assignee: null } });
  }
  if (view.priority !== null) chips.push({ key: "priority", text: `Priority: ${PRIORITY_NAME[view.priority]}`, off: { ...view, priority: null } });
  if (view.project !== null) {
    const name = view.project === NOBODY ? "No project" : (state.projects.find((one) => one.id === view.project)?.name ?? "Unknown");
    chips.push({ key: "project", text: `Project: ${name}`, off: { ...view, project: null } });
  }
  if (chips.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-edge px-3 py-1.5">
      <Icon as={ChevronDown} size={12} className="text-faint" />
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={() => change(chip.off)}
          aria-label={`Remove filter ${chip.text}`}
          className="tap press inline-flex min-h-7 items-center gap-1.5 rounded-full bg-raised px-2.5 text-xs"
        >
          {chip.text}
          <Icon as={X} size={12} className="text-muted" />
        </button>
      ))}
    </div>
  );
}
