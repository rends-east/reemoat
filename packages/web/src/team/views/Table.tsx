import { AwayLink, Valued } from "@reemoat/ui";
import { matches } from "../shortcuts";
import { Dot, contentSpace, fitColumns, GroupGround, GroupLabel, leastSpace, ROW_GIVES, useColumnNeeds } from "@reemoat/ui";
import { peopleOf, propId, type PropField, type ViewDefinition, type ViewSort } from "@reemoat/protocol";
import { ArrowDown, ArrowUp, ChevronRight, EyeClosed, MoveLeft, MoveRight } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Icon, Menu, menuRow } from "../../ui/bits";
import type { LayoutProps } from "../board/Board";
import { menuClick, menuKey, TaskDots, useTaskMenu, type Where } from "../board/TaskMenu";
import { PeopleFaces } from "../board/Assign";
import { LabelChip, PRIORITY_NAME, PriorityMark, StatusMark, taskKey, day } from "../parts";
import { statusName } from "../statuses";
import { href } from "../route";
import { dayWords, labelsOf, overdue } from "../ties";
import type { Task } from "../types";
import { propertyOf, SORTED_TYPES, valueWords } from "../properties/model";
import { ValueMark } from "../properties/marks";
import { today as todayIn } from "../prefs";
import { COLUMN_NAME, columnsOf, movedColumn, resized, tableRows, widthFor, type AnyColumn, type TableRow } from "./columns";
import { nameOf, useLooks, useStable, type Looks } from "./context";
import { WakeMark } from "../squads/marks";
import { AwaitSign } from "../comments/AwaitSign";
import { GroupMark, groupName, useSettled } from "./groups";
import { openFromLink } from "./open";
import { ProjectName } from "../projects/ProjectName";

const SORT_OF: Partial<Record<string, ViewSort>> = { title: "title", status: "status", priority: "priority", startOn: "startOn", dueOn: "dueOn", createdAt: "createdAt", updatedAt: "updatedAt" };

function propertyCell(id: string, task: Task, looks: Looks): ReactNode {
  const property = propertyOf(looks.properties, id);
  const value = property === undefined ? undefined : task.properties?.[property.id];
  if (property === undefined || value === undefined) return null;
  const members = [...looks.memberList];
  const words = valueWords(property, value, members, todayIn());
  if (property.type === "link") return <AwayLink href={String(value)}>{words}</AwayLink>;
  return property.type === "select" || property.type === "person" ? <Valued mark={<ValueMark property={property} value={value} members={members} />} title={words}>{words}</Valued> : words;
}

function cell(id: AnyColumn, task: Task, looks: Looks): ReactNode {
  if (propId(id) !== null) return propertyCell(id, task, looks);
  switch (id as Exclude<AnyColumn, PropField>) {
    case "key": return <span className="text-2xs text-faint tabular-nums">{taskKey(task)}</span>;
    case "status": return <span className="flex items-center gap-1.5"><StatusMark status={task.status} />{statusName(looks.statuses, task.status)}</span>;
    case "priority": return task.priority === "none" ? null : <span className="flex items-center gap-1.5"><PriorityMark priority={task.priority} />{PRIORITY_NAME[task.priority]}</span>;
    case "assignee": return task.squadId != null && looks.squads.has(task.squadId) ? `${looks.squads.get(task.squadId)!.name} · ${looks.agents.get(task.agentId ?? "")?.name ?? "Unknown agent"}` : task.agentId !== null ? (looks.agents.get(task.agentId)?.name ?? "Unknown agent") : peopleOf(task).length > 0 ? <PeopleFaces ids={peopleOf(task)} size={16} words /> : null;
    case "project": {
      const found = looks.projects.get(task.projectId ?? "");
      return found === undefined ? null : <ProjectName project={found} size={14} />;
    }
    case "labels": return <span className="flex gap-1">{labelsOf(task, looks.labels).map((label) => <LabelChip key={label.id} label={label} />)}</span>;
    case "stage": return task.stage;
    case "subtasks": return task.children.total === 0 ? null : `${task.children.closed}/${task.children.total}`;
    case "startOn": return task.startOn === null ? null : dayWords(task.startOn);
    case "dueOn": return task.dueOn === null ? null : <span className={overdue(task, Date.now()) ? "font-medium text-danger" : ""}>{dayWords(task.dueOn)}</span>;
    case "createdAt": return day(task.createdAt);
    case "updatedAt": return day(task.updatedAt);
    case "creator": return looks.agents.get(task.createdBy)?.name ?? nameOf(looks.members.get(task.createdBy));
    case "title": return task.title;
  }
}

