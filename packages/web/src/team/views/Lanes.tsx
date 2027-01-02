import { matches } from "../shortcuts";
import { ChevronRight } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import { LAYER } from "../../ui/overlay";
import type { LayoutProps } from "../board/Board";
import { useAssign } from "../board/Assign";
import { useChanges } from "../board/changes";
import { Card, type CardCalls } from "../board/Card";
import { useTaskMenu } from "../board/TaskMenu";
import type { Way } from "../board/menuOfTask";
import { useCardDrag } from "../board/drag";
import { Family, slotAmong, type KidSlot } from "../board/Family";
import { useFolded } from "../board/folded";
import { useFamily } from "../board/useFamily";
import { brothers, every, paged, seen, tied, type TieRow } from "../board/tie";
import { TieNode } from "@reemoat/ui";
import { useApp } from "../context";
import { useCardPulls } from "../git/hooks";
import { StatusMark } from "../parts";
import { useAllowed } from "../processes/hooks";
import { liveKeys, statusName } from "../statuses";
import { placeAt } from "../ties";
import type { Task, TaskStatus } from "../types";
import { useLooks, useStable } from "./context";
import { columnOpen } from "./verdict";
import { GroupMark, groupName, groupPatch, useSettled } from "./groups";
import { isManual, useTieDrop } from "./move";
import { openTask } from "./open";

const SEP = "|";
const CELL = 5;
const LANES = 10;

