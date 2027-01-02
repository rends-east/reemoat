import { LAYOUT_GROUPS, propField, propId, type PropertyType, type PropField, type ViewDefinition, type ViewGroup, type ViewLayout, type ViewSort } from "@reemoat/protocol";
import { ArrowUpDown, ChartGantt, CircleDot, Columns3, Group, IdCard, LayoutList, Rows3 } from "lucide-react";
import { TableGlyph } from "@reemoat/ui";
import { useRef, type ComponentType, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { StatusMark, useStatuses } from "../parts";
import { liveStatuses } from "../statuses";
import type { TaskStatus } from "../types";
import { COLUMN_IDS, COLUMN_NAME, columnsOf, widthFor } from "./columns";
import { useApp } from "../context";
import { fieldsOf, living, propertyOf, SORTED_TYPES } from "../properties/model";

export const LAYOUT_NAME: Record<ViewLayout, string> = { board: "Board", list: "List", table: "Table", lanes: "Lanes", gantt: "Dates" };
const LAYOUT_GLYPH: Record<ViewLayout, ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>> = {
  board: Columns3, list: LayoutList, table: TableGlyph, gantt: ChartGantt, lanes: Rows3,
};
const LAYOUT_ORDER = ["board", "list", "table", "gantt", "lanes"] as const satisfies readonly ViewLayout[];
const GROUP_NAME: Record<ViewGroup, string> = { status: "Status", assignee: "Assignee", project: "Project", parent: "Parent task", none: "Nothing" };
export const SORT_NAME: Record<ViewSort, string> = {
  manual: "Manual order", status: "Status", priority: "Priority", startOn: "Start date", dueOn: "Due date", createdAt: "Created", updatedAt: "Last updated", title: "Title",
};
const SORT_ORDER = ["manual", "status", "priority", "startOn", "dueOn", "createdAt", "updatedAt", "title"] as const satisfies readonly ViewSort[];
const NEWEST: ReadonlySet<ViewSort> = new Set(["createdAt", "updatedAt"]);

export interface ViewRow {
  label: string;
  icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  onPick: () => void;
  danger?: boolean;
}

export function withLayout(definition: ViewDefinition, layout: ViewLayout): ViewDefinition {
  const groups = LAYOUT_GROUPS[layout];
  return { ...definition, layout, group: (groups as readonly string[]).includes(definition.group) || (propId(definition.group) !== null && layout !== "list" && layout !== "gantt") ? definition.group : groups[0]! };
}

function Layouts({ layout, onPick }: { layout: ViewLayout; onPick: (next: ViewLayout) => void }): ReactNode {
  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const tiles = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const at = tiles.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    event.stopPropagation();
    tiles[(at + (event.key === "ArrowRight" ? 1 : -1) + tiles.length) % tiles.length]?.focus();
  };
  return (
    <div className="grid grid-cols-5 gap-0.5" onKeyDown={move}>
      {LAYOUT_ORDER.map((one) => (
        <button
          key={one}
          type="button"
          role="menuitemradio"
          aria-checked={one === layout}
          tabIndex={one === layout ? 0 : -1}
          onClick={() => onPick(one)}
          className={`tap press flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-sm px-1 text-2xs whitespace-nowrap sm:[@media(pointer:fine)]:h-12 sm:[@media(pointer:fine)]:text-xs sm:[@media(pointer:fine)]:[&>svg]:size-4.5 [@media(pointer:coarse)]:h-13 ${
            one === layout ? "bg-chosen text-fg" : "text-muted hover:bg-hover hover:text-fg focus-visible:bg-hover"
          }`}
        >
          <Icon as={LAYOUT_GLYPH[one]} size={16} />
          {LAYOUT_NAME[one]}
        </button>
      ))}
    </div>
  );
}

function pick(label: string, checked: boolean, onPick: () => void, more: { mark?: ReactNode; disabled?: boolean; keep?: "one" } = {}): MenuItem {
  return { kind: "pick", label, checked, keep: true, onPick, ...more };
}

function choices<T extends string>(all: readonly { value: T; label: string; line?: boolean }[], chosen: string, onPick: (next: T) => void): MenuItem[] {
  return all.flatMap((one): MenuItem[] => [...(one.line === true ? [{ kind: "line" } as const] : []), pick(one.label, one.value === chosen, () => onPick(one.value), { keep: "one" })]);
}

const toggled = <T,>(list: readonly T[], one: T): T[] => (list.includes(one) ? list.filter((other) => other !== one) : [...list, one]);

