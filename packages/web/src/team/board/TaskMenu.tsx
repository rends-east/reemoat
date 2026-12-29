import { useOrderedProjects } from "../projects/FolderTree";
import { offered } from "../projects/words";
import { MoreHorizontal } from "lucide-react";
import { today as todayIn } from "../prefs";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "../../ui/bits";
import { Calendar } from "../../ui/kit/Calendar";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { AgentAvatar, copy, LabelDot, PersonAvatar, PRIORITY_NAME, PriorityMark, StatusMark, taskKey } from "../parts";
import { useApp } from "../context";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { allowedForAll, allowedStatuses } from "../processes/model";
import { href, shareable } from "../route";
import type { Priority, Task, TaskStatus, Project } from "../types";
import type { Selection } from "../views/selection";
import { openTask } from "../views/open";
import { assigneePatch, SquadMark } from "./Assign";
import { useBatch } from "./useBatch";
import { isTypingInto } from "../../keys";
import { currentLayers, keysFree } from "../../ui/overlay";
import { actionFor, chorded } from "../shortcuts";
import { assigneeValue, taskMenu, type DayKey, type MenuLists, type MenuMarks, type Way } from "./menuOfTask";
import type { TeamState } from "../store";

export type Where = { at: { x: number; y: number } } | { anchor: RefObject<Element | null> };

/** A mark beside a row's own words says them twice to a screen reader. */
const Hidden = ({ children }: { children: ReactNode }): ReactNode => <span aria-hidden="true" className="inline-flex">{children}</span>;

export const menuMarks = (today: string): MenuMarks => ({
  status: (key) => <Hidden><StatusMark status={key} /></Hidden>,
  priority: (priority) => <Hidden><PriorityMark priority={priority} /></Hidden>,
  agent: (agent) => <Hidden><AgentAvatar agent={agent} size={16} /></Hidden>,
  person: (name) => <Hidden><PersonAvatar name={name} size={16} /></Hidden>,
  squad: () => <Hidden><SquadMark /></Hidden>,
  label: (color) => <Hidden><LabelDot color={color} /></Hidden>,
  calendar: (value, onPick, clearable) => (
    <>
      <Calendar value={value} today={today} onPick={onPick} />
      {clearable && (
        <button type="button" className="tap press ml-auto flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium text-muted hover:bg-raised hover:text-fg [@media(pointer:coarse)]:min-h-11" onClick={() => onPick(null)}>
          Clear
        </button>
      )}
    </>
  ),
});

/** The lists a menu of these tasks offers; the statuses are those every one of them may take. */
export function menuLists(state: TeamState, tasks: readonly Task[], ordered: readonly Project[] = state.projects): MenuLists {
  const projectIds = tasks.map((task) => task.projectId);
  return {
    statuses: tasks.length > 1 ? allowedForAll(state.statuses, state.processes, state.projects, projectIds) : allowedStatuses(state.statuses, state.processes, state.projects, projectIds[0]),
    priorities: (Object.keys(PRIORITY_NAME) as Priority[]).map((key) => ({ key, name: PRIORITY_NAME[key] })),
    agents: state.agents,
    members: state.members,
    squads: state.squads,
    projects: offered(ordered, tasks[0]?.projectId ?? null),
    labels: state.labels,
  };
}

const STOP = (event: { stopPropagation(): void }): void => event.stopPropagation();

/** The keys that open one of the menu's own lists over a card, and the two that copy. */
const MENU_SUB = { status: "Status", assignee: "Assignee", priority: "Priority", labels: "Labels", due: "Due", project: "Project" } as const;
type MenuKey = keyof typeof MENU_SUB;
const MENU_KEYS = [...(Object.keys(MENU_SUB) as MenuKey[]), "copyLink", "copyKey"] as const;

export interface TaskMenuOptions {
  /** May change tasks at all. */
  writes: boolean;
  selection?: Selection | undefined;
  /** Where a task stands among those its column holds, where the board orders that column itself. */
  place?: ((task: Task) => { at: number; of: number } | null) | undefined;
  step?: ((task: Task, way: Way) => void) | undefined;
  /** A layout that places a card by its status says so here. */
  status?: ((task: Task, status: TaskStatus) => void) | undefined;
}

