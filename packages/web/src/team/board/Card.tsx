import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, Copy, Hourglass, MoreHorizontal, Trash2, UserRound } from "lucide-react";
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { Badge, Dropdown, Icon, IconButton, Menu, menuRow, MENU_HEADING, Spinner } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { useApp } from "../context";
import { AgentAvatar, DueDate, LabelChip, PersonAvatar, PriorityMark, ProgressRing, STATUS_NAME, StatusMark, taskKey } from "../parts";
import { labelsOf } from "../ties";
import { isActive, type Task, type TaskStatus } from "../types";
import { assigneeItems, assigneeOf, personName } from "./Assign";

export type Step = "up" | "down" | "top" | "bottom";

/** What a card's menu does, the same moves a drag makes. */
export interface CardActions {
  columns: readonly TaskStatus[];
  to(status: TaskStatus): void;
  /** Absent where the order is not the board's own to change. */
  step?: (way: Step) => void;
  remove?: () => void;
}

const STEPS: readonly (readonly [Step, string, typeof ArrowUp])[] = [
  ["up", "Move up", ArrowUp], ["down", "Move down", ArrowDown], ["top", "Move to the top", ArrowUpToLine], ["bottom", "Move to the bottom", ArrowDownToLine],
];

export function Card({
  task,
  description,
  lifted = false,
  chosen = false,
  onOpen,
  onPointerDown,
  onKeyDown,
  onAssign,
  actions,
  selected,
}: {
  task: Task;
  description: boolean;
  lifted?: boolean;
  /** Picked up by the keyboard. */
  chosen?: boolean;
  onOpen?: (event: MouseEvent) => void;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onAssign?: (value: string) => void;
  actions?: CardActions;
  /** Absent while nothing is being selected. */
  selected?: boolean;
}): ReactNode {
  const { state } = useApp();
  const agent = state.agents.find((one) => one.id === (isActive(task.run) ? task.run?.agentId : task.agentId));
  const person = isActive(task.run) ? null : personName(state.members, task.personId);
  const queued = task.run?.status === "queued" || task.run?.status === "claimed" || task.run?.status === "waiting_folder";
  const running = task.run?.status === "running";
  const labels = labelsOf(task, state.labels);
  const original = task.duplicateOf === null ? undefined : state.tasks.find((one) => one.id === task.duplicateOf);
  const project = state.projects.find((one) => one.id === task.projectId);
  const face = person !== null ? <PersonAvatar name={person} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} dim={queued} /> : null;

  return (
    <article
      data-card={task.id}
      onPointerDown={onPointerDown}
      className={`group relative shrink-0 rounded-lg border bg-surface p-3 shadow-sm select-none [-webkit-touch-callout:none] ${
        chosen || selected === true ? "border-brand ring-2 ring-brand/35" : "border-edge hover:border-edge-strong"
      } ${lifted ? "opacity-40" : ""}`}
    >
      {onOpen !== undefined && (
        <button type="button" data-open onClick={onOpen} onKeyDown={onKeyDown} aria-pressed={selected} aria-label={`${taskKey(task)} ${task.title}`} className="absolute inset-0 rounded-lg" />
      )}
      <div className="flex min-h-4 items-center gap-1.5">
        {selected !== undefined && (
          <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded border ${selected ? "border-brand bg-brand text-surface" : "border-edge-strong"}`}>
            {selected && <Icon as={Check} size={12} />}
          </span>
        )}
        <span className="text-2xs text-faint tabular-nums">{taskKey(task)}</span>
        {state.marks.has(task.id) && (
          <span title="New activity" className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand">
            <span className="sr-only">New activity</span>
          </span>
        )}
        <PriorityMark priority={task.priority} />
        {task.waiting && (
          <span className="inline-flex items-center gap-1 text-2xs text-muted" title="Waiting for other tasks">
            <Icon as={Hourglass} size={11} />
            Waiting
          </span>
        )}
        <span className="flex-1" />
        {running && (
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-brand">
            <WorkingMark />
            {task.run?.cancelling ? "Stopping" : "Working"}
          </span>
        )}
        {queued && (
          <span className="inline-flex items-center gap-1.5 text-2xs text-muted">
            <Spinner />
            {task.run?.status === "waiting_folder" ? "Waiting for folder" : "Queued"}
          </span>
        )}
        {task.run?.status === "failed" && <span className="text-2xs font-medium text-danger">Run failed</span>}
        {actions !== undefined && (
          <span className="relative -my-1 -mr-1 flex" onPointerDown={(event) => event.stopPropagation()}>
            <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`Actions for ${taskKey(task)}`} size="sm" expanded={open} onClick={toggle} />}>
              {(close) => <MoveMenu task={task} actions={actions} close={close} />}
            </Menu>
          </span>
        )}
      </div>
      <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere">{task.title}</p>
      {description && task.description !== "" && <p className="mt-1 line-clamp-2 text-xs text-muted">{task.description}</p>}
      {task.duplicateOf !== null && (
        <p className="mt-1 flex min-w-0 items-center gap-1 text-2xs text-muted">
          <Icon as={Copy} size={11} />
          <span className="truncate">{original === undefined ? "Duplicate" : `Duplicate of ${taskKey(original)}`}</span>
        </p>
      )}
      {(project !== undefined || labels.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {project !== undefined && <Badge tone="strong">{project.name}</Badge>}
          {labels.slice(0, 2).map((label) => (
            <LabelChip key={label.id} label={label} />
          ))}
          {labels.length > 2 && <Badge>+{labels.length - 2}</Badge>}
        </div>
      )}
      <div className="mt-2 flex min-h-6 items-center gap-2">
        {onAssign === undefined ? (
          face
        ) : (
          <span className="relative flex min-w-0 items-center" onPointerDown={(event) => event.stopPropagation()}>
            <Dropdown
              variant="chip"
              label="Assignee"
              items={assigneeItems(state.agents, state.members)}
              value={assigneeOf(task)}
              onChange={onAssign}
              className="-ml-2"
              trigger={
                face === null ? (
                  <>
                    <Icon as={UserRound} size={14} />
                    Assign
                  </>
                ) : (
                  <>
                    {face}
                    <span className="truncate text-fg">{person ?? agent?.name}</span>
                  </>
                )
              }
            />
          </span>
        )}
        <span className="flex-1" />
        <DueDate task={task} now={Date.now()} />
        {task.children.total > 0 && <ProgressRing done={task.children.closed} total={task.children.total} />}
      </div>
    </article>
  );
}

function MoveMenu({ task, actions, close }: { task: Task; actions: CardActions; close: () => void }): ReactNode {
  const act = (work: () => void) => (): void => {
    close();
    work();
  };
  const row = `${menuRow("center")} hover:bg-raised`;
  return (
    <>
      {actions.step !== undefined &&
        STEPS.map(([way, words, icon]) => (
          <button key={way} type="button" role="menuitem" className={row} onClick={act(() => actions.step!(way))}>
            <Icon as={icon} size={14} />
            {words}
          </button>
        ))}
      <p className={MENU_HEADING}>Move to</p>
      {actions.columns
        .filter((status) => status !== task.status)
        .map((status) => (
          <button key={status} type="button" role="menuitem" className={row} onClick={act(() => actions.to(status))}>
            <span aria-hidden="true" className="flex">
              <StatusMark status={status} />
            </span>
            {STATUS_NAME[status]}
          </button>
        ))}
      {actions.remove !== undefined && (
        <button type="button" role="menuitem" className={`${row} text-danger`} onClick={act(actions.remove)}>
          <Icon as={Trash2} size={14} />
          Delete task…
        </button>
      )}
    </>
  );
}
