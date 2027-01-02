import { peopleOf } from "@reemoat/protocol";
import { keysOf, matches, pressOf } from "../shortcuts";
import { ChooseBox, Dot, GroupGround, GroupLabel, PressSign } from "@reemoat/ui";
import { ChevronRight, Plus } from "lucide-react";
import { memo, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Dropdown, Icon, IconButton } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { LAYER } from "../../ui/overlay";
import { useCardDrag } from "../board/drag";
import { PeopleFaces, SquadMark } from "../board/Assign";
import { menuClick, menuKey, TaskDots, useTaskMenu, type Picked, type Where } from "../board/TaskMenu";
import { useChanges } from "../board/changes";
import { RenameTitle, useRenaming } from "../board/renaming";
import type { LayoutProps } from "../board/Board";
import { WakeMark } from "../squads/marks";
import { AwaitSign } from "../comments/AwaitSign";
import { pageOf } from "../board/view";
import { useApp } from "../context";
import { useAllowed } from "../processes/hooks";
import { AgentAvatar, DueDate, LabelChip, PriorityMark, StatusMark, taskKey, useStatusItems } from "../parts";
import { labelsOf } from "../ties";
import type { Task, TaskStatus } from "../types";
import { useLooks, useStable } from "./context";
import { FIRST_DRAW, GroupMark, groupName, newIn, useSettled } from "./groups";
import { useMove } from "./move";
import { openTask } from "./open";
import { ProjectName } from "../projects/ProjectName";

interface RowCalls {
  open(event: MouseEvent, task: Task): void;
  down(event: PointerEvent<HTMLElement>, task: Task): void;
  key(event: KeyboardEvent<HTMLButtonElement>, task: Task): void;
  status(task: Task, status: TaskStatus): void;
  menu(task: Task, where: Where): void;
  pick(task: Task, what: Picked, at: HTMLElement): void;
  choose(task: Task, extend: boolean): void;
}