export function Lanes({ groups, definition, selection, writes, preset }: LayoutProps): ReactNode {
  const { store, state } = useApp();
  const looks = useLooks();
  const scroller = useRef<HTMLDivElement | null>(null);
  const settled = useSettled();
  const [picked, setPicked] = useState<{ id: string; from: string; to: string } | null>(null);
  const [said, setSaid] = useState("");
  const [shut, setShut] = useState<readonly string[]>([]);
  const [lanes, setLanes] = useState(LANES);
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const group = definition.group;
  const changes = useChanges();
  const pulls = useCardPulls();
  const allowed = useAllowed(preset.projectId);
  const columns: TaskStatus[] = (preset.projectId === undefined ? liveKeys(looks.statuses) : allowed.map((one) => one.key)).filter((status) => !definition.hidden.includes(status) && columnOpen(definition.filter, "status", status));
  const family = useFamily();
  const kept = useMemo(() => {
    const found = new Map<string, Task[]>();
    for (const lane of groups) {
      for (const task of lane.tasks) {
        const key = `${lane.key}${SEP}${task.status}`;
        const held = found.get(key);
        if (held === undefined) found.set(key, [task]);
        else held.push(task);
      }
    }
    return found;
  }, [groups]);
  const cells = family.stage(kept, () => 0);
  const byId = useMemo(() => new Map(state.tasks.map((task) => [task.id, task])), [state.tasks]);
  const trees = useMemo(() => new Map([...cells].map(([key, tasks]) => [key, tied(tasks, group === "parent" ? null : byId)])), [cells, byId, group]);
  const rows = (cell: string): TieRow[] => trees.get(cell) ?? [];
  const { folded, fold } = useFolded();
  const parentName = (id: string): string | undefined => {
    const parent = byId.get(id);
    return parent === undefined ? undefined : `${parent.key} ${parent.title}`;
  };
  const named = (cell: string): string => {
    const [lane = "", status = ""] = cell.split(SEP);
    return `${groupName(group, lane, looks, parentName)}, ${statusName(looks.statuses, status)}`;
  };
  const drawnLanes = groups.slice(0, settled ? lanes : 3);
  const limitOf = (cell: string): number => more[cell] ?? CELL;
  const own = (cell: string): Task[] => cells.get(cell) ?? [];
  const shown = (cell: string): Task[] => seen(paged(rows(cell), limitOf(cell)), folded);
  selection.order.current = () =>
    drawnLanes.filter((lane) => !shut.includes(lane.key)).flatMap((lane) => columns.flatMap((status) => shown(`${lane.key}${SEP}${status}`).map((task) => task.id)));
  const selected = selection.chosen;
  const cellOf = (task: Task): string | undefined => {
    const lane = groups.find((one) => one.tasks.some((other) => other.id === task.id));
    return lane === undefined ? undefined : `${lane.key}${SEP}${task.status}`;
  };

  const move = (id: string, cell: string, index: number | null, held?: string): void => {
    const task = store.get().tasks.find((one) => one.id === id);
    const from = task === undefined ? undefined : (held ?? cellOf(task));
    if (task === undefined || from === undefined) return;
    const [lane = "", status = ""] = cell.split(SEP);
    const relaned = from.split(SEP)[0] !== lane;
    const restatus = task.status !== status;
    const column = own(cell);
    const at = isManual({ ...definition, group: "status" }) ? (index ?? 0) : 0;
    const change = { ...(restatus && { status: status as TaskStatus }), ...(relaned && groupPatch(group, lane, looks)) };
    if (relaned && group !== "assignee") return changes.change(task, change);
    if (!relaned && !restatus && (!isManual({ ...definition, group: "status" }) || column.findIndex((one) => one.id === id) === Math.min(at, column.length - 1))) return;
    const make = (start: boolean): void => void changes.store.moveTask(id, { ...placeAt(column, id, at), ...change, ...(!start && { start }) });
    changes.change(task, change, make);
  };
  const across = family.guard({
    rows,
    column: own,
    patch: (task, from, to) => {
      const [lane = "", status = ""] = to.split(SEP);
      const held = from.split(SEP)[0]!;
      return { ...(task.status !== status && { status: status as TaskStatus }), ...(held !== lane && groupPatch(group, lane, looks)) };
    },
    move,
    placed: isManual({ ...definition, group: "status" }),
  });
  const drop = useTieDrop(own, rows, across, isManual({ ...definition, group: "status" }), changes);
  const drag = useCardDrag(scroller, drop);
  const assign = useAssign(changes.change);
  const carried = useMemo(() => state.tasks.find((task) => task.id === drag.carried?.id), [state.tasks, drag.carried?.id]);
  const focus = (id: string | undefined, cell?: string): void => {
    if (id === undefined) return;
    const held = cell === undefined ? null : document.querySelector<HTMLElement>(`[data-column="${CSS.escape(cell)}"] [data-card="${id}"] [data-open]`);
    (held ?? document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`))?.focus();
  };
  const refocus = (id: string, cell?: string): void => void window.requestAnimationFrame(() => focus(id, cell));
  const standsIn = (element: Element): string | undefined => element.closest<HTMLElement>("[data-column]")?.dataset["column"];

  const manual = isManual({ ...definition, group: "status" });
  const placed = (task: Task, cell: string): { at: number; of: number; tied: boolean } => {
    const kin = brothers(rows(cell), task.id);
    const list = kin ?? rows(cell).map((row) => row.task);
    return { at: list.findIndex((one) => one.id === task.id), of: list.length, tied: kin !== null };
  };
  const step = (task: Task, way: Way): void => {
    const cell = cellOf(task);
    if (cell === undefined) return;
    const { at, of, tied: among } = placed(task, cell);
    const to = way === "up" ? at - 1 : way === "down" ? at + 1 : way === "top" ? 0 : of - 1;
    if (to >= 0 && to < of && to !== at) drop(task.id, cell, to, cell, among);
    refocus(task.id);
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const home = standsIn(event.currentTarget)!;
    const carrying = picked !== null && picked.id === task.id && picked.from === home;
    const [lane = "", status = ""] = (carrying ? picked.to : home).split(SEP);
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const updown = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (carrying) {
      if (sideways !== 0 || updown !== 0) {
        const column = columns[Math.max(0, Math.min(columns.length - 1, columns.indexOf(status as TaskStatus) + sideways))]!;
        const row = drawnLanes[Math.max(0, Math.min(drawnLanes.length - 1, drawnLanes.findIndex((one) => one.key === lane) + updown))]!.key;
        const to = `${row}${SEP}${column}`;
        setPicked({ ...picked, to });
        setSaid(`Over ${named(to)}`);
        scroller.current?.querySelector(`[data-column="${CSS.escape(to)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (event.key === "Enter" || event.key === " ") {
        const asked = picked.to !== picked.from && across(task.id, picked.to, null, picked.from);
        setSaid(`Dropped in ${named(picked.to)}`);
        setPicked(null);
        if (!asked) refocus(task.id, picked.to);
      } else if (event.key === "Escape") {
        setPicked(null);
        setSaid("Move cancelled");
      } else return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (matches("select", event.nativeEvent) && writes) selection.toggle(task.id);
    else if (matches("move", event.nativeEvent) && writes && selected === null) {
      setPicked({ id: task.id, from: home, to: home });
      setSaid("Card picked up. Arrows choose a cell, Enter drops it, Escape cancels.");
    } else if (updown !== 0 || matches("next", event.nativeEvent) || matches("prev", event.nativeEvent)) {
      const cards = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-card] [data-open]") ?? [])].filter((one) => one.closest("[inert]") === null);
      cards[cards.indexOf(event.currentTarget) + (updown !== 0 ? updown : matches("next", event.nativeEvent) ? 1 : -1)]?.focus();
    } else if (sideways !== 0) {
      for (let at = columns.indexOf(status as TaskStatus) + sideways; at >= 0 && at < columns.length; at += sideways) {
        const next = shown(`${lane}${SEP}${columns[at]}`)[0];
        if (next !== undefined) {
          focus(next.id, `${lane}${SEP}${columns[at]}`);
          break;
        }
      }
    } else return;
    event.preventDefault();
  };

  const menu = useTaskMenu({
    writes,
    selection,
    place: (task) => {
      const cell = cellOf(task);
      if (cell === undefined) return null;
      const place = placed(task, cell);
      return manual || place.tied ? place : null;
    },
    step,
    changes,
    status: (task, status) => {
      changes.change(task, { status });
      setSaid(`Moved to ${statusName(looks.statuses, status)}`);
      refocus(task.id);
    },
  });
  const calls = useStable<CardCalls>({
    open: (event, task) => {
      if (drag.swallowed()) return;
      if (writes && event.shiftKey && selected !== null) selection.extend(task.id);
      else if (writes && (selected !== null || event.metaKey || event.ctrlKey)) selection.toggle(task.id);
      else openTask(task.id, event.shiftKey);
    },
    down: (event, task) => {
      if (!writes || selected !== null || event.shiftKey || event.metaKey || event.ctrlKey) return;
      const from = standsIn(event.currentTarget);
      if (from !== undefined) drag.start(event, task.id, from, brothers(rows(from), task.id) === null ? null : task.parentId);
    },
    key: onKey,
    assign: (task, value) => assign(task, value),
    menu: (task, where) => menu.open(task, where),
    pick: (task, what, at) => {
      if (!drag.swallowed()) menu.pick(task, what, at);
    },
    fold,
  });
  const draw = (row: TieRow, cell: string): ReactNode => (
    <Card
      task={row.task}
      pulls={pulls.get(row.task.id)}
      lifted={drag.carried?.id === row.task.id && drag.carried.from === cell}
      chosen={picked?.id === row.task.id && picked.from === cell}
      selected={selected?.has(row.task.id)}
      fresh={state.marks.has(row.task.id)}
      original={row.task.duplicateOf === null ? null : (byId.get(row.task.duplicateOf)?.key ?? null)}
      calls={calls}
      writes={writes && selected === null}
      compact={row.step > 0}
      from={row.from}
      subs={row.kids.length === 0 ? null : folded.has(row.task.id) ? "folded" : "open"}
    />
  );
  const template = { gridTemplateColumns: `repeat(${columns.length}, min(14rem, 80vw))` };

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <div ref={drag.scrollerRef} data-board="" data-pulls="" className="board-scroll relative min-h-0 min-w-0 flex-1 overflow-auto">
        <div className="w-max min-w-full">
          <div className="sticky top-0 z-20 grid gap-2 border-b border-edge bg-page px-5" style={template}>
            {columns.map((status) => (
              <h2 key={status} className="flex h-9 items-center gap-2 text-xs font-semibold">
                <StatusMark status={status} />
                {statusName(looks.statuses, status)}
              </h2>
            ))}
          </div>
          {drawnLanes.map((lane) => {
            const open = !shut.includes(lane.key);
            const name = groupName(group, lane.key, looks, parentName);
            return (
              <section key={lane.key} aria-label={name} className="border-b border-edge px-5">
                <h3 className="h-9">
                  <button type="button" aria-expanded={open} onClick={() => setShut(open ? [...shut, lane.key] : shut.filter((one) => one !== lane.key))} className="tap sticky left-5 flex h-9 max-w-[85vw] items-center gap-2 text-left text-xs font-semibold">
                    <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
                    <GroupMark group={group} id={lane.key} looks={looks} />
                    <span className="truncate">{name}</span>
                    <span className="font-normal text-muted tabular-nums">{lane.tasks.length}</span>
                  </button>
                </h3>
                {open && (
                  <div className="grid items-start gap-2 pb-2" style={template}>
                    {columns.map((status) => {
                      const cell = `${lane.key}${SEP}${status}`;
                      const all = own(cell);
                      const limit = limitOf(cell);
                      const drawn = paged(rows(cell), limit);
                      const count = every(drawn).length;
                      const carrying = drag.carried;
                      const among = carrying !== null && carrying.among !== null && carrying.from === cell && carrying.over === cell;
                      const target = (carrying?.over === cell && carrying.from !== cell) || (picked?.to === cell && picked.from !== cell);
                      let kidSlot: KidSlot | null = null;
                      if (among && carrying.index >= 0) kidSlot = slotAmong(drawn, carrying.id, carrying.index);
                      return (
                        <div key={status} data-column={cell} aria-label={named(cell)} role="group" className={`flex min-h-16 flex-col gap-2 rounded-xl p-1.5 ${target ? "bg-brand-soft ring-2 ring-live ring-inset" : "bg-sunken"}`}>
                          {drawn.map((row) => (
                            <Family key={row.task.id} row={row} folded={folded} slot={kidSlot} draw={(one) => draw(one, cell)} />
                          ))}
                          {all.length > count && (
                            <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [cell]: limit + 20 })}>
                              Show more ({all.length - count})
                            </Button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
          {settled && groups.length > lanes && (
            <Button size="sm" tone="ghost" className="sticky left-3 m-2" onClick={() => setLanes(lanes + LANES)}>
              Show more rows ({groups.length - lanes})
            </Button>
          )}
        </div>
      </div>
      {menu.node}
      {changes.node}
      {family.node}
      {drag.carried !== null && carried !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <TieNode
              family={carried.id}
              step={0}
              edges={Math.min(2, rows(drag.carried.from).find((row) => row.task.id === carried.id)?.kids.length ?? 0)}
              card={<Card task={carried} pulls={pulls.get(carried.id)} compact={drag.carried.among !== null} />}
            />
          </div>
        </div>
      )}
    </>
  );
}
