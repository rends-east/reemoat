import { EyeOff, MoreHorizontal, Plus } from "lucide-react";
import { Fragment, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon, IconButton, Menu, menuRow } from "../../ui/bits";
import { LAYER } from "../../ui/overlay";
import { useApp } from "../context";
import { usePhone } from "../hooks";
import { STATUS_NAME, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import type { Task, TaskStatus } from "../types";
import { useAssign } from "./Assign";
import { Card } from "./Card";
import { useCardDrag } from "./drag";
import { BoardActions, FilterBar, ViewTitle } from "./Toolbar";
import { columns, DEFAULT_VIEW, dropIndex, heldView, holdView, sorted, visible, type BoardView } from "./view";

export function Board(): ReactNode {
  const { store, ui, state } = useApp();
  const phone = usePhone();
  const [view, setView] = useState(heldView);
  const change = (next: BoardView): void => setView(holdView(next));
  const scroller = useRef<HTMLDivElement | null>(null);
  const move = (id: string, status: TaskStatus): void => {
    const task = store.get().tasks.find((one) => one.id === id);
    if (task !== undefined && task.status !== status) ui.change(task, { status });
  };
  const drag = useCardDrag(scroller, move);
  const assign = useAssign();
  const [picked, setPicked] = useState<{ id: string; from: TaskStatus; to: TaskStatus } | null>(null);
  const [said, setSaid] = useState("");

  const writes = rightsOf(state.workspace?.role).write;
  const shown = visible(state.tasks, view, state.me?.id ?? null);
  const lanes = columns(view);
  const carriedTask = state.tasks.find((task) => task.id === drag.carried?.id);
  const panning = useRef<{ x: number; left: number } | null>(null);

  const focusCard = (id: string | undefined): void => {
    if (id !== undefined) document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`)?.focus();
  };

  const keys = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (picked !== null && picked.id === task.id) {
      if (sideways !== 0) {
        const to = lanes[Math.max(0, Math.min(lanes.length - 1, lanes.indexOf(picked.to) + sideways))]!;
        setPicked({ ...picked, to });
        setSaid(`Over ${STATUS_NAME[to]}`);
        scroller.current?.querySelector(`[data-column="${to}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (event.key === "Enter" || event.key === " ") {
        if (picked.to !== picked.from) move(task.id, picked.to);
        setSaid(`Dropped in ${STATUS_NAME[picked.to]}`);
        setPicked(null);
        window.requestAnimationFrame(() => focusCard(task.id));
      } else if (event.key === "Escape") {
        setPicked(null);
        setSaid("Move cancelled");
      } else return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "m" && writes) {
      setPicked({ id: task.id, from: task.status, to: task.status });
      setSaid("Card picked up. Arrows choose a column, Enter drops it, Escape cancels.");
    } else {
      const own = sorted(shown.filter((one) => one.status === task.status), view.sort);
      const at = own.findIndex((one) => one.id === task.id);
      if (event.key === "ArrowDown" || event.key === "j") focusCard(own[at + 1]?.id);
      else if (event.key === "ArrowUp" || event.key === "k") focusCard(own[at - 1]?.id);
      else if (sideways !== 0) {
        for (let index = lanes.indexOf(task.status) + sideways; index >= 0 && index < lanes.length; index += sideways) {
          const next = sorted(shown.filter((one) => one.status === lanes[index]), view.sort);
          if (next.length > 0) return focusCard(next[Math.min(at, next.length - 1)]?.id);
        }
      } else return;
    }
    event.preventDefault();
  };

  return (
    <>
      <PageHeader title={<ViewTitle view={view} change={change} />}>
        <BoardActions view={view} change={change} />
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
            const own = sorted(shown.filter((task) => task.status === status), view.sort);
            const target = drag.carried?.over === status && drag.carried.from !== status ? true : picked?.to === status && picked.from !== status;
            const carriedHere = target ? (carriedTask ?? state.tasks.find((task) => task.id === picked?.id)) : undefined;
            const slot = carriedHere === undefined ? -1 : dropIndex(own, carriedHere, view.sort);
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
                  <span className="text-xs text-muted tabular-nums">{own.length}</span>
                  <span className="flex-1" />
                  <Menu align="right" panelClassName="w-48" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`${STATUS_NAME[status]} column`} size="nav" expanded={open} onClick={toggle} />}>
                    {(close) => (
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
                    )}
                  </Menu>
                  {writes && <IconButton icon={Plus} label={`New task in ${STATUS_NAME[status]}`} size="nav" onClick={() => ui.newTask({ status })} />}
                </h2>
                <div className="no-scrollbar relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                  {own.map((task, index) => (
                    <Fragment key={task.id}>
                    {index === slot && <Slot />}
                    <Card
                      task={task}
                      description={view.description}
                      lifted={drag.carried?.id === task.id}
                      chosen={picked?.id === task.id}
                      onOpen={() => {
                        if (!drag.swallowed()) go(href.task(task.id));
                      }}
                      onPointerDown={writes ? (event) => drag.start(event, task.id, task.status) : undefined}
                      onKeyDown={(event) => keys(event, task)}
                      onAssign={writes ? (agentId) => assign(task, agentId) : undefined}
                    />
                    </Fragment>
                  ))}
                  {slot === own.length && <Slot />}
                  {own.length === 0 && slot < 0 && <p className="rounded-lg border border-dashed border-edge-strong/40 px-3 py-4 text-center text-xs text-faint">No tasks</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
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
