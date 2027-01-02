import { peopleOf } from "@reemoat/protocol";
import { useOrderedProjects } from "../projects/FolderTree";
import { offered } from "../projects/words";
import { MoreHorizontal } from "lucide-react";
import { today as todayIn } from "../prefs";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "../../ui/bits";
import { DaySpan, ROUND_DOTS } from "@reemoat/ui";
import type { SpanSide } from "../../ui/kit/days";
import { datePatch } from "../task/dates";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { AgentAvatar, copy, LabelDot, PersonAvatar, PRIORITY_NAME, PriorityMark, StatusMark, taskKey } from "../parts";
import { useApp } from "../context";
import { DeleteTask, mayDeleteTask } from "../DeleteTask";
import { allowedForAll, allowedStatuses } from "../processes/model";
import { href, shareable } from "../route";
import type { Priority, Task, TaskStatus, Project } from "../types";
import { useMenuHeld, type Selection } from "../views/selection";
import { openTask } from "../views/open";
import { assigneePatch, SquadMark } from "./Assign";
import { useBatch } from "./useBatch";
import { isTypingInto } from "../../keys";
import { currentLayers, keysFree } from "../../ui/overlay";
import { actionFor, chorded } from "../shortcuts";
import { assigneeValue, datesSub, taskMenu, type MenuLists, type MenuMarks, type Way } from "./menuOfTask";
import type { TeamState } from "../store";

export type Where = { at: { x: number; y: number } } | { anchor: RefObject<Element | null> };

const Hidden = ({ children }: { children: ReactNode }): ReactNode => <span aria-hidden="true" className="inline-flex">{children}</span>;

export const menuMarks = (today: string): MenuMarks => ({
  status: (key) => <Hidden><StatusMark status={key} /></Hidden>,
  priority: (priority) => <Hidden><PriorityMark priority={priority} /></Hidden>,
  agent: (agent) => <Hidden><AgentAvatar agent={agent} size={16} /></Hidden>,
  person: (name) => <Hidden><PersonAvatar name={name} size={16} /></Hidden>,
  squad: () => <Hidden><SquadMark /></Hidden>,
  label: (color) => <Hidden><LabelDot color={color} /></Hidden>,
  dates: (shown) => <DaySpan {...shown} today={today} />,
});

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

const pointOf = (where: Where): { x: number; y: number } | DOMRect => ("at" in where ? where.at : (where.anchor.current?.getBoundingClientRect() ?? { x: 0, y: 0 }));

const STOP = (event: { stopPropagation(): void }): void => event.stopPropagation();

const MENU_SUB = { status: "Status", assignee: "Assignee", priority: "Priority", labels: "Labels", due: "Dates", project: "Project" } as const;
type MenuKey = keyof typeof MENU_SUB;
const MENU_KEYS = [...(Object.keys(MENU_SUB) as MenuKey[]), "copyLink", "copyKey"] as const;

export interface TaskMenuOptions {
  writes: boolean;
  selection?: Selection | undefined;
  place?: ((task: Task) => { at: number; of: number } | null) | undefined;
  step?: ((task: Task, way: Way) => void) | undefined;
  status?: ((task: Task, status: TaskStatus) => void) | undefined;
}

