import { keysOf, matches, pressOf } from "../shortcuts";
import type { ViewDefinition, ViewSection } from "@reemoat/protocol";
import { Empty, MarkButton, MoreMenu, TieNode, type MenuItem } from "@reemoat/ui";
import { EyeClosed, Forward, ListChecks, Plus, Eye } from "lucide-react";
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
import { FIRST_DRAW, GroupMark, groupName, groupPatch, newIn, useSettled } from "../views/groups";
import { isManual, sortedBy, useMove, useTieDrop } from "../views/move";
import type { Selection } from "../views/selection";
import { useAssign } from "./Assign";
import { useChanges } from "./changes";
import { Card, type CardCalls } from "./Card";
import { useTaskMenu } from "./TaskMenu";
import type { Way } from "./menuOfTask";
import { useCardDrag } from "./drag";
import { Family, slotAmong, type KidSlot } from "./Family";
import { useFolded } from "./folded";
import { useFamily } from "./useFamily";
import { brothers, every, holder, paged, seen, tied, type TieRow } from "./tie";
import { dropIndex, pageOf } from "./view";
import { openTask } from "../views/open";

export interface LayoutProps {
  groups: ViewSection<Task>[];
  definition: ViewDefinition;
  selection: Selection;
  change: (next: ViewDefinition) => void;
  writes: boolean;
  preset: { projectId?: string };
}