const Line = memo(function Line({ row, order, fresh, onFold, onMenu }: { row: Extract<TableRow, { kind: "task" }>; order: readonly AnyColumn[]; fresh: boolean; onFold: (id: string) => void; onMenu: (task: Task, where: Where) => void }): ReactNode {
  const looks = useLooks();
  const { task, depth, children, open } = row;
  return (
    <tr
      className="group/row border-b border-edge bg-page hover:[&>td]:wash-hover focus-within:[&>td]:wash-hover has-[[aria-haspopup=menu][aria-expanded=true]]:[&>td]:wash-chosen [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md"
      onContextMenu={(event) => menuClick(event, (at) => onMenu(task, { at }))}
      onKeyDown={(event) => {
        const anchor = { current: event.currentTarget.querySelector<HTMLElement>("a[data-row]") };
        if (anchor.current === null || event.target !== anchor.current || menuKey(event, () => onMenu(task, { anchor }))) return;
        const down = event.key === "ArrowDown" || matches("next", event.nativeEvent);
        if (!down && event.key !== "ArrowUp" && !matches("prev", event.nativeEvent)) return;
        const links = [...(event.currentTarget.closest("table")?.querySelectorAll<HTMLElement>("a[data-row]") ?? [])];
        links[links.indexOf(anchor.current) + (down ? 1 : -1)]?.focus();
        event.preventDefault();
      }}
    >
      {order.map((id) =>
        id === "title" ? (
          <td key={id} className="relative px-2 not-last:pr-(--pad) [@media(pointer:coarse)]:not-last:pr-12" style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}>
            <span className={`flex min-h-11 min-w-0 items-center gap-1 sm:min-h-8 group-has-[[aria-haspopup=menu][aria-expanded=true]]/row:[mask-image:linear-gradient(to_left,transparent_1.375rem,#000_2rem)] ${ROW_GIVES}`}>
              {children > 0 && (
                <button type="button" aria-expanded={open} aria-label={`Subtasks of ${taskKey(task)}`} onClick={() => onFold(task.id)} className="tap flex size-5 shrink-0 items-center justify-center">
                  <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
                </button>
              )}
              <a href={href.task(task.id)} onClick={(event) => openFromLink(event, task.id)} data-row={task.id} className={`flex min-w-0 flex-1 ${task.waiting || (task.awaits?.length ?? 0) > 0 ? "mr-3" : ""}`}><span className="truncate">{task.title}</span></a>
              <WakeMark wakeup={task.wakeup} />
              <AwaitSign task={task} />
              {fresh && <span title="New activity" className="shrink-0"><Dot tone="mark" size={6} /></span>}
            </span>
            <div className="pointer-events-none absolute inset-0 flex [@media(pointer:fine)]:pr-0.5">
              <div className="pointer-events-auto sticky right-1 ml-auto self-center rounded-md group-hover/row:bg-(--ground,var(--color-page)) group-focus-within/row:bg-(--ground,var(--color-page)) has-[[aria-expanded=true]]:bg-(--ground,var(--color-page)) group-hover/row:wash-hover group-focus-within/row:wash-hover [@media(pointer:coarse)]:right-0.5 [@media(pointer:coarse)]:bg-(--ground,var(--color-page))">
                <TaskDots task={task} open={onMenu} cell />
              </div>
            </div>
          </td>
        ) : (
          <td key={id} className="truncate px-2 text-xs not-last:pr-(--pad)">{cell(id, task, looks)}</td>
        ),
      )}
    </tr>
  );
});