/** One menu for a layout: `open` says whose and where, `node` is drawn once beside the tasks. */
export function useTaskMenu({ writes, selection, place, step, status }: TaskMenuOptions): { open: (task: Task, where: Where) => void; node: ReactNode } {
  const { store, ui, state } = useApp();
  const ordered = useOrderedProjects();
  const [shown, setShown] = useState<{ ids: string[]; where: Where; back: string; only?: MenuKey } | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const link = useRef<HTMLAnchorElement | null>(null);
  const latest = useRef({ writes, selection, place, step, status, tasks: state.tasks });
  latest.current = { writes, selection, place, step, status, tasks: state.tasks };

  const tasks = useMemo(() => {
    const own = new Map(state.tasks.map((task) => [task.id, task]));
    return (shown?.ids ?? []).flatMap((id) => own.get(id) ?? []);
  }, [state.tasks, shown?.ids]);
  const first = tasks[0];
  const many = tasks.length > 1;

  const open = (task: Task, where: Where): void => {
    const chosen = latest.current.selection?.chosen;
    const ids = chosen !== null && chosen !== undefined && chosen.size > 1 && chosen.has(task.id) ? [...chosen] : [task.id];
    setShown({ ids, where, back: task.id });
  };
  useEffect(() => {
    let pointed: Element | null = null;
    const over = (event: PointerEvent): void => void (pointed = event.target instanceof Element ? event.target : null);
    /** The card or line a task is drawn as, under `from`. */
    const rowOf = (from: Element | null): HTMLElement | null => from?.closest<HTMLElement>("[data-card], tr") ?? null;
    const idOf = (row: HTMLElement | null): string | undefined => row?.dataset["card"] ?? row?.querySelector<HTMLElement>("a[data-row]")?.dataset["row"];
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || !keysFree(currentLayers())) return;
      const what = actionFor(event, MENU_KEYS);
      if (what === null || (isTypingInto(event.target) && !chorded(what))) return;
      const focused = rowOf(document.activeElement);
      const hovered = pointed?.isConnected === true ? rowOf(pointed) : null;
      const chosen = latest.current.selection?.chosen ?? null;
      // What the keyboard stands on, unless the focus is only left over from a press.
      const stands = focused !== null && document.activeElement?.matches(":focus-visible") === true ? focused : (hovered ?? focused);
      const many = chosen !== null && chosen.size > 0 ? [...chosen] : null;
      const row = stands ?? (many === null ? null : document.querySelector<HTMLElement>(`[data-card="${many[0]}"]`));
      const one = idOf(row);
      if (row === null || one === undefined) return;
      const ids = many ?? [one];
      if (what === "copyLink" || what === "copyKey") {
        const task = latest.current.tasks.find((other) => other.id === one);
        if (task === undefined) return;
        event.preventDefault();
        if (what === "copyLink") copy(shareable(href.task(task.id)), "Link");
        else copy(taskKey(task), "Key");
        return;
      }
      if (!latest.current.writes) return;
      event.preventDefault();
      setShown({ ids, where: { anchor: { current: row } }, back: one, only: what });
    };
    document.addEventListener("pointerover", over);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerover", over);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  const anchor = shown !== null && "anchor" in shown.where ? shown.where.anchor : null;
  useEffect(() => {
    const element = anchor?.current?.hasAttribute("data-dots") === true ? anchor.current : null;
    element?.setAttribute("aria-expanded", "true");
    return () => element?.setAttribute("aria-expanded", "false");
  }, [anchor]);
  const close = (): void => {
    const back = shown?.back;
    setShown(null);
    if (back !== undefined) {
      window.requestAnimationFrame(() => {
        const held = document.activeElement;
        if (held === null || held === document.body) document.querySelector<HTMLElement>(`[data-card="${back}"] [data-open], a[data-row="${back}"]`)?.focus();
      });
    }
  };

  useEffect(() => {
    if (!/Mac/.test(navigator.platform)) return;
    // Control with the button is the right button here: its click must not toggle the selection.
    const refuse = (event: globalThis.MouseEvent): void => {
      if (event.ctrlKey && !event.metaKey && event.target instanceof Element && event.target.closest("[data-card], a[data-row]") !== null) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    };
    window.addEventListener("click", refuse, true);
    return () => window.removeEventListener("click", refuse, true);
  }, []);
  const batchOf = useBatch(tasks);
  const batch = batchOf.send;
  const askDelete = batchOf.askDelete;

  let menu: ReactNode = null;
  if (shown !== null && first !== undefined) {
    const lists = menuLists(state, tasks, ordered);
    const today = todayIn();
    const patch = (fields: Parameters<typeof store.patchTask>[1]): void => void store.patchTask(first.id, fields);
    const items = taskMenu({
      tasks,
      write: writes,
      remove: tasks.every((task) => mayDeleteTask(task, state.workspace?.role, state.me?.id)),
      order: many ? null : (latest.current.place?.(first) ?? null),
      today,
      lists,
      marks: menuMarks(today),
      acts: {
        open: () => openTask(first.id, false),
        openNew: () => {
          if (link.current === null) return;
          link.current.href = shareable(href.task(first.id));
          link.current.click();
        },
        status: (next) => {
          if (tasks.every((task) => task.status === next)) return;
          if (many) void batch({ status: next });
          else if (latest.current.status !== undefined) latest.current.status(first, next);
          else ui.change(first, { status: next });
        },
        priority: (priority) => {
          if (tasks.every((task) => task.priority === priority)) return;
          if (many) void batch({ priority });
          else patch({ priority });
        },
        assign: (value) => {
          if (tasks.every((task) => assigneeValue(task) === value)) return;
          if (many) void batch(assigneePatch(value));
          else ui.change(first, assigneePatch(value));
        },
        project: (id) => {
          if (tasks.every((task) => task.projectId === id)) return;
          if (many) void batch({ projectId: id });
          else patch({ projectId: id });
        },
        labels: (add, drop) => (many ? void batch({}, add, drop) : patch({ labelIds: [...first.labelIds.filter((one) => !drop.includes(one)), ...add.filter((one) => !first.labelIds.includes(one))] })),
        day: (key: DayKey, day) => {
          if (tasks.every((task) => task[key] === day)) return;
          const change = key === "startOn" ? { startOn: day } : { dueOn: day };
          if (many) void batch(change);
          else patch(change);
        },
        step: (way) => latest.current.step?.(first, way),
        copyLink: () => copy(shareable(href.task(first.id)), "Link"),
        copyKey: () => copy(taskKey(first), "Key"),
        remove: () => (many ? void askDelete() : setRemoving(first)),
      },
    });
    const only = shown.only === undefined ? undefined : items.find((one): one is Extract<typeof one, { kind: "sub" }> => one.kind === "sub" && one.label === MENU_SUB[shown.only!]);
    const title = many ? `${tasks.length} tasks` : taskKey(first);
    menu = (
      <div className="contents" onPointerDown={STOP} onClick={STOP} onContextMenu={STOP} onKeyDown={STOP}>
        <ActionMenu {...("anchor" in shown.where ? { anchor: shown.where.anchor } : { at: shown.where.at })} label={only?.label ?? title} items={only?.items ?? (shown.only === undefined ? items : [])} search={only?.search === true} onClose={close} />
      </div>
    );
  }
  const node = (
    <>
      {menu}
      <a ref={link} target="_blank" rel="noopener noreferrer" hidden aria-hidden="true" tabIndex={-1} />
      {removing !== null && <DeleteTask task={removing} onClose={() => setRemoving(null)} />}
      {batchOf.node}
    </>
  );
  return { open, node };
}