export function Board({ groups, definition, selection, change, writes, preset }: LayoutProps): ReactNode {
  const { ui, state } = useApp();
  const pane = useContext(ProcessPaneContext);
  const steps = processFor(state.processes, state.projects, preset.projectId)?.steps ?? [];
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
  const family = useFamily();
  const kept = useMemo(() => new Map(groups.map((one) => [one.key, one.tasks])), [groups]);
  const held = family.stage(kept, (there, task) => (manual ? 0 : dropIndex(there, task, definition.sort, looks.properties)));
  const own = (key: string): Task[] => held.get(key) ?? [];
  const byId = useMemo(() => new Map(state.tasks.map((task) => [task.id, task])), [state.tasks]);
  const trees = useMemo(() => new Map([...held].map(([key, tasks]) => [key, tied(tasks, group === "parent" ? null : byId)])), [held, byId, group]);
  const rows = (key: string): TieRow[] => trees.get(key) ?? [];
  const { folded, fold } = useFolded();
  const named = (key: string): string => groupName(group, key, looks);
  const limitOf = (key: string): number => (settled ? (more[key] ?? pageOf(key, looks.statuses)) : FIRST_DRAW);
  const shown = (key: string): Task[] => seen(paged(rows(key), limitOf(key)), folded);
  const takenIn = (key: string): string[] => every(paged(rows(key), limitOf(key))).map((task) => task.id);
  selection.order.current = () => lanes.flatMap((key) => shown(key).map((task) => task.id));
  const selected = selection.chosen;
  const selecting = selected !== null;
  const columnOf = (task: Task): string | undefined => groups.find((one) => one.tasks.some((other) => other.id === task.id))?.key;

  const changes = useChanges();
  const move = useMove(groups, definition, changes);
  const across = family.guard({
    rows,
    column: own,
    patch: (_task, _from, to) => (group === "status" ? { status: to } : groupPatch(group, to, looks)),
    move,
    placed: manual,
  });
  const drop = useTieDrop(own, rows, across, manual, changes);
  const drag = useCardDrag(scroller, drop);
  const assign = useAssign(changes.change);
  const carriedId = drag.carried?.id ?? picked?.id;
  const carriedTask = useMemo(() => state.tasks.find((task) => task.id === carriedId), [state.tasks, carriedId]);
  const panning = useRef<{ x: number; left: number } | null>(null);

  const focusCard = (id: string, column?: string): void => {
    const held = column === undefined ? null : document.querySelector<HTMLElement>(`[data-column="${CSS.escape(column)}"] [data-card="${id}"] [data-open]`);
    (held ?? document.querySelector<HTMLElement>(`[data-card="${id}"] [data-open]`))?.focus();
  };
  const refocus = (id: string, column?: string): void => void window.requestAnimationFrame(() => focusCard(id, column));
  const standsIn = (element: Element): string | undefined => element.closest<HTMLElement>("[data-column]")?.dataset["column"];

  const placed = (task: Task, key: string): { at: number; of: number; tied: boolean } => {
    const kin = brothers(rows(key), task.id);
    const list = kin ?? rows(key).map((row) => row.task);
    return { at: list.findIndex((one) => one.id === task.id), of: list.length, tied: kin !== null };
  };
  const step = (task: Task, way: Way): void => {
    const key = columnOf(task);
    if (key === undefined) return;
    const { at, of, tied: among } = placed(task, key);
    const to = way === "up" ? at - 1 : way === "down" ? at + 1 : way === "top" ? 0 : of - 1;
    if (to < 0 || to >= of || to === at) return;
    drop(task.id, key, to, key, among);
    setSaid(`Moved to place ${to + 1} of ${of}`);
    refocus(task.id);
  };

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, task: Task): void => {
    const home = standsIn(event.currentTarget)!;
    const sideways = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    const updown = event.key === "ArrowUp" ? "up" : event.key === "ArrowDown" ? "down" : null;
    if (picked !== null && picked.id === task.id && picked.from === home) {
      if (sideways !== 0) {
        const to = lanes[Math.max(0, Math.min(lanes.length - 1, lanes.indexOf(picked.to) + sideways))]!;
        setPicked({ ...picked, to });
        setSaid(`Over ${named(to)}`);
        scroller.current?.querySelector(`[data-column="${CSS.escape(to)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else if (updown !== null && picked.to === picked.from && (manual || placed(task, home).tied)) {
        step(task, updown);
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
    if (writes && pressOf(event.nativeEvent) === keysOf("selectAll")) {
      event.preventDefault();
      return selection.add(lanes.flatMap(takenIn));
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const reach = (id: string | undefined, column = home): void => {
      if (id === undefined) return;
      if (writes && event.shiftKey) selection.extend(id, task.id);
      focusCard(id, column);
    };
    if (matches("select", event.nativeEvent) && writes) {
      selection.toggle(task.id);
    } else if (matches("move", event.nativeEvent) && writes && !selecting) {
      setPicked({ id: task.id, from: home, to: home });
      setSaid("Card picked up. Left and right choose a column, up and down move within it, Enter drops it, Escape cancels.");
    } else {
      const column = shown(home);
      const at = column.findIndex((one) => one.id === task.id);
      if (event.key === "ArrowDown" || matches("next", event.nativeEvent)) reach(column[at + 1]?.id);
      else if (event.key === "ArrowUp" || matches("prev", event.nativeEvent)) reach(column[at - 1]?.id);
      else if (sideways !== 0) {
        for (let index = lanes.indexOf(home) + sideways; index >= 0 && index < lanes.length; index += sideways) {
          const next = shown(lanes[index]!);
          if (next.length > 0) {
            event.preventDefault();
            return reach(next[Math.min(at, next.length - 1)]?.id, lanes[index]);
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
      if (key === undefined) return null;
      const place = placed(task, key);
      return manual || place.tied ? place : null;
    },
    step,
    changes,
    status: (task, status) => {
      if (group === "status") move(task.id, status, null);
      else changes.change(task, { status });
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
  const draw = (row: TieRow, key: string): ReactNode => (
    <Card
      task={row.task}
      pulls={pulls.get(row.task.id)}
      lifted={drag.carried?.id === row.task.id && drag.carried.from === key}
      chosen={picked?.id === row.task.id && picked.from === key}
      selected={selected?.has(row.task.id)}
      fresh={state.marks.has(row.task.id)}
      original={row.task.duplicateOf === null ? null : (byId.get(row.task.duplicateOf)?.key ?? null)}
      calls={calls}
      writes={writes && !selecting}
      compact={row.step > 0}
      from={row.from}
      subs={row.kids.length === 0 ? null : folded.has(row.task.id) ? "folded" : "open"}
    />
  );

  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      <div
        ref={drag.scrollerRef}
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
        data-board=""
        className="board-scroll relative flex min-h-0 flex-1 gap-3 overflow-x-auto px-5 py-3"
      >
        {lanes.map((key) => {
          const all = own(key);
          const limit = limitOf(key);
          const drawn = paged(rows(key), limit);
          const count = every(drawn).length;
          const carried = drag.carried;
          const among = carried !== null && carried.among !== null && carried.from === key && carried.over === key;
          const target = (carried?.over === key && !among && (carried.from !== key || manual)) || (picked?.to === key && picked.from !== key);
          const carriedHere = target ? carriedTask : undefined;
          const others = drawn.filter((row) => row.task.id !== carriedHere?.id);
          const parent = carriedHere?.parentId == null || group === "parent" ? -1 : holder(others, carriedHere.parentId);
          const found =
            carriedHere === undefined ? -1 : parent >= 0 ? parent + 1 : !manual ? dropIndex(others.map((row) => row.task), carriedHere, definition.sort, looks.properties) : carried === null ? 0 : Math.min(carried.index, others.length);
          const slot = found === drawn.findIndex((row) => row.task.id === carriedHere?.id) ? -1 : found;
          const before = slot < 0 ? undefined : others[slot]?.task.id;
          let kidSlot: KidSlot | null = null;
          if (among && carried.index >= 0) kidSlot = slotAmong(drawn, carried.id, carried.index);
          const name = named(key);
          const create = newIn(group, key, looks, preset);
          return (
            <section
              key={key}
              data-column={key}
              aria-label={name}
              className={`flex min-h-0 w-[min(15.75rem,82vw)] shrink-0 flex-col rounded-xl ${target ? "bg-brand-soft ring-2 ring-live ring-inset" : "bg-sunken"}`}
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
                    ...(writes && drawn.length > 0 ? ([{ kind: "act", label: "Select these cards", icon: ListChecks, onPick: () => selection.add(takenIn(key)) }] satisfies MenuItem[]) : []),
                    ...(group === "status" && handTo(key) ? ([{ kind: "act", label: "Hand to…", icon: Forward, onPick: () => pane?.open(key) }] satisfies MenuItem[]) : []),
                    ...(group === "status" ? ([{ kind: "act", label: "Hide column", icon: EyeClosed, onPick: () => change({ ...definition, hidden: [...definition.hidden, key] }) }] satisfies MenuItem[]) : []),
                  ]}
                />
                {writes && <IconButton icon={Plus} label={`New task in ${name}`} size="nav" onClick={() => ui.newTask(create)} />}
              </h2>
              <div data-pulls="" className="no-scrollbar relative flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-0.5 pb-2">
                {drawn.map((row) => (
                  <Fragment key={row.task.id}>
                    {row.task.id === before && <Slot />}
                    <Family row={row} folded={folded} slot={kidSlot} draw={(one) => draw(one, key)} />
                  </Fragment>
                ))}
                {slot >= 0 && before === undefined && <Slot />}
                {settled && all.length > count && (
                  <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [key]: limit + pageOf(key, looks.statuses) })}>
                    Show more ({all.length - count})
                  </Button>
                )}
              </div>
            </section>
          );
        })}
        {lanes.length === 0 && <Empty page inset act={{ icon: Eye, label: "Show every column", fill: true, onPress: () => change({ ...definition, hidden: [] }) }}>Every column is hidden</Empty>}
      </div>
      {menu.node}
      {changes.node}
      {family.node}
      {drag.carried !== null && carriedTask !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <div className="animate-lift rounded-lg">
            <TieNode
              family={carriedTask.id}
              step={0}
              edges={Math.min(2, rows(drag.carried.from).find((row) => row.task.id === carriedTask.id)?.kids.length ?? 0)}
              card={<Card task={carriedTask} pulls={pulls.get(carriedTask.id)} compact={drag.carried.among !== null} />}
            />
          </div>
        </div>
      )}
    </>
  );
}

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

function Slot(): ReactNode {
  return <div data-slot aria-hidden="true" className="h-16 shrink-0 rounded-lg border-2 border-dashed border-live" />;
}

