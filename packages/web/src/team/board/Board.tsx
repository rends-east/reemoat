import { keysOf, matches, pressOf } from "../shortcuts";
import type { ViewDefinition, ViewSection } from "@reemoat/protocol";
import { MarkButton, MoreMenu, type MenuItem } from "@reemoat/ui";
import { EyeOff, Forward, ListChecks, Plus } from "lucide-react";
import { Fragment, useContext, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { LAYER } from "../../ui/overlay";
import { useApp } from "../context";
import { useCardPulls } from "../git/hooks";
import { HandlerMark, Runner } from "../processes/HandlerMark";
import { useWho } from "../processes/hooks";
import { handled, handlerWords, processFor } from "../processes/model";
import { ProcessPaneContext } from "../processes/pane";
import { statusName, statusOf } from "../statuses";
import type { Task } from "../types";
import { useLooks, useStable } from "../views/context";
import { FIRST_DRAW, GroupMark, groupName, newIn, useSettled } from "../views/groups";
import { isManual, sortedBy, useMove } from "../views/move";
import type { Selection } from "../views/selection";
import { assigneeOf, useAssign } from "./Assign";
import { Card, type CardCalls } from "./Card";
import { useTaskMenu } from "./TaskMenu";
import type { Way } from "./menuOfTask";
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
  const { ui, state } = useApp();
  const pane = useContext(ProcessPaneContext);
  const steps = processFor(state.processes, state.projects, preset.projectId)?.steps ?? [];
  // A column of a project's process that nobody is handed yet, for who may change that.
  const handTo = (key: string): boolean => {
    const step = preset.projectId === undefined || pane?.may !== true ? undefined : steps.find((one) => one.status === key);
    return step !== undefined && step.handler.type === "none" && handled(statusOf(state.statuses, key));
  };
  const looks = useLooks();
  const scroller = useRef<HTMLDivElement | null>(null);
  const [picked, setPicked] = useState<{ id: string; from: string; to: string } | null>(null);
  const [said, setSaid] = useState("");
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const settled = useSettled();
  const group = definition.group;
  const pulls = useCardPulls();
  const manual = isManual(definition);
  const sortWords = sortedBy(definition, looks.properties);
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

  const step = (task: Task, way: Way): void => {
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
    if (writes && pressOf(event.nativeEvent) === keysOf("selectAll")) {
      event.preventDefault();
      return selection.add(drawnIds());
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const reach = (id: string | undefined): void => {
      if (id === undefined) return;
      if (writes && event.shiftKey) selection.extend(id, task.id);
      focusCard(id);
    };
    if (matches("select", event.nativeEvent) && writes) {
      selection.toggle(task.id);
    } else if (matches("move", event.nativeEvent) && writes && !selecting) {
      setPicked({ id: task.id, from: home, to: home });
      setSaid("Card picked up. Left and right choose a column, up and down move within it, Enter drops it, Escape cancels.");
    } else {
      const column = own(home);
      const at = column.findIndex((one) => one.id === task.id);
      if (event.key === "ArrowDown" || matches("next", event.nativeEvent)) reach(column[at + 1]?.id);
      else if (event.key === "ArrowUp" || matches("prev", event.nativeEvent)) reach(column[at - 1]?.id);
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

  const menu = useTaskMenu({
    writes,
    selection,
    place: (task) => {
      const key = columnOf(task);
      return !manual || key === undefined ? null : { at: own(key).findIndex((one) => one.id === task.id), of: own(key).length };
    },
    step,
    status: (task, status) => {
      if (group === "status") move(task.id, status, null);
      else ui.change(task, { status });
      setSaid(`Moved to ${statusName(looks.statuses, status)}`);
      refocus(task.id);
    },
  });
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
    menu: (task, where) => menu.open(task, where),
  });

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
          const found = carriedHere === undefined ? -1 : !manual ? dropIndex(others, carriedHere, definition.sort, looks.properties) : carried === null ? 0 : Math.min(carried.index, others.length);
          // Back over its own place there is nothing to open: the faded card is already standing there.
          const slot = found === drawn.findIndex((one) => one.id === carriedHere?.id) ? -1 : found;
          const before = slot < 0 ? undefined : others[slot]?.id;
          const name = named(key);
          const create = newIn(group, key, looks, preset);
          return (
            <section
              key={key}
              data-column={key}
              aria-label={name}
              className={`flex min-h-0 w-[min(18rem,82vw)] shrink-0 flex-col rounded-xl ${target ? "bg-brand-soft ring-2 ring-live ring-inset" : "bg-sunken"}`}
            >
              <h2 className="flex h-11 shrink-0 items-center gap-2 pr-1 pl-3">
                <GroupMark group={group} id={key} looks={looks} />
                <span className="truncate text-xs font-semibold">{name}</span>
                <span className="text-xs text-muted tabular-nums">{all.length}</span>
                {carried?.over === key && !manual && <span className="truncate text-2xs text-muted">ordered by {sortWords}</span>}
                {group === "status" && <ColumnMark projectId={preset.projectId} status={key} />}
                <span className="flex-1" />
                <MoreMenu
                  label={`${name} column`}
                  items={[
                    ...(writes && drawn.length > 0 ? ([{ kind: "act", label: "Select these cards", icon: ListChecks, onPick: () => selection.add(drawn.map((task) => task.id)) }] satisfies MenuItem[]) : []),
                    ...(group === "status" && handTo(key) ? ([{ kind: "act", label: "Hand to…", icon: Forward, onPick: () => pane?.open(key) }] satisfies MenuItem[]) : []),
                    ...(group === "status" ? ([{ kind: "act", label: "Hide column", icon: EyeOff, onPick: () => change({ ...definition, hidden: [...definition.hidden, key] }) }] satisfies MenuItem[]) : []),
                  ]}
                />
                {writes && <IconButton icon={Plus} label={`New task in ${name}`} size="nav" onClick={() => ui.newTask(create)} />}
              </h2>
              <div className="no-scrollbar relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                {drawn.map((task) => (
                  <Fragment key={task.id}>
                    {task.id === before && <Slot />}
                    <Card
                      task={task}
                      pulls={pulls.get(task.id)}
                      lifted={drag.carried?.id === task.id}
                      chosen={picked?.id === task.id}
                      selected={selected?.has(task.id)}
                      fresh={state.marks.has(task.id)}
                      original={task.duplicateOf === null ? null : (keys.get(task.duplicateOf) ?? null)}
                      calls={calls}
                      writes={writes && !selecting}
                    />
                  </Fragment>
                ))}
                {slot >= 0 && before === undefined && <Slot />}
                {settled && all.length > drawn.length && (
                  <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [key]: limit + pageOf(key, looks.statuses) })}>
                    Show more ({all.length - drawn.length})
                  </Button>
                )}
              </div>
            </section>
          );
        })}
        {lanes.length === 0 && <p className="m-auto text-sm text-muted">Every column is hidden. Show one under Display.</p>}
      </div>
      {menu.node}
      {drag.carried !== null && carriedTask !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <Card task={carriedTask} pulls={pulls.get(carriedTask.id)} />
          </div>
        </div>
      )}
    </>
  );
}

/** Who gets a task in a column of a project; for who may change it, a press opens that step. */
function ColumnMark({ projectId, status }: { projectId: string | undefined; status: string }): ReactNode {
  const { state } = useApp();
  const pane = useContext(ProcessPaneContext);
  const who = useWho();
  const step = processFor(state.processes, state.projects, projectId)?.steps.find((one) => one.status === status);
  if (projectId === undefined || pane?.may !== true || step === undefined || step.handler.type === "none") return <HandlerMark projectId={projectId} status={status} />;
  const project = state.projects.find((one) => one.id === projectId);
  const handler = step.handler.type !== "project_lead" || project?.leadId == null ? step.handler : { type: project.leadType === "agent" ? ("agent" as const) : ("member" as const), id: project.leadId };
  return (
    <MarkButton label={`A task moved here goes to ${handlerWords(handler, who)}: open the step`} open={false} size={20} onClick={() => pane.open(status)}>
      {handler.type === "project_lead" ? <Icon as={Forward} size={14} /> : <Runner handler={handler} />}
    </MarkButton>
  );
}

/** Where the carried card will stand. */
function Slot(): ReactNode {
  return <div data-slot aria-hidden="true" className="h-16 shrink-0 rounded-lg border-2 border-dashed border-live" />;
}

