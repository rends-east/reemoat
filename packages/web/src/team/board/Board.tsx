import type { ViewDefinition, ViewSection } from "@reemoat/protocol";
import { EyeOff, ListChecks, MoreHorizontal, Plus } from "lucide-react";
import { Fragment, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon, IconButton, Menu, menuRow } from "../../ui/bits";
import { LAYER } from "../../ui/overlay";
import { useApp } from "../context";
import { useCardPulls } from "../git/hooks";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { HandlerMark } from "../processes/HandlerMark";
import { statusName } from "../statuses";
import type { Task, TaskStatus } from "../types";
import { useLooks, useStable } from "../views/context";
import { FIRST_DRAW, GroupMark, groupName, useSettled } from "../views/groups";
import { isManual, sortedBy, useMove } from "../views/move";
import type { Selection } from "../views/selection";
import { assigneeOf, useAssign } from "./Assign";
import { Card, type CardCalls, type Step } from "./Card";
import { useCardDrag } from "./drag";
import { dropIndex, pageOf } from "./view";
import { openTask } from "../views/open";

export interface LayoutProps {
  groups: ViewSection<Task>[];
  definition: ViewDefinition;
  selection: Selection;
  change: (next: ViewDefinition) => void;
  writes: boolean;
  /** What a task made from this place starts with. */
  preset: { projectId?: string };
}