export function Table({ groups, definition, change, marks, writes }: LayoutProps & { marks: ReadonlySet<string> }): ReactNode {
  const looks = useLooks();
  const menu = useTaskMenu({ writes });
  const calls = useStable({ menu: (task: Task, where: Where) => menu.open(task, where) });
  const settled = useSettled();
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [limit, setLimit] = useState(150);
  const [live, setLive] = useState<{ id: AnyColumn; width: number } | null>(null);
  const columns = columnsOf(definition).filter((one) => propId(one.id) === null || propertyOf(looks.properties, one.id) !== undefined);
  const nameOfColumn = (id: AnyColumn): string => propertyOf(looks.properties, id)?.name ?? (COLUMN_NAME as Readonly<Record<string, string>>)[id] ?? "Property";
  const sortOf = (id: AnyColumn): ViewSort | PropField | undefined => {
    const own = propertyOf(looks.properties, id);
    if (own !== undefined) return SORTED_TYPES.includes(own.type) ? (id as PropField) : undefined;
    return (SORT_OF as Readonly<Record<string, ViewSort>>)[id];
  };
  const order = columns.map((one) => one.id);
  const orderKey = order.join();
  const [held, setHeld] = useState(order);
  if (held.join() !== orderKey) setHeld(order);
  let lane = "";
  const rows = tableRows(groups, definition.group, definition.subtasks, folded);
  const shown = rows.slice(0, settled ? limit : 30);
  const scroller = useRef<HTMLDivElement | null>(null);
  const table = useRef<HTMLTableElement | null>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    const read = (): void => setRoom(node.clientWidth);
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);
  const needs = useColumnNeeds(table, columns.map((one) => one.id));
  const setBy = (one: { id: AnyColumn; width: number }): number | null => (live?.id === one.id ? live.width : one.width === widthFor(one.id) ? null : one.width);
  const free = columns.filter((one) => setBy(one) === null);
  const taken = columns.reduce((sum, one) => sum + (setBy(one) ?? 0), 0);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const asked = free.map((one) => ({ need: needs[one.id] ?? 0, heading: needs[`~${one.id}`] ?? 0, main: one.id === "title" }));
  const avail = room - taken - rem;
  const fit = fitColumns(asked, leastSpace(asked, rem) > avail ? contentSpace(asked, rem) : avail, rem);
  const widthOf = (id: AnyColumn): number => {
    const own = columns.find((one) => one.id === id)!;
    const dragged = setBy(own);
    if (dragged !== null) return dragged;
    return Math.floor((fit.widths[free.indexOf(own)]! + (id === order.at(-1) ? rem : fit.gap)) * 100) / 100;
  };
  const total = columns.reduce((sum, one) => sum + widthOf(one.id), 0);
  const [fold] = useState(() => (id: string): void => setFolded((before) => {
    const next = new Set(before);
    if (!next.delete(id)) next.add(id);
    return next;
  }));
  const put = (next: ViewDefinition["columns"]): void => change({ ...definition, columns: next });

  const grip = (id: AnyColumn, width: number) => ({
    onPointerDown: (event: PointerEvent<HTMLSpanElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const from = event.clientX;
      const target = event.currentTarget;
      let next = width;
      const move = (at: globalThis.PointerEvent): void => {
        next = Math.max(60, Math.min(800, width + at.clientX - from));
        setLive({ id, width: next });
      };
      const up = (): void => {
        target.removeEventListener("pointermove", move);
        target.removeEventListener("pointerup", up);
        target.removeEventListener("pointercancel", up);
        setLive(null);
        if (next !== width) put(resized(definition, id, next));
      };
      target.addEventListener("pointermove", move);
      target.addEventListener("pointerup", up);
      target.addEventListener("pointercancel", up);
    },
    onKeyDown: (event: KeyboardEvent<HTMLSpanElement>) => {
      const step = event.key === "ArrowLeft" ? -16 : event.key === "ArrowRight" ? 16 : 0;
      if (step === 0) return;
      event.preventDefault();
      put(resized(definition, id, Math.max(60, Math.min(800, width + step))));
    },
  });

  const sorting = (id: AnyColumn): "ascending" | "descending" | undefined =>
    sortOf(id) === definition.sort.key ? (definition.sort.dir === "asc" ? "ascending" : "descending") : undefined;

  return (
    <div ref={scroller} data-pulls="" className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-page">
      <table ref={table} className="table-fixed border-collapse text-sm tabular-nums sm:[&_tbody_th]:pl-5 sm:[&_td:first-child]:pl-5 sm:[&_th:first-child_button]:pl-5" style={{ width: total, "--pad": `${fit.gap - rem / 2}px` } as CSSProperties}>
        <colgroup>
          {columns.map((one) => <col key={one.id} style={{ width: widthOf(one.id) }} />)}
        </colgroup>
        <thead>
          <tr>
            {columns.map((one, index) => (
              <th key={one.id} scope="col" aria-sort={sorting(one.id)} className="sticky top-0 z-10 h-12 border-b border-edge bg-raised p-0 text-left text-2xs font-semibold text-muted">
                <Menu
                  panelClassName="w-48"
                  trigger={(_open, toggle) => (
                    <button type="button" onClick={toggle} aria-label={`Column ${nameOfColumn(one.id)}`} className="flex h-12 w-full items-center gap-1 truncate px-2 pb-px text-left hover:text-fg">
                      <span className="truncate">{nameOfColumn(one.id)}</span>
                      {sorting(one.id) !== undefined && <Icon as={sorting(one.id) === "ascending" ? ArrowUp : ArrowDown} size={11} />}
                    </button>
                  )}
                >
                  {(close) => {
                    const item = (words: string, icon: typeof ArrowUp, work: () => void): ReactNode => (
                      <button type="button" role="menuitem" onClick={() => { close(); work(); }} className={`${menuRow("center")} hover:bg-hover`}>
                        <Icon as={icon} size={14} />
                        {words}
                      </button>
                    );
                    const key = sortOf(one.id);
                    return (
                      <>
                        {key !== undefined && item("Sort ascending", ArrowUp, () => change({ ...definition, sort: { key, dir: "asc" } }))}
                        {key !== undefined && item("Sort descending", ArrowDown, () => change({ ...definition, sort: { key, dir: "desc" } }))}
                        {index > 0 && item("Move left", MoveLeft, () => put(movedColumn(definition, one.id, -1)))}
                        {index < columns.length - 1 && item("Move right", MoveRight, () => put(movedColumn(definition, one.id, 1)))}
                        {one.id !== "title" && item("Hide column", EyeClosed, () => put(columns.filter((other) => other.id !== one.id)))}
                      </>
                    );
                  }}
                </Menu>
                <span
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`Width of ${nameOfColumn(one.id)}`}
                  aria-valuenow={Math.round(widthOf(one.id))}
                  tabIndex={0}
                  {...grip(one.id, Math.round(widthOf(one.id)))}
                  className="absolute top-0 right-0 h-full w-2 cursor-col-resize touch-none border-r border-edge hover:border-live focus-visible:border-live"
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) =>
            row.kind === "group" ? (
              <tr data-lane={(lane = row.key)} key={`g:${row.key}`} className="border-b border-edge">
                <th scope="colgroup" colSpan={columns.length} aria-label={row.count === 0 ? `${groupName(definition.group, row.key, looks)}, 0 tasks` : undefined} className="relative isolate h-9 px-2 text-left">
                  <GroupGround on={row.count > 0} />
                  <GroupLabel mark={<GroupMark group={definition.group} id={row.key} looks={looks} />} name={groupName(definition.group, row.key, looks)} count={row.count} dim={row.count === 0} />
                </th>
              </tr>
            ) : (
              <Line key={`${lane}:${row.task.id}`} row={row} order={held} fresh={marks.has(row.task.id)} onFold={fold} onMenu={calls.menu} />
            ),
          )}
        </tbody>
        {order.includes("stage") && (
          <tfoot>
            <tr>
              {columns.map((one) => (
                <td key={one.id} className="sticky bottom-0 h-8 border-t border-edge bg-page px-2 text-2xs text-muted tabular-nums">
                  {one.id === "stage" ? `Count: ${rows.filter((row) => row.kind === "task" && row.task.stage !== null).length}` : ""}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {menu.node}
      {settled && rows.length > shown.length && (
        <Button size="sm" tone="ghost" className="sticky left-0" onClick={() => setLimit(limit + 200)}>
          Show more ({rows.length - shown.length})
        </Button>
      )}
    </div>
  );
}
