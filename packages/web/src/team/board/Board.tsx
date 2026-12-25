import { EyeOff, ListChecks, MoreHorizontal, Plus } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button, Icon, IconButton, Menu, menuRow } from "../../ui/bits";
import { currentLayers, LAYER, shortcutsEnabled } from "../../ui/overlay";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { STATUS_NAME, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { placeAt } from "../ties";
import { STATUSES, type Task, type TaskStatus } from "../types";
import { useAssign } from "./Assign";
import { Card, type CardActions, type Step } from "./Card";
import { useCardDrag } from "./drag";
import { kept, rangeOf } from "./select";
import { SelectBar } from "./SelectBar";
import { BoardActions, FilterBar, ViewTitle } from "./Toolbar";
import { columns, DEFAULT_VIEW, dropIndex, heldView, holdView, pageOf, SORT_NAME, sorted, visible, type BoardView } from "./view";

export function Board(): ReactNode {
  const { store, ui, state } = useApp();
  const phone = usePhone();
  const [view, setView] = useState(heldView);
  const change = (next: BoardView): void => setView(holdView(next));
  const scroller = useRef<HTMLDivElement | null>(null);
  const [picked, setPicked] = useState<{ id: string; from: TaskStatus; to: TaskStatus } | null>(null);
  const [said, setSaid] = useState("");
  const [more, setMore] = useState<Partial<Record<TaskStatus, number>>>({});
  const [removing, setRemoving] = useState<Task | null>(null);

  const writes = rightsOf(state.workspace?.role).write;
  const shown = useMemo(() => visible(state.tasks, view, state.me?.id ?? null), [state.tasks, view, state.me]);
  const lanes = columns(view);
  const laned = useMemo(() => {
    const found = new Map<TaskStatus, Task[]>(STATUSES.map((status) => [status, []]));
    for (const task of sorted(shown, view.sort)) found.get(task.status)?.push(task);
    return found;
  }, [shown, view.sort]);
  const own = (status: TaskStatus): Task[] => laned.get(status) ?? [];

  // Null while nothing is being selected.
  const [held, setHeld] = useState<ReadonlySet<string> | null>(null);
  const anchor = useRef<{ id: string; base: ReadonlySet<string> } | null>(null);
  const present = useMemo(() => new Set(shown.filter((task) => !view.hidden.includes(task.status)).map((task) => task.id)), [shown, view.hidden]);
  // What is gone, unseen or filtered out leaves the selection for good.
  const selection = writes && held !== null ? kept(held, present) : null;
  useEffect(() => {
    if (selection !== null && selection !== held) setHeld(selection);
  }, [selection, held]);
  const selecting = selection !== null;
  const done = (): void => {
    setHeld(null);
    anchor.current = null;
  };
  useEffect(() => {
    if (!selecting) return;
    const escape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape" && shortcutsEnabled(currentLayers())) done();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [selecting]);
  const drawnIds = (): string[] => lanes.flatMap((status) => own(status).slice(0, more[status] ?? pageOf(status)).map((task) => task.id));
  const toggle = (id: string): void => {
    const next = new Set(selection);
    if (!next.delete(id)) next.add(id);
    anchor.current = { id, base: next };
    setHeld(next);
  };
  /** Everything between where the range began and here, on top of what was chosen then. */
  const extend = (id: string, from: string): void => {
    anchor.current ??= { id: from, base: new Set(selection) };
    setHeld(new Set([...anchor.current.base, ...rangeOf(drawnIds(), anchor.current.id, id)]));
  };
  const addAll = (ids: readonly string[]): void => setHeld(new Set([...(selection ?? []), ...ids]));
  const press = (event: MouseEvent, task: Task): void => {
    if (drag.swallowed()) return;
    if (writes && event.shiftKey) extend(task.id, anchor.current?.id ?? task.id);
    else if (writes && (selecting || event.metaKey || event.ctrlKey)) toggle(task.id);
    else go(href.task(task.id));
  };

  /** To a column, at a place among its cards where the board's own order is on show. */
  const move = (id: string, status: TaskStatus, index: number | null): void => {
    const task = store.get().tasks.find((one) => one.id === id);
    if (task === undefined) return;
    const same = task.status === status;
    if (view.sort !== "manual") {
      if (same) return void toast("error", `This column is ordered by ${SORT_NAME[view.sort].toLowerCase()}. Choose manual order to arrange it.`);
      index = null;
    }
    const others = own(status).filter((one) => one.id !== id);
    const at = index ?? 0;
    if (same && own(status).findIndex((one) => one.id === id) === Math.min(at, others.length)) return;
    const place = placeAt(own(status), id, at);
    const make = (start: boolean): void => void store.moveTask(id, { ...place, ...(!same && { status }), ...(!start && { start }) });
    ui.change(task, same ? {} : { status }, make);
  };
  const drag = useCardDrag(scroller, move);
  const assign = useAssign();
  const carriedTask = state.tasks.find((task) => task.id === drag.carried?.id);
  const panning = useRef<{ x: number; left: number } | null>(null);

  const focusCard = (id: string | undefined): void => {
    if (id !== undefined) document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`)?.focus();
  };
  const refocus = (id: string): void => void window.requestAnimationFrame(() => focusCard(id));

  const step = (task: Task, way: Step): void => {
    const column = own(task.status);
    const at = column.findIndex((one) => one.id === task.id);
    const to = way === "up" ? at - 1 : way === "down" ? at + 1 : way === "top" ? 0 : column.length - 1;
    if (to < 0 || to >= column.length || to === at) return;
    move(task.id, task.status, to);
    setSaid(`Moved to place ${to + 1} of ${column.length}`);
    refocus(task.id);
  };

  const actions = (task: Task): CardActions => ({
    columns: STATUSES,
    to: (status) => {
      move(task.id, status, null);
      setSaid(`Moved to ${STATUS_NAME[status]}`);
      refocus(task.id);
    },
    ...(view.sort === "manual" && { step: (way: Step) => step(task, way) }),
    ...(mayDeleteTask(task, state.workspace?.role, state.me?.id) && { remove: () => setRemoving(task) }),
  });

  const keys = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const updown = event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (picked !== null && picked.id === task.id) {
      if (sideways !== 0) {
        const to = lanes[Math.max(0, Math.min(lanes.length - 1, lanes.indexOf(picked.to) + sideways))]!;
        setPicked({ ...picked, to });
        setSaid(`Over ${STATUS_NAME[to]}`);
        scroller.current?.querySelector(`[data-column="${to}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (updown !== null && picked.to === picked.from && view.sort === "manual") {
        step(task, updown);
      } else if (event.key === "Enter" || event.key === " ") {
        if (picked.to !== picked.from) move(task.id, picked.to, null);
        setSaid(`Dropped in ${STATUS_NAME[picked.to]}`);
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
      return addAll(drawnIds());
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const reach = (id: string | undefined): void => {
      if (id === undefined) return;
      if (writes && event.shiftKey) extend(id, task.id);
      focusCard(id);
    };
    if (event.key === "x" && writes) {
      toggle(task.id);
    } else if (event.key === "m" && writes && !selecting) {
      setPicked({ id: task.id, from: task.status, to: task.status });
      setSaid("Card picked up. Left and right choose a column, up and down move within it, Enter drops it, Escape cancels.");
    } else {
      const column = own(task.status);
      const at = column.findIndex((one) => one.id === task.id);
      if (event.key === "ArrowDown" || event.key === "j") reach(column[at + 1]?.id);
      else if (event.key === "ArrowUp" || event.key === "k") reach(column[at - 1]?.id);
      else if (sideways !== 0) {
        for (let index = lanes.indexOf(task.status) + sideways; index >= 0 && index < lanes.length; index += sideways) {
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

  return (
    <>
      <PageHeader title={<ViewTitle view={view} change={change} />}>
        <BoardActions view={view} change={change} />
        {writes && <IconButton icon={ListChecks} label="Select tasks" size={phone ? "bar" : "nav"} active={selecting} onClick={() => (selecting ? done() : setHeld(new Set()))} />}
        {!writes ? null : phone ? (
          <IconButton icon={Plus} label="New task" size="bar" onClick={() => ui.newTask()} />
        ) : (
          <Button tone="primary" size="sm" onClick={() => ui.newTask()}>
            <Icon as={Plus} size={14} />
            New task
          </Button>
        )}
      </PageHeader>
      <FilterBar view={view} change={change} />
      <p role="status" className="sr-only">{said}</p>
      {state.tasks.length === 0 ? (
        <Blank title="No tasks yet" text={writes ? "A task is a piece of work you write down and give to an agent, or keep for yourself." : "Tasks of the projects shared with you appear here."}>
          {writes && <Button tone="primary" onClick={() => ui.newTask()}>New task</Button>}
        </Blank>
      ) : shown.length === 0 ? (
        <Blank title="Nothing matches" text="The filters leave no task on the board.">
          <Button onClick={() => change({ ...DEFAULT_VIEW, hidden: view.hidden })}>Reset filters</Button>
        </Blank>
      ) : (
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
          {lanes.map((status) => {
            const all = own(status);
            const limit = more[status] ?? pageOf(status);
            const drawn = all.slice(0, limit);
            const carried = drag.carried;
            const target = carried?.over === status && (carried.from !== status || view.sort === "manual") ? true : picked?.to === status && picked.from !== status;
            const carriedHere = target ? (carriedTask ?? state.tasks.find((task) => task.id === picked?.id)) : undefined;
            // Before which card drawn the carried one would stand; the lifted card keeps its own place meanwhile.
            const others = drawn.filter((one) => one.id !== carriedHere?.id);
            const found = carriedHere === undefined ? -1 : view.sort !== "manual" ? dropIndex(others, carriedHere, view.sort) : carried === null ? 0 : Math.min(carried.index, others.length);
            // Back over its own place there is nothing to open: the faded card is already standing there.
            const slot = found === drawn.findIndex((one) => one.id === carriedHere?.id) ? -1 : found;
            const before = slot < 0 ? undefined : others[slot]?.id;
            return (
              <section
                key={status}
                data-column={status}
                aria-label={STATUS_NAME[status]}
                className={`flex min-h-0 w-[min(18rem,82vw)] shrink-0 flex-col rounded-xl ${target ? "bg-brand/8 ring-2 ring-brand/35 ring-inset" : "bg-raised/60"}`}
              >
                <h2 className="flex h-11 shrink-0 items-center gap-2 pr-1 pl-3">
                  <StatusMark status={status} />
                  <span className="truncate text-xs font-semibold">{STATUS_NAME[status]}</span>
                  <span className="text-xs text-muted tabular-nums">{all.length}</span>
                  {carried?.over === status && view.sort !== "manual" && <span className="truncate text-2xs text-muted">ordered by {SORT_NAME[view.sort].toLowerCase()}</span>}
                  <span className="flex-1" />
                  <Menu align="right" panelClassName="w-48" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`${STATUS_NAME[status]} column`} size="nav" expanded={open} onClick={toggle} />}>
                    {(close) => (
                      <>
                        {writes && drawn.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              close();
                              addAll(drawn.map((task) => task.id));
                            }}
                            className={`${menuRow("center")} hover:bg-raised`}
                          >
                            <Icon as={ListChecks} size={14} />
                            Select these cards
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          change({ ...view, hidden: [...view.hidden, status] });
                        }}
                        className={`${menuRow("center")} hover:bg-raised`}
                      >
                        <Icon as={EyeOff} size={14} />
                        Hide column
                      </button>
                      </>
                    )}
                  </Menu>
                  {writes && <IconButton icon={Plus} label={`New task in ${STATUS_NAME[status]}`} size="nav" onClick={() => ui.newTask({ status })} />}
                </h2>
                <div className="no-scrollbar relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                  {drawn.map((task) => (
                    <Fragment key={task.id}>
                      {task.id === before && <Slot />}
                      <Card
                        task={task}
                        description={view.description}
                        lifted={drag.carried?.id === task.id}
                        chosen={picked?.id === task.id}
                        selected={selection?.has(task.id)}
                        onOpen={(event) => press(event, task)}
                        onPointerDown={writes && !selecting ? (event) => void (event.shiftKey || event.metaKey || event.ctrlKey || drag.start(event, task.id, task.status)) : undefined}
                        onKeyDown={(event) => keys(event, task)}
                        onAssign={writes && !selecting ? (value) => assign(task, value) : undefined}
                        actions={writes && !selecting ? actions(task) : undefined}
                      />
                    </Fragment>
                  ))}
                  {slot >= 0 && before === undefined && <Slot />}
                  {all.length > drawn.length && (
                    <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [status]: limit + pageOf(status) })}>
                      Show more ({all.length - drawn.length})
                    </Button>
                  )}
                  {all.length === 0 && slot < 0 && <p className="rounded-lg border border-dashed border-edge-strong/40 px-3 py-4 text-center text-xs text-faint">No tasks</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {selection !== null && (
        <SelectBar chosen={lanes.flatMap((status) => own(status).filter((task) => selection.has(task.id)))} shown={drawnIds().length} onAll={() => addAll(drawnIds())} onDone={done} />
      )}
      {removing !== null && <DeleteTask task={removing} onClose={() => setRemoving(null)} />}
      {drag.carried !== null && carriedTask !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <Card task={carriedTask} description={view.description} />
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

function Blank({ title, text, children }: { title: string; text: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-sm text-sm text-muted">{text}</p>
      {children}
    </div>
  );
}