const Row = memo(function Row({ task, selected, fresh, writes, calls }: { task: Task; selected: boolean | undefined; fresh: boolean; writes: boolean; calls?: RowCalls }): ReactNode {
  const looks = useLooks();
  const agent = task.agentId === null ? undefined : looks.agents.get(task.agentId);
  const people = peopleOf(task);
  const project = task.projectId === null ? undefined : looks.projects.get(task.projectId);
  const labels = labelsOf(task, looks.labels);
  const squad = task.squadId == null ? undefined : looks.squads.get(task.squadId);
  const statusItems = useStatusItems(useAllowed(task.projectId), task.projectId);
  const renaming = useRenaming(task.id);
  const pressed = (what: Picked, words: string, sign: ReactNode): ReactNode =>
    !writes || calls === undefined || selected !== undefined ? sign : <PressSign label={`${words} of ${taskKey(task)}`} onPress={(at) => calls.pick(task, what, at)}>{sign}</PressSign>;
  const face = people.length > 0 ? <PeopleFaces ids={people} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} /> : null;
  return (
    <div
      data-card={task.id}
      data-rename-home=""
      onPointerDown={calls === undefined ? undefined : (event) => calls.down(event, task)}
      onContextMenu={calls === undefined ? undefined : (event) => menuClick(event, (at) => calls.menu(task, { at }))}
      className={`group/row relative flex min-h-11 items-center gap-2 border-b border-edge px-bar-5 select-none [content-visibility:auto] [contain-intrinsic-size:auto_2.75rem] sm:min-h-9 ${
        selected === true ? "bg-brand-soft" : "bg-page hover:wash-hover"
      }`}
    >
      {writes && calls !== undefined && <ChooseBox label={`Choose ${taskKey(task)}`} checked={selected === true} choosing={selected !== undefined} onPress={(event) => calls.choose(task, event.shiftKey)} />}
      <span className="flex w-4 shrink-0 justify-center">{task.priority === "none" ? <PriorityMark priority={task.priority} /> : pressed("priority", "Priority", <PriorityMark priority={task.priority} />)}</span>
      {writes && calls !== undefined ? (
        <span className="relative z-1 flex shrink-0" inert={selected !== undefined} onPointerDown={(event) => event.stopPropagation()}>
          <Dropdown<TaskStatus>
            variant="chip"
            label={`Status of ${taskKey(task)}`}
            items={statusItems}
            value={task.status}
            onChange={(status) => calls.status(task, status)}
            trigger={<StatusMark status={task.status} />}
          />
        </span>
      ) : (
        <StatusMark status={task.status} />
      )}
      <span className="hidden w-20 shrink-0 truncate text-2xs text-faint tabular-nums sm:block">{taskKey(task)}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">
        {renaming ? (
          <span className="relative z-1 min-w-0 flex-1 text-sm"><RenameTitle task={task} /></span>
        ) : (
          <button
            type="button"
            data-open
            onClick={(event) => calls?.open(event, task)}
            onKeyDown={(event) => { const anchor = { current: event.currentTarget }; if (calls === undefined || !menuKey(event, () => calls.menu(task, { anchor }))) calls?.key(event, task); }}
            aria-pressed={selected}
            aria-label={`${taskKey(task)} ${task.title}`}
            className="min-w-0 truncate text-left text-sm after:absolute after:inset-0"
          >
            {task.title}
          </button>
        )}
        {task.run?.status === "running" && <WorkingMark />}
        <WakeMark wakeup={task.wakeup} />
        <AwaitSign task={task} />
      </span>
      {squad !== undefined && (
        <span className="hidden max-w-32 shrink-0 items-center gap-1 text-2xs text-muted sm:flex" title={`${squad.name}, led by ${looks.agents.get(squad.leaderId)?.name ?? "an agent"}`}>
          <SquadMark size={12} />
          <span className="truncate">{squad.name}</span>
        </span>
      )}
      <span className="hidden min-w-0 items-center gap-1 md:flex">
        {project !== undefined && pressed("project", "Project", <span className="min-w-0 text-2xs font-semibold text-muted"><ProjectName project={project} size={12} /></span>)}
        {labels.length > 0 &&
          pressed("labels", "Labels", (
            <span className="flex min-w-0 items-center gap-1">
              {labels.slice(0, 2).map((label) => (
                <LabelChip key={label.id} label={label} />
              ))}
            </span>
          ))}
      </span>
      {task.dueOn !== null && pressed("due", "Due date", <DueDate task={task} now={Date.now()} />)}
      <span className="flex min-w-6 shrink-0 justify-center">{face !== null && pressed("assignee", "Assignee", face)}</span>
      {fresh && <span title="New activity" className="shrink-0"><Dot tone="mark" size={6} /></span>}
      {calls !== undefined && selected === undefined && <TaskDots task={task} open={calls.menu} inline />}
    </div>
  );
});