export function useTaskMenu({ writes, selection, place, step, status }: TaskMenuOptions): { open: (task: Task, where: Where) => void; node: ReactNode } {
  const { store, ui, state } = useApp();
  const ordered = useOrderedProjects();
  const [shown, setShown] = useState<{ ids: string[]; where: Where; held: { x: number; y: number } | DOMRect; back: string; only?: MenuKey } | null>(null);
  const told = useMenuHeld();
  const up = shown !== null;
  useEffect(() => (up ? told() : undefined), [up]);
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
    setShown({ ids, where, held: pointOf(where), back: task.id });
  };
  useEffect(() => {
    let pointed: Element | null = null;
    const over = (event: PointerEvent): void => void (pointed = event.target instanceof Element ? event.target : null);
    const rowOf = (from: Element | null): HTMLElement | null => from?.closest<HTMLElement>("[data-card], tr") ?? null;
    const idOf = (row: HTMLElement | null): string | undefined => row?.dataset["card"] ?? row?.querySelector<HTMLElement>("a[data-row]")?.dataset["row"];
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.defaultPrevented || !keysFree(currentLayers())) return;
      const what = actionFor(event, MENU_KEYS);
      if (what === null || (isTypingInto(event.target) && !chorded(what))) return;
      const focused = rowOf(document.activeElement);
      const hovered = pointed?.isConnected === true ? rowOf(pointed) : null;
      const chosen = latest.current.selection?.chosen ?? null;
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
      setShown({ ids, where: { anchor: { current: row } }, held: row.getBoundingClientRect(), back: one, only: what });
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
    const from = shown !== null && "anchor" in shown.where ? shown.where.anchor.current?.closest<HTMLElement>("[data-card]") : null;
    setShown(null);
    if (back !== undefined) {
      window.requestAnimationFrame(() => {
        const held = document.activeElement;
        if (held !== null && held !== document.body) return;
        const same = from?.isConnected === true ? from.querySelector<HTMLElement>("[data-open]") : null;
        (same ?? document.querySelector<HTMLElement>(`[data-card="${back}"] [data-open], a[data-row="${back}"]`))?.focus({ preventScroll: true });
      });
    }
  };

  useEffect(() => {
    if (!/Mac/.test(navigator.platform)) return;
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
    const date = (side: SpanSide, day: string | null): void => {
      if (many) return void batchOf.dates(side, day);
      patch(datePatch(first, side, day));
    };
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
        person: (id, on) => {
          if (many) void batch({}, [], [], on ? { addPersonIds: [id] } : { removePersonIds: [id] });
          else ui.change(first, { personIds: on ? [...peopleOf(first).filter((one) => one !== id), id] : peopleOf(first).filter((one) => one !== id) });
        },
        project: (id) => {
          if (tasks.every((task) => task.projectId === id)) return;
          if (many) void batch({ projectId: id });
          else patch({ projectId: id });
        },
        labels: (add, drop) => (many ? void batch({}, add, drop) : patch({ labelIds: [...first.labelIds.filter((one) => !drop.includes(one)), ...add.filter((one) => !first.labelIds.includes(one))] })),
        date,
        step: (way) => latest.current.step?.(first, way),
        copyLink: () => copy(shareable(href.task(first.id)), "Link"),
        copyKey: () => copy(taskKey(first), "Key"),
        remove: () => (many ? void askDelete() : setRemoving(first)),
      },
    });
    const found =
      shown.only === "due" ? datesSub(tasks, today, menuMarks(today), { date }, "due")
      : shown.only === undefined ? undefined
      : items.find((one): one is Extract<typeof one, { kind: "sub" }> => one.kind === "sub" && one.label === MENU_SUB[shown.only!]);
    const only = found === undefined ? undefined : { ...found, items: found.items.map((one) => (one.kind === "pick" && one.keep === "one" ? { ...one, keep: false } : one)) };
    const title = many ? `${tasks.length} tasks` : taskKey(first);
    menu = (
      <div className="contents" onPointerDown={STOP} onClick={STOP} onContextMenu={STOP} onKeyDown={STOP}>
        <ActionMenu at={shown.held} label={only?.label ?? title} items={only?.items ?? (shown.only === undefined ? items : [])} search={only?.search === true} onClose={close} />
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

export function menuKey(event: KeyboardEvent, open: () => void): boolean {
  if (!MENU_KEY(event)) return false;
  event.preventDefault();
  event.stopPropagation();
  open();
  return true;
}

export function menuClick(event: MouseEvent, open: (at: { x: number; y: number }) => void): void {
  event.preventDefault();
  if (window.matchMedia("(pointer: coarse)").matches) return;
  open({ x: event.clientX, y: event.clientY });
}

const SHOWN =
  "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100";
const CARD = `tap press relative -mr-[7px] inline-flex size-[22px] items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg aria-expanded:bg-chosen aria-expanded:text-fg after:absolute after:-inset-[5px] after:content-[''] [@media(pointer:coarse)]:after:-inset-[11px] ${SHOWN}`;

const ROUND = `${ROUND_DOTS} ${SHOWN}`;

const INLINE = "z-10 -mr-1 pointer-coarse:w-8 pointer-fine:w-0 pointer-fine:overflow-hidden pointer-fine:group-hover/row:w-6 pointer-fine:group-hover/row:-ml-0.5 pointer-fine:group-hover/row:overflow-visible pointer-fine:group-focus-within/row:w-6 pointer-fine:group-focus-within/row:-ml-0.5 pointer-fine:group-focus-within/row:overflow-visible pointer-fine:aria-expanded:w-6 pointer-fine:aria-expanded:-ml-0.5 pointer-fine:aria-expanded:overflow-visible";

export function TaskDots({ task, open, inline = false, cell = false }: { task: Task; open: (task: Task, where: Where) => void; inline?: boolean; cell?: boolean }): ReactNode {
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
      className={inline ? `${ROUND} ${INLINE}` : cell ? ROUND : CARD}
    >
      <Icon as={MoreHorizontal} size={16} />
    </button>
  );
}
