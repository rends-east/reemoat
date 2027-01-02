import { AwayLink, Valued } from "@reemoat/ui";
import { matches } from "../shortcuts";
import { CELL_TD, CellFace, ChooseBox, Dot, contentSpace, fitColumns, GroupGround, GroupLabel, leastSpace, ROW_GIVES, useColumnNeeds } from "@reemoat/ui";
import { keysOf, pressOf } from "../shortcuts";
import { useChanges } from "../board/changes";
import { RenameTitle, renameTask, useRenaming } from "../board/renaming";
import { editOf, TypedCell } from "./cells";
import { openTask } from "./open";
import { peopleOf, propId, type PropField, type ViewDefinition, type ViewSort } from "@reemoat/protocol";
import { ArrowDown, ArrowUp, ChevronRight, EyeClosed, MoveLeft, MoveRight } from "lucide-react";
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Icon, Menu, menuRow } from "../../ui/bits";
import type { LayoutProps } from "../board/Board";
import { menuClick, menuKey, TaskDots, useTaskMenu, type Where } from "../board/TaskMenu";
import { PeopleFaces } from "../board/Assign";
import { LabelChip, PRIORITY_NAME, PriorityMark, StatusMark, taskKey, day } from "../parts";
import { statusName } from "../statuses";
import { href } from "../route";
import { dayWords, labelsOf, overdue } from "../ties";
import type { PropertyValue, Task } from "../types";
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

interface Typing {
  id: string;
  col: AnyColumn;
  first?: string | undefined;
}

interface Calls {
  menu(task: Task, where: Where): void;
  press(task: Task, col: AnyColumn, cell: HTMLElement): void;
  choose(task: Task, extend: boolean): void;
  typed(task: Task): void;
  save(task: Task, id: string, value: PropertyValue | null): void;
}

interface LineProps {
  row: Extract<TableRow, { kind: "task" }>;
  order: readonly AnyColumn[];
  fresh: boolean;
  writes: boolean;
  selected: boolean | undefined;
  typing: Typing | null;
  onFold: (id: string) => void;
  calls: Calls;
}