export function List({ groups, definition, selection, writes, preset }: LayoutProps): ReactNode {
  const { ui, state } = useApp();
  const looks = useLooks();
  const scroller = useRef<HTMLDivElement | null>(null);
  const settled = useSettled();
  const [shut, setShut] = useState<readonly string[]>([]);
  const [more, setMore] = useState<Readonly<Record<string, number>>>({});
  const group = definition.group;
  const changes = useChanges();
  const move = useMove(groups, definition, changes);
  const drag = useCardDrag(scroller, move);
  const limitOf = (key: string): number => (settled ? (more[key] ?? pageOf(key)) : FIRST_DRAW);
  const drawn = groups.filter((one) => !shut.includes(one.key)).flatMap((one) => one.tasks.slice(0, limitOf(one.key)));
  selection.order.current = () => drawn.map((task) => task.id);
  const selected = selection.chosen;
  const carried = useMemo(() => state.tasks.find((task) => task.id === drag.carried?.id), [state.tasks, drag.carried?.id]);
  const menu = useTaskMenu({ writes, selection, changes });
  const calls = useStable<RowCalls>({
    open: (event, task) => {
      if (drag.swallowed()) return;
      if (writes && event.shiftKey && selected !== null) selection.extend(task.id);
      else if (writes && (selected !== null || event.metaKey || event.ctrlKey)) selection.toggle(task.id);
      else openTask(task.id, event.shiftKey);
    },
    down: (event, task) => {
      if (!writes || selected !== null || group === "none" || event.shiftKey || event.metaKey || event.ctrlKey) return;
      const from = event.currentTarget.closest<HTMLElement>("[data-column]")?.dataset["column"];
      if (from !== undefined) drag.start(event, task.id, from);
    },
    key: (event, task) => {
      if (writes && pressOf(event.nativeEvent) === keysOf("selectAll")) {
        event.preventDefault();
        return selection.add(selection.order.current());
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const rows = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-card] [data-open]") ?? [])];
      const at = rows.indexOf(event.currentTarget);
      const by = event.key === "ArrowDown" || matches("next", event.nativeEvent) ? 1 : event.key === "ArrowUp" || matches("prev", event.nativeEvent) ? -1 : 0;
      const row = by === 0 ? undefined : rows[at + by];
      const next = by === 0 ? null : row?.closest<HTMLElement>("[data-card]")?.dataset["card"];
      if (matches("select", event.nativeEvent) && writes) selection.toggle(task.id);
      else if (next !== null) {
        if (next !== undefined && writes && event.shiftKey) selection.extend(next, task.id);
        row?.focus();
      } else return;
      event.preventDefault();
    },
    status: (task, status) => {
      if (status !== task.status) changes.change(task, { status });
    },
    menu: (task, where) => menu.open(task, where),
    pick: (task, what, at) => {
      if (!drag.swallowed()) menu.pick(task, what, at);
    },
    choose: (task, extend) => (extend && selected !== null ? selection.extend(task.id) : selection.toggle(task.id)),
  });

  return (
    <div ref={drag.scrollerRef} data-pulls="" className="relative min-h-0 flex-1 overflow-y-auto">
      {groups.map((section) => {
        const key = section.key;
        const open = !shut.includes(key);
        const limit = limitOf(key);
        const name = groupName(group, key, looks);
        const none = section.tasks.length === 0;
        const over = drag.carried?.over === key && drag.carried.from !== key;
        return (
          <section key={key} data-column={key} aria-label={name} className={over ? "bg-brand-soft ring-2 ring-live ring-inset" : ""}>
            {group !== "none" && (
              <h2 aria-label={none ? `${name}, 0 tasks` : undefined} className={`sticky top-0 z-20 flex h-9 items-center gap-2 border-b border-edge px-bar-5 ${none && over ? "" : "bg-page"}`}>
                <GroupGround on={!none} />
                <span className="relative flex h-full min-w-0 flex-1 items-center gap-2">
                  <Icon as={ChevronRight} size={13} className={`text-faint transition-[opacity,transform] duration-150 ${open ? "rotate-90" : ""} ${none ? "opacity-0" : ""}`} />
                  <GroupLabel mark={<GroupMark group={group} id={key} looks={looks} />} name={name} count={section.tasks.length} dim={none && !over} />
                  {!none && <button type="button" aria-expanded={open} aria-label={`${name} ${section.tasks.length}`} onClick={() => setShut(open ? [...shut, key] : shut.filter((one) => one !== key))} className="tap absolute inset-0" />}
                </span>
                {writes && <IconButton icon={Plus} label={`New task in ${name}`} size="sm" onClick={() => ui.newTask(newIn(group, key, looks, preset))} />}
              </h2>
            )}
            {open && section.tasks.slice(0, limit).map((task) => <Row key={task.id} task={task} selected={selected?.has(task.id)} fresh={state.marks.has(task.id)} writes={writes} calls={calls} />)}
            {open && settled && section.tasks.length > limit && (
              <Button size="sm" tone="ghost" onClick={() => setMore({ ...more, [key]: limit + pageOf(key) })}>
                Show more ({section.tasks.length - limit})
              </Button>
            )}
          </section>
        );
      })}
      {menu.node}
      {changes.node}
      {drag.carried !== null && carried !== undefined && (
        <div ref={drag.ghost} aria-hidden="true" className={`pointer-events-none fixed top-0 left-0 rounded-md border border-live shadow-lg ${LAYER.overlay}`} style={{ width: drag.carried.width }}>
          <Row task={carried} selected={undefined} fresh={false} writes={false} />
        </div>
      )}
    </div>
  );
}