const partly = (shown: number, all: number): { value?: string } => (shown < all ? { value: `${shown} of ${all}` } : {});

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
  const later = useRef<(() => void) | null>(null);
  const own = living(state.properties);
  const wordOf = (names: Readonly<Record<string, string>>, key: string): string => propertyOf(state.properties, key)?.name ?? names[key] ?? "Property";
  const theirs = (types: readonly PropertyType[]): { value: PropField; label: string; line?: boolean }[] =>
    fieldsOf(state.properties, types).map((value, at) => ({ value, label: wordOf({}, value), line: at === 0 }));
  const carded = layout === "board" || layout === "lanes";
  const statused = layout === "board" || layout === "list" ? group === "status" : layout === "lanes" || group === "status";
  const manual = layout === "lanes" || group === "status";
  const columns = columnsOf(definition);
  const groups = LAYOUT_GROUPS[layout];
  const grouped = layout === "board" || layout === "table" || layout === "lanes" ? theirs(["select"]) : [];
  const born = layout === "gantt" && sort.key === "manual";
  const sorted: ViewDefinition["sort"] = born ? { key: "createdAt", dir: "asc" } : sort;
  const sortKey = sorted.key === "manual" && !manual ? "updatedAt" : sorted.key;

  const items: MenuItem[] = [{ kind: "custom", label: "Layout", pad: "none", render: () => <Layouts layout={layout} onPick={(next) => change(withLayout(definition, next))} /> }, { kind: "line" }];
  if (groups.length + grouped.length > 1) {
    const all = [...groups.map((one): { value: ViewGroup | PropField; label: string; line?: boolean } => ({ value: one, label: GROUP_NAME[one] })), ...grouped];
    items.push({ kind: "sub", label: layout === "lanes" ? "Rows" : "Group by", icon: Group, value: wordOf(GROUP_NAME, group), items: choices(all, group, (next) => change({ ...definition, group: next })) });
  }
  const orders = [...SORT_ORDER.filter((key) => key !== "manual" || manual).map((key): { value: ViewSort | PropField; label: string; line?: boolean } => ({ value: key, label: SORT_NAME[key] })), ...theirs(SORTED_TYPES)];
  const turn = (dir: ViewDefinition["sort"]["dir"]): void => change({ ...definition, sort: { key: sorted.key, dir } });
  items.push({
    kind: "sub",
    label: "Sort by",
    icon: ArrowUpDown,
    value: wordOf(SORT_NAME, sortKey),
    items: [
      ...choices(orders, sortKey, (key) => change({ ...definition, sort: { key, dir: born && key === sortKey ? "asc" : (NEWEST as ReadonlySet<string>).has(key) ? "desc" : "asc" } })),
      ...(sorted.key === "manual" ? [] : [{ kind: "line" } as const, pick("Ascending", sorted.dir === "asc", () => turn("asc"), { keep: "one" }), pick("Descending", sorted.dir === "desc", () => turn("desc"), { keep: "one" })]),
    ],
  });
  if (statused) {
    const live = liveStatuses(statuses);
    items.push({
      kind: "sub",
      label: carded ? "Columns" : "Statuses",
      icon: carded ? Columns3 : CircleDot,
      ...partly(live.filter((one) => !definition.hidden.includes(one.key)).length, live.length),
      items: live.map(({ key, name }) =>
        pick(name, !definition.hidden.includes(key), () => change({ ...definition, hidden: toggled(definition.hidden, key) }), {
          mark: <span aria-hidden="true" className="inline-flex sm:[@media(pointer:fine)]:[&_svg]:size-4"><StatusMark status={key as TaskStatus} /></span>,
        }),
      ),
    });
  }
  if (layout === "table") {
    const column = (id: (typeof columns)[number]["id"], name: string, disabled = false): MenuItem => {
      const on = columns.some((one) => one.id === id);
      return pick(name, on, () => change({ ...definition, columns: on ? columns.filter((one) => one.id !== id) : [...columns, { id, width: widthFor(id) }] }), { disabled });
    };
    const every = [...COLUMN_IDS, ...own.map((one) => propField(one.id))];
    items.push({
      kind: "sub",
      label: "Columns",
      icon: Columns3,
      ...partly(every.filter((id) => columns.some((one) => one.id === id)).length, every.length),
      items: [...COLUMN_IDS.map((id) => column(id, COLUMN_NAME[id], id === "title")), { kind: "line" }, ...own.map((one) => column(propField(one.id), one.name))],
    });
  }
  if (carded && own.length > 0) {
    const chosen = own.filter((one) => definition.card.includes(propField(one.id))).length;
    items.push({
      kind: "sub",
      label: "On cards",
      icon: IdCard,
      ...(chosen > 0 && { value: String(chosen) }),
      items: own.map((one) => pick(one.name, definition.card.includes(propField(one.id)), () => change({ ...definition, card: toggled(definition.card, propField(one.id)) }))),
    });
  }
  if (layout === "board" || layout === "list" || layout === "lanes") {
    const { hideSubtasks, ...shown } = definition;
    items.push(pick("Show subtasks", hideSubtasks !== true, () => change(hideSubtasks === true ? shown : { ...definition, hideSubtasks: true })));
  }
  if (layout === "table") items.push(pick("Subtasks under their parent", definition.subtasks, () => change({ ...definition, subtasks: !definition.subtasks })));
  items.push({ kind: "line", label: "This view" });
  for (const one of rows) items.push({ kind: "act", label: one.label, icon: one.icon, ...(one.danger === true && { danger: true }), onPick: () => void (later.current = one.onPick) });

  return (
    <ActionMenu
      anchor={anchor}
      label="Display"
      width="18rem"
      large
      items={items}
      onClose={() => {
        const act = later.current;
        later.current = null;
        onClose();
        act?.();
      }}
    />
  );
}