const Line = memo(function Line({ row, order, fresh, writes, selected, typing, onFold, calls }: LineProps): ReactNode {
  const looks = useLooks();
  const { task, depth, children, open } = row;
  const renaming = useRenaming(task.id);
  const box = (at: number): ReactNode => at === 0 && writes && <ChooseBox label={`Choose ${taskKey(task)}`} checked={selected === true} choosing={selected !== undefined} onPress={(event) => calls.choose(task, event.shiftKey)} />;
  return (
    <tr
      data-task={task.id}
      data-rename-home=""
      aria-selected={selected}
      className={`group/row border-b border-edge hover:[&>td]:wash-hover focus-within:[&>td]:wash-hover has-[[aria-haspopup=menu][aria-expanded=true]]:[&>td]:wash-chosen [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md ${selected === true ? "bg-brand-soft" : "bg-page"}`}
      onContextMenu={(event) => menuClick(event, (at) => calls.menu(task, { at }))}
      onClickCapture={(event) => {
        if (!writes || (selected === undefined && !event.metaKey && !event.ctrlKey)) return;
        if ((event.target as Element).closest("[data-choose], [data-dots], button[aria-expanded]") !== null) return;
        event.preventDefault();
        event.stopPropagation();
        calls.choose(task, event.shiftKey);
      }}
    >
      {order.map((id, at) => {
        const edit = editOf(id, task, looks.properties, writes);
        const press = (event: ReactMouseEvent<HTMLTableCellElement>): void => {
          if (edit === null || edit.kind === "open" || (event.target as Element).closest("a, button, input, [data-choose]") !== null) return;
          calls.press(task, id, event.currentTarget);
        };
        return id === "title" ? (
          <td key={id} data-col={id} tabIndex={-1} className={`${CELL_TD} relative not-last:pr-(--pad) [@media(pointer:coarse)]:not-last:pr-12`} style={{ paddingLeft: `${(at === 0 ? 1.25 : 0.5) + depth * 1.25}rem` }}>
            {box(at)}
            <span className={`flex min-h-11 min-w-0 items-center gap-1 sm:min-h-8 group-has-[[aria-haspopup=menu][aria-expanded=true]]/row:[mask-image:linear-gradient(to_left,transparent_1.375rem,#000_2rem)] ${ROW_GIVES}`}>
              {children > 0 && (
                <button type="button" aria-expanded={open} aria-label={`Subtasks of ${taskKey(task)}`} onClick={() => onFold(task.id)} className="tap flex size-5 shrink-0 items-center justify-center">
                  <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
                </button>
              )}
              {renaming ? (
                <span className="min-w-0 flex-1"><RenameTitle task={task} /></span>
              ) : (
                <a href={href.task(task.id)} tabIndex={-1} data-open="" onClick={(event) => openFromLink(event, task.id)} data-row={task.id} className={`flex min-w-0 flex-1 ${task.waiting || (task.awaits?.length ?? 0) > 0 ? "mr-3" : ""}`}><span className="truncate">{task.title}</span></a>
              )}
              <WakeMark wakeup={task.wakeup} />
              <AwaitSign task={task} />
              {fresh && <span title="New activity" className="shrink-0"><Dot tone="mark" size={6} /></span>}
            </span>
            <div className="pointer-events-none absolute inset-0 flex [@media(pointer:fine)]:pr-0.5">
              <div className="pointer-events-auto sticky right-1 ml-auto self-center rounded-md group-hover/row:bg-(--ground,var(--color-page)) group-focus-within/row:bg-(--ground,var(--color-page)) has-[[aria-expanded=true]]:bg-(--ground,var(--color-page)) group-hover/row:wash-hover group-focus-within/row:wash-hover [@media(pointer:coarse)]:right-0.5 [@media(pointer:coarse)]:bg-(--ground,var(--color-page))">
                <TaskDots task={task} open={calls.menu} cell />
              </div>
            </div>
          </td>
        ) : (
          <td key={id} data-col={id} tabIndex={-1} onClick={press} className={`${CELL_TD} relative truncate text-xs not-last:pr-(--pad)`} {...(at === 0 && { style: { paddingLeft: "1.25rem" } })}>
            {box(at)}
            {typing?.col === id && edit?.kind === "type" ? (
              <TypedCell task={task} property={edit.property} first={typing.first} onSave={(value) => calls.save(task, edit.property.id, value)} onEnd={() => calls.typed(task)} />
            ) : (
              <CellFace editable={edit !== null}>{cell(id, task, looks)}</CellFace>
            )}
          </td>
        );
      })}
    </tr>
  );
});

