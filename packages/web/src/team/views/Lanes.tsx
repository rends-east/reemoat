import { ChevronRight } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import { LAYER } from "../../ui/overlay";
import type { LayoutProps } from "../board/Board";
import { assigneeOf, useAssign } from "../board/Assign";
import { Card, type CardCalls, type Step } from "../board/Card";
import { useCardDrag } from "../board/drag";
import { useApp } from "../context";
import { useCardPulls } from "../git/hooks";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { StatusMark } from "../parts";
import { useAllowed } from "../processes/hooks";
import { liveKeys, statusName } from "../statuses";
import { placeAt } from "../ties";
import type { Task, TaskStatus } from "../types";
import { useLooks, useStable } from "./context";
import { GroupMark, groupName, groupPatch, useSettled } from "./groups";
import { isManual } from "./move";
import { openTask } from "./open";

const SEP = "|";
const CELL = 5;
const LANES = 10;

/** Rows by parent, project or assignee; columns are statuses. */
export function Lanes({ groups, definition, selection, writes, preset }: LayoutProps): ReactNode {
  const { store, ui, state } = useApp();
  const looks = useLooks();
  const scroller = useRef<HTMLDivElement | null>(null);
  const settled = useSettled();
  const [picked, setPicked] = useState<{ id: string; from: string; to: string } | null>(null);
  const [said, setSaid] = useState("");
  const [shut, setShut] = useState<readonly string[]>([]);
  const [lanes, setLanes] = useState(LANES);
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const [removing, setRemoving] = useState<Task | null>(null);
  const group = definition.group;
  const pulls = useCardPulls(definition.card.includes("pulls"));
  const allowed = useAllowed(preset.projectId);
  const columns: TaskStatus[] = (preset.projectId === undefined ? liveKeys(looks.statuses) : allowed.map((one) => one.key)).filter((status) => !definition.hidden.includes(status));
  const cells = useMemo(() => {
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
  const byId = useMemo(() => new Map(state.tasks.map((task) => [task.id, task])), [state.tasks]);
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
  const drawnIds = (): string[] =>
    drawnLanes.filter((lane) => !shut.includes(lane.key)).flatMap((lane) => columns.flatMap((status) => own(`${lane.key}${SEP}${status}`).slice(0, limitOf(`${lane.key}${SEP}${status}`)).map((task) => task.id)));
  selection.order.current = drawnIds;
  const selected = selection.chosen;
  const cellOf = (task: Task): string | undefined => {
    const lane = groups.find((one) => one.tasks.some((other) => other.id === task.id));
    return lane === undefined ? undefined : `${lane.key}${SEP}${task.status}`;
  };

  const move = (id: string, cell: string, index: number | null): void => {
    const task = store.get().tasks.find((one) => one.id === id);
    const from = task === undefined ? undefined : cellOf(task);
    if (task === undefined || from === undefined) return;
    const [lane = "", status = ""] = cell.split(SEP);
    const relaned = from.split(SEP)[0] !== lane;
    const restatus = task.status !== status;
    const column = own(cell);
    const at = isManual({ ...definition, group: "status" }) ? (index ?? 0) : 0;
    const change = { ...(restatus && { status: status as TaskStatus }), ...(relaned && groupPatch(group, lane, looks)) };
    if (relaned && group !== "assignee") return ui.change(task, change);
    if (!relaned && !restatus && (!isManual({ ...definition, group: "status" }) || column.findIndex((one) => one.id === id) === Math.min(at, column.length - 1))) return;
    const make = (start: boolean): void => void store.moveTask(id, { ...placeAt(column, id, at), ...change, ...(!start && { start }) });
    ui.change(task, change, make);
  };
  const drag = useCardDrag(scroller, move);
  const assign = useAssign();
  const carried = useMemo(() => state.tasks.find((task) => task.id === drag.carried?.id), [state.tasks, drag.carried?.id]);
  const focus = (id: string | undefined): void => {
    if (id !== undefined) document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`)?.focus();
  };
  const refocus = (id: string): void => void window.requestAnimationFrame(() => focus(id));

  const step = (task: Task, way: Step): void => {
    const cell = cellOf(task);
    if (cell === undefined) return;
    const column = own(cell);
    const at = column.findIndex((one) => one.id === task.id);
    const to = way === "up" ? at - 1 : way === "down" ? at + 1 : way === "top" ? 0 : column.length - 1;
    if (to >= 0 && to < column.length && to !== at) move(task.id, cell, to);
    refocus(task.id);
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const home = cellOf(task)!;
    const [lane = "", status = ""] = (picked?.id === task.id ? picked.to : home).split(SEP);
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const updown = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (picked !== null && picked.id === task.id) {
      if (sideways !== 0 || updown !== 0) {
        const column = columns[Math.max(0, Math.min(columns.length - 1, columns.indexOf(status as TaskStatus) + sideways))]!;
        const row = drawnLanes[Math.max(0, Math.min(drawnLanes.length - 1, drawnLanes.findIndex((one) => one.key === lane) + updown))]!.key;
        const to = `${row}${SEP}${column}`;
        setPicked({ ...picked, to });
        setSaid(`Over ${named(to)}`);
        scroller.current?.querySelector(`[data-column="${CSS.escape(to)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (event.key === "Enter" || event.key === " ") {
        if (picked.to !== picked.from) move(task.id, picked.to, null);
        setSaid(`Dropped in ${named(picked.to)}`);
        setPicked(null);
        refocus(task.id);
      } else if (event.key === "Escape") {
        setPicked(null);
        setSaid("Move cancelled");
      } else return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "x" && writes) selection.toggle(task.id);
    else if (event.key === "m" && writes && selected === null) {
      setPicked({ id: task.id, from: home, to: home });
      setSaid("Card picked up. Arrows choose a cell, Enter drops it, Escape cancels.");
    } else if (updown !== 0 || event.key === "j" || event.key === "k") {
      const order = drawnIds();
      focus(order[order.indexOf(task.id) + (updown !== 0 ? updown : event.key === "j" ? 1 : -1)]);
    } else if (sideways !== 0) {
      for (let at = columns.indexOf(status as TaskStatus) + sideways; at >= 0 && at < columns.length; at += sideways) {
        const next = own(`${lane}${SEP}${columns[at]}`)[0];
        if (next !== undefined) {
          focus(next.id);
          break;
        }
      }
    } else return;
    event.preventDefault();
  };

  const calls = useStable<CardCalls>({
    open: (event, task) => {
      if (drag.swallowed()) return;
      if (writes && event.shiftKey && selected !== null) selection.extend(task.id);
      else if (writes && (selected !== null || event.metaKey || event.ctrlKey)) selection.toggle(task.id);
      else openTask(task.id, event.shiftKey);
    },
    down: (event, task) => {
      if (!writes || selected !== null || event.shiftKey || event.metaKey || event.ctrlKey) return;
      const from = cellOf(task);
      if (from !== undefined) drag.start(event, task.id, from);
    },
    key: onKey,
    assign: (task, value) => {
      if (value !== assigneeOf(task)) assign(task, value);
    },
    to: (task, status) => {
      ui.change(task, { status });
      setSaid(`Moved to ${statusName(looks.statuses, status)}`);
      refocus(task.id);
    },
    step,
    set: (task, patch) => void store.patchTask(task.id, patch),
    remove: setRemoving,
  });
  const description = definition.card.includes("description");
  const manual = isManual({ ...definition, group: "status" });
  const template = { gridTemplateColumns: `repeat(${columns.length}, min(16rem, 80vw))` };

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <div ref={drag.scrollerRef} className="board-scroll relative min-h-0 min-w-0 flex-1 overflow-auto">
        <div className="w-max min-w-full">
          <div className="sticky top-0 z-20 grid gap-2 border-b border-edge bg-surface px-3" style={template}>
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
              <section key={lane.key} aria-label={name} className="border-b border-edge px-3">
                <h3 className="h-9">
                  <button type="button" aria-expanded={open} onClick={() => setShut(open ? [...shut, lane.key] : shut.filter((one) => one !== lane.key))} className="tap sticky left-3 flex h-9 max-w-[85vw] items-center gap-2 text-left text-xs font-semibold">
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
                      const target = (drag.carried?.over === cell && drag.carried.from !== cell) || (picked?.to === cell && picked.from !== cell);
                      return (
                        <div key={status} data-column={cell} aria-label={named(cell)} role="group" className={`flex min-h-16 flex-col gap-2 rounded-lg p-1.5 ${target ? "bg-brand/8 ring-2 ring-brand/35 ring-inset" : "bg-raised/60"}`}>
                          {all.slice(0, limit).map((task) => (
                            <Card
                              key={task.id}
                              task={task}
                              description={description}
                              pulls={pulls.get(task.id)}
                              lifted={drag.carried?.id === task.id}
                              chosen={picked?.id === task.id}
                              selected={selected?.has(task.id)}
                              fresh={state.marks.has(task.id)}
                              original={task.duplicateOf === null ? null : (byId.get(task.duplicateOf)?.key ?? null)}
                              calls={calls}
                              writes={writes && selected === null}
                              ordered={manual}
                              removable={mayDeleteTask(task, state.workspace?.role, state.me?.id)}
                            />
                          ))}
                          {all.length > limit && (
                            <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [cell]: limit + 20 })}>
                              Show more ({all.length - limit})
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
      {removing !== null && <DeleteTask task={removing} onClose={() => setRemoving(null)} />}
      {drag.carried !== null && carried !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <Card task={carried} description={description} pulls={pulls.get(carried.id)} />
          </div>
        </div>
      )}
    </>
  );
}