export function Board({ groups, definition, selection, change, writes, preset }: LayoutProps): ReactNode {
  const { store, ui, state } = useApp();
  const looks = useLooks();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [picked, setPicked] = useState<{ id: string; from: string; to: string } | null>(null);
  const [said, setSaid] = useState("");
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const [removing, setRemoving] = useState<Task | null>(null);
  const settled = useSettled();
  const group = definition.group;
  const pulls = useCardPulls(definition.card.includes("pulls"));
  const manual = isManual(definition);
  const sortWords = sortedBy(definition);
  const lanes = groups.map((one) => one.key);
  const held = useMemo(() => new Map(groups.map((one) => [one.key, one.tasks])), [groups]);
  const own = (key: string): Task[] => held.get(key) ?? [];
  const keys = useMemo(() => new Map(state.tasks.map((task) => [task.id, task.key])), [state.tasks]);
  const named = (key: string): string => groupName(group, key, looks);
  const limitOf = (key: string): number => (settled ? (more[key] ?? pageOf(key, looks.statuses)) : FIRST_DRAW);
  const drawnIds = (): string[] => lanes.flatMap((key) => own(key).slice(0, limitOf(key)).map((task) => task.id));
  selection.order.current = drawnIds;
  const selected = selection.chosen;
  const selecting = selected !== null;
  const columnOf = (task: Task): string | undefined => groups.find((one) => one.tasks.some((other) => other.id === task.id))?.key;

  const move = useMove(groups, definition);
  const drag = useCardDrag(scroller, move);
  const assign = useAssign();
  const carriedId = drag.carried?.id ?? picked?.id;
  const carriedTask = useMemo(() => state.tasks.find((task) => task.id === carriedId), [state.tasks, carriedId]);
  const panning = useRef<{ x: number; left: number } | null>(null);

  const focusCard = (id: string | undefined): void => {
    if (id !== undefined) document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`)?.focus();
  };
  const refocus = (id: string): void => void window.requestAnimationFrame(() => focusCard(id));

  const step = (task: Task, way: Step): void => {
    const key = columnOf(task);
    if (key === undefined) return;
    const column = own(key);
    const at = column.findIndex((one) => one.id === task.id);
    const to = way === "up" ? at - 1 : way === "down" ? at + 1 : way === "top" ? 0 : column.length - 1;
    if (to < 0 || to >= column.length || to === at) return;
    move(task.id, key, to);
    setSaid(`Moved to place ${to + 1} of ${column.length}`);
    refocus(task.id);
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const home = columnOf(task)!;
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const updown = event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (picked !== null && picked.id === task.id) {
      if (sideways !== 0) {
        const to = lanes[Math.max(0, Math.min(lanes.length - 1, lanes.indexOf(picked.to) + sideways))]!;
        setPicked({ ...picked, to });
        setSaid(`Over ${named(to)}`);
        scroller.current?.querySelector(`[data-column="${CSS.escape(to)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (updown !== null && picked.to === picked.from && manual) {
        step(task, updown);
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
    if (writes && (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "a") {
      event.preventDefault();
      return selection.add(drawnIds());
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const reach = (id: string | undefined): void => {
      if (id === undefined) return;
      if (writes && event.shiftKey) selection.extend(id, task.id);
      focusCard(id);
    };
    if (event.key === "x" && writes) {
      selection.toggle(task.id);
    } else if (event.key === "m" && writes && !selecting) {
      setPicked({ id: task.id, from: home, to: home });
      setSaid("Card picked up. Left and right choose a column, up and down move within it, Enter drops it, Escape cancels.");
    } else {
      const column = own(home);
      const at = column.findIndex((one) => one.id === task.id);
      if (event.key === "ArrowDown" || event.key === "j") reach(column[at + 1]?.id);
      else if (event.key === "ArrowUp" || event.key === "k") reach(column[at - 1]?.id);
      else if (sideways !== 0) {
        for (let index = lanes.indexOf(home) + sideways; index >= 0 && index < lanes.length; index += sideways) {
          const next = own(lanes[index]!);
          if (next.length > 0) {
            event.preventDefault();
            return reach(next[Math.min(at, next.length - 1)]?.id);
          }
        }
      } else return;
    }
    event.preventDefault();
  };

  const calls = useStable<CardCalls>({
    open: (event, task) => {
      if (drag.swallowed()) return;
      if (writes && event.shiftKey && selecting) selection.extend(task.id);
      else if (writes && (selecting || event.metaKey || event.ctrlKey)) selection.toggle(task.id);
      else openTask(task.id, event.shiftKey);
    },
    down: (event, task) => {
      if (!writes || selecting || event.shiftKey || event.metaKey || event.ctrlKey) return;
      const from = columnOf(task);
      if (from !== undefined) drag.start(event, task.id, from);
    },
    key: onKey,
    assign: (task, value) => {
      if (value !== assigneeOf(task)) assign(task, value);
    },
    to: (task, status) => {
      if (group === "status") move(task.id, status, null);
      else ui.change(task, { status });
      setSaid(`Moved to ${statusName(looks.statuses, status)}`);
      refocus(task.id);
    },
    step,
    set: (task, patch) => void store.patchTask(task.id, patch),
    remove: setRemoving,
  });
  const description = definition.card.includes("description");

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <div
        ref={drag.scrollerRef}
        // The board is pulled along by its empty ground.
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && !(event.target as HTMLElement).closest("article, button")) {
            panning.current = { x: event.clientX, left: event.currentTarget.scrollLeft };
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={(event) => {
          if (panning.current !== null) event.currentTarget.scrollLeft = panning.current.left - (event.clientX - panning.current.x);
        }}
        onPointerUp={() => (panning.current = null)}
        className="board-scroll relative flex min-h-0 flex-1 gap-3 overflow-x-auto p-3"
      >
        {lanes.map((key) => {
          const all = own(key);
          const limit = limitOf(key);
          const drawn = all.slice(0, limit);
          const carried = drag.carried;
          const target = carried?.over === key && (carried.from !== key || manual) ? true : picked?.to === key && picked.from !== key;
          const carriedHere = target ? carriedTask : undefined;
          // Before which card drawn the carried one would stand; the lifted card keeps its own place meanwhile.
          const others = drawn.filter((one) => one.id !== carriedHere?.id);
          const found = carriedHere === undefined ? -1 : !manual ? dropIndex(others, carriedHere, definition.sort) : carried === null ? 0 : Math.min(carried.index, others.length);
          // Back over its own place there is nothing to open: the faded card is already standing there.
          const slot = found === drawn.findIndex((one) => one.id === carriedHere?.id) ? -1 : found;
          const before = slot < 0 ? undefined : others[slot]?.id;
          const name = named(key);
          const create =
            group === "status" ? { ...preset, status: key as TaskStatus } : group === "project" ? (key === "none" ? {} : { projectId: key }) : looks.agents.has(key) ? { ...preset, agentId: key } : preset;
          return (
            <section
              key={key}
              data-column={key}
              aria-label={name}
              className={`flex min-h-0 w-[min(18rem,82vw)] shrink-0 flex-col rounded-xl ${target ? "bg-brand/8 ring-2 ring-brand/35 ring-inset" : "bg-raised/60"}`}
            >
              <h2 className="flex h-11 shrink-0 items-center gap-2 pr-1 pl-3">
                <GroupMark group={group} id={key} looks={looks} />
                <span className="truncate text-xs font-semibold">{name}</span>
                <span className="text-xs text-muted tabular-nums">{all.length}</span>
                {carried?.over === key && !manual && <span className="truncate text-2xs text-muted">ordered by {sortWords}</span>}
                {group === "status" && preset.projectId !== undefined && <HandlerMark projectId={preset.projectId} status={key} />}
                <span className="flex-1" />
                <Menu align="right" panelClassName="w-48" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`${name} column`} size="nav" expanded={open} onClick={toggle} />}>
                  {(close) => (
                    <>
                      {writes && drawn.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            close();
                            selection.add(drawn.map((task) => task.id));
                          }}
                          className={`${menuRow("center")} hover:bg-raised`}
                        >
                          <Icon as={ListChecks} size={14} />
                          Select these cards
                        </button>
                      )}
                      {group === "status" && (
                        <button
                          type="button"
                          onClick={() => {
                            close();
                            change({ ...definition, hidden: [...definition.hidden, key] });
                          }}
                          className={`${menuRow("center")} hover:bg-raised`}
                        >
                          <Icon as={EyeOff} size={14} />
                          Hide column
                        </button>
                      )}
                    </>
                  )}
                </Menu>
                {writes && <IconButton icon={Plus} label={`New task in ${name}`} size="nav" onClick={() => ui.newTask(create)} />}
              </h2>
              <div className="no-scrollbar relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                {drawn.map((task) => (
                  <Fragment key={task.id}>
                    {task.id === before && <Slot />}
                    <Card
                      task={task}
                      description={description}
                      pulls={pulls.get(task.id)}
                      lifted={drag.carried?.id === task.id}
                      chosen={picked?.id === task.id}
                      selected={selected?.has(task.id)}
                      fresh={state.marks.has(task.id)}
                      original={task.duplicateOf === null ? null : (keys.get(task.duplicateOf) ?? null)}
                      calls={calls}
                      writes={writes && !selecting}
                      ordered={manual}
                      removable={mayDeleteTask(task, state.workspace?.role, state.me?.id)}
                    />
                  </Fragment>
                ))}
                {slot >= 0 && before === undefined && <Slot />}
                {settled && all.length > drawn.length && (
                  <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [key]: limit + pageOf(key, looks.statuses) })}>
                    Show more ({all.length - drawn.length})
                  </Button>
                )}
                {all.length === 0 && slot < 0 && <p className="rounded-lg border border-dashed border-edge-strong/40 px-3 py-4 text-center text-xs text-faint">No tasks</p>}
              </div>
            </section>
          );
        })}
        {lanes.length === 0 && <p className="m-auto text-sm text-muted">Every column is hidden. Show one under Display.</p>}
      </div>
      {removing !== null && <DeleteTask task={removing} onClose={() => setRemoving(null)} />}
      {drag.carried !== null && carriedTask !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <Card task={carriedTask} description={description} pulls={pulls.get(carriedTask.id)} />
          </div>
        </div>
      )}
    </>
  );
}

/** Where the carried card will stand. */
function Slot(): ReactNode {
  return <div data-slot aria-hidden="true" className="h-16 shrink-0 rounded-lg border-2 border-dashed border-brand/50" />;
}