export function Table({ groups, definition, selection, change, marks, writes }: LayoutProps & { marks: ReadonlySet<string> }): ReactNode {
  const looks = useLooks();
  const changes = useChanges();
  const menu = useTaskMenu({ writes, selection, changes });
  const [typing, setTyping] = useState<Typing | null>(null);
  const spot = useRef<{ id: string; col: string } | null>(null);
  const cellAt = (id: string, col: string): HTMLElement | null => table.current?.querySelector<HTMLElement>(`tr[data-task="${id}"] td[data-col="${col}"]`) ?? null;
  const calls = useStable<Calls>({
    menu: (task, where) => menu.open(task, where),
    press: (task, col, at) => {
      const edit = editOf(col, task, looks.properties, writes);
      if (edit?.kind === "type") setTyping({ id: task.id, col });
      else if (edit?.kind === "pick") menu.pick(task, edit.what, at);
    },
    choose: (task, extend) => (extend && selection.chosen !== null ? selection.extend(task.id) : selection.toggle(task.id)),
    typed: (task) => {
      const col = typing?.col;
      setTyping(null);
      const back = (): void => {
        const held = document.activeElement;
        if (col !== undefined && (held === null || held === document.body || held.matches("[data-open], [aria-expanded]"))) cellAt(task.id, col)?.focus({ preventScroll: true });
      };
      window.requestAnimationFrame(() => window.requestAnimationFrame(back));
    },
    save: (task, id, value) => void changes.store.patchTask(task.id, { properties: { [id]: value } }),
  });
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
  selection.order.current = () => shown.flatMap((row) => (row.kind === "task" ? [row.task.id] : []));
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

  useLayoutEffect(() => {
    const body = table.current;
    if (body === null) return;
    const at = spot.current;
    const wanted = (at === null ? null : cellAt(at.id, at.col)) ?? body.querySelector<HTMLElement>('td[data-col="title"]');
    for (const one of body.querySelectorAll<HTMLElement>('td[data-col][tabindex="0"]')) if (one !== wanted) one.tabIndex = -1;
    if (wanted !== null) wanted.tabIndex = 0;
  });

  const onKey = (event: KeyboardEvent<HTMLTableSectionElement>): void => {
    const from = event.target as HTMLElement;
    const held = from.closest<HTMLElement>("td[data-col]");
    const id = held?.closest<HTMLElement>("tr[data-task]")?.dataset["task"];
    const task = rows.flatMap((row) => (row.kind === "task" && row.task.id === id ? [row.task] : []))[0];
    const col = held?.dataset["col"] as AnyColumn | undefined;
    if (held === null || task === undefined || col === undefined || (from !== held && !from.matches("a[data-row]"))) return;
    if (menuKey(event, () => menu.open(task, { anchor: { current: held } }))) return;
    if (writes && pressOf(event.nativeEvent) === keysOf("selectAll")) {
      event.preventDefault();
      return selection.add(selection.order.current());
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const down = event.key === "ArrowDown" || matches("next", event.nativeEvent);
    const up = event.key === "ArrowUp" || matches("prev", event.nativeEvent);
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const edit = editOf(col, task, looks.properties, writes);
    if (edit?.kind === "type" && event.key.length === 1 && event.key !== " ") setTyping({ id: task.id, col, first: event.key });
    else if (down || up) {
      const lines = [...(table.current?.querySelectorAll<HTMLElement>("tr[data-task]") ?? [])];
      const next = lines[lines.indexOf(held.closest("tr")!) + (down ? 1 : -1)];
      if (next === undefined) return event.preventDefault();
      if (writes && event.shiftKey) selection.extend(next.dataset["task"]!, task.id);
      next.querySelector<HTMLElement>(`td[data-col="${col}"]`)?.focus();
    } else if (sideways !== 0) ((sideways < 0 ? held.previousElementSibling : held.nextElementSibling) as HTMLElement | null)?.focus();
    else if (writes && matches("select", event.nativeEvent)) selection.toggle(task.id);
    else if (writes && event.key === "F2") renameTask(task.id);
    else if (event.key === "Enter") {
      if (edit?.kind === "open") openTask(task.id, event.shiftKey);
      else calls.press(task, col, held);
    } else return;
    event.preventDefault();
  };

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
        <tbody
          onKeyDown={onKey}
          onFocus={(event) => {
            const cell = (event.target as HTMLElement).closest<HTMLElement>("td[data-col]");
            const id = cell?.closest<HTMLElement>("tr[data-task]")?.dataset["task"];
            if (cell === null || id === undefined) return;
            spot.current = { id, col: cell.dataset["col"]! };
            for (const one of table.current?.querySelectorAll<HTMLElement>('td[data-col][tabindex="0"]') ?? []) one.tabIndex = -1;
            cell.tabIndex = 0;
          }}
        >
          {shown.map((row) =>
            row.kind === "group" ? (
              <tr data-lane={(lane = row.key)} key={`g:${row.key}`} className="border-b border-edge">
                <th scope="colgroup" colSpan={columns.length} aria-label={row.count === 0 ? `${groupName(definition.group, row.key, looks)}, 0 tasks` : undefined} className="relative isolate h-9 px-2 text-left">
                  <GroupGround on={row.count > 0} />
                  <GroupLabel mark={<GroupMark group={definition.group} id={row.key} looks={looks} />} name={groupName(definition.group, row.key, looks)} count={row.count} dim={row.count === 0} />
                </th>
              </tr>
            ) : (
              <Line key={`${lane}:${row.task.id}`} row={row} order={held} fresh={marks.has(row.task.id)} writes={writes} selected={selection.chosen?.has(row.task.id)} typing={typing?.id === row.task.id ? typing : null} onFold={fold} calls={calls} />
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
      {changes.node}
      {settled && rows.length > shown.length && (
        <Button size="sm" tone="ghost" className="sticky left-0" onClick={() => setLimit(limit + 200)}>
          Show more ({rows.length - shown.length})
        </Button>
      )}
    </div>
  );
}