const MENU_KEY = (event: KeyboardEvent): boolean => event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);

/** What a press on a task's ground says: the key that asks for a menu, and the right button. */
export function menuKey(event: KeyboardEvent, open: () => void): boolean {
  if (!MENU_KEY(event)) return false;
  event.preventDefault();
  event.stopPropagation();
  open();
  return true;
}

/** A right click, but not the one a finger's long press makes: that is the drag's, and the "…" is always there. */
export function menuClick(event: MouseEvent, open: (at: { x: number; y: number }) => void): void {
  event.preventDefault();
  if (window.matchMedia("(pointer: coarse)").matches) return;
  open({ x: event.clientX, y: event.clientY });
}

const SHOWN =
  "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100";
const DOTS = `tap press inline-flex min-h-8 min-w-8 items-center justify-center rounded-md text-muted hover:bg-edge hover:text-fg aria-expanded:bg-edge aria-expanded:text-fg [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 ${SHOWN}`;

/** In a row's flow: with a mouse it has no width until the row is touched, so what stays on show is never covered, and the title is what gives way. */
const INLINE = "relative z-10 -mr-2 shrink-0 pointer-fine:w-0 pointer-fine:min-w-0 pointer-fine:overflow-hidden pointer-fine:group-hover/row:w-8 pointer-fine:group-hover/row:min-w-8 pointer-fine:group-focus-within/row:w-8 pointer-fine:group-focus-within/row:min-w-8 pointer-fine:aria-expanded:w-8 pointer-fine:aria-expanded:min-w-8";

/** The "…" of a card or a row; it asks the layout's one menu to open at itself. */
export function TaskDots({ task, open, row = false, inline = false }: { task: Task; open: (task: Task, where: Where) => void; row?: boolean; inline?: boolean }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <button
      ref={button}
      type="button"
      aria-label={`Actions for ${taskKey(task)}`}
      aria-haspopup="menu"
      aria-expanded="false"
      data-dots=""
      title={`Actions for ${taskKey(task)}`}
      onPointerDown={STOP}
      onClick={(event) => {
        event.stopPropagation();
        open(task, { anchor: button });
      }}
      className={`${DOTS} ${inline ? INLINE : row ? "absolute top-1/2 right-1 z-10 -translate-y-1/2 bg-surface" : "relative -my-1 -mr-1"}`}
    >
      <Icon as={MoreHorizontal} size={16} />
    </button>
  );
}
