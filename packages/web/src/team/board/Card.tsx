import { useAllowed } from "../processes/hooks";
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, Check, Copy, Hourglass, MoreHorizontal, Trash2, UserRound } from "lucide-react";
import { memo, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Badge, Dropdown, FIELD, Icon, IconButton, Menu, menuRow, MENU_HEADING, Spinner } from "../../ui/bits";
import { WorkingMark } from "../../ui/Mark";
import { AgentAvatar, DueDate, LabelChip, PersonAvatar, PriorityMark, PRIORITY_NAME, ProgressRing, StatusMark, taskKey } from "../parts";
import { labelsOf } from "../ties";
import { CardPulls } from "../git/Marks";
import type { PullPair } from "../git/types";
import { nameOf, useLooks } from "../views/context";
import { isActive, type Priority, type Task, type TaskStatus } from "../types";
import { WakeMark } from "../squads/marks";
import { assigneeItems, assigneeOf, SquadMark } from "./Assign";

export type Step = "up" | "down" | "top" | "bottom";

/** What a card does, one object for the whole layout; the card says which task it is about. */
export interface CardCalls {
  open(event: MouseEvent, task: Task): void;
  down?(event: PointerEvent<HTMLElement>, task: Task): void;
  key(event: KeyboardEvent<HTMLButtonElement>, task: Task): void;
  assign(task: Task, value: string): void;
  to(task: Task, status: TaskStatus): void;
  step(task: Task, way: Step): void;
  set(task: Task, patch: { priority?: Priority; startOn?: string | null; dueOn?: string | null }): void;
  remove(task: Task): void;
}

const STEPS: readonly (readonly [Step, string, typeof ArrowUp])[] = [
  ["up", "Move up", ArrowUp], ["down", "Move down", ArrowDown], ["top", "Move to the top", ArrowUpToLine], ["bottom", "Move to the bottom", ArrowDownToLine],
];

interface CardProps {
  task: Task;
  description: boolean;
  /** Where the view shows them on the card. */
  pulls?: readonly PullPair[] | undefined;
  lifted?: boolean;
  /** Picked up by the keyboard. */
  chosen?: boolean;
  /** Absent while nothing is being selected. */
  selected?: boolean;
  fresh?: boolean;
  /** The key of what it duplicates, where that is seen. */
  original?: string | null;
  /** Absent on the card being carried. */
  calls?: CardCalls;
  /** May be given to somebody and moved: absent for a reader and while selecting. */
  writes?: boolean;
  /** The column's order is the board's own to change. */
  ordered?: boolean;
  removable?: boolean;
}

export const Card = memo(function Card({ task, description, pulls, lifted = false, chosen = false, selected, fresh = false, original = null, calls, writes = false, ordered = false, removable = false }: CardProps): ReactNode {
  const looks = useLooks();
  const agentId = isActive(task.run) ? task.run?.agentId : task.agentId;
  const agent = agentId == null ? undefined : looks.agents.get(agentId);
  const person = isActive(task.run) || task.personId === null ? null : nameOf(looks.members.get(task.personId));
  const queued = task.run?.status === "queued" || task.run?.status === "claimed" || task.run?.status === "waiting_folder";
  const running = task.run?.status === "running";
  const labels = labelsOf(task, looks.labels);
  const squad = task.squadId == null ? undefined : looks.squads.get(task.squadId);
  const project = task.projectId === null ? undefined : looks.projects.get(task.projectId);
  const face = person !== null ? <PersonAvatar name={person} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} dim={queued} /> : null;

  return (
    <article
      data-card={task.id}
      onContextMenu={
        !writes || calls === undefined
          ? undefined
          : (event) => {
              event.preventDefault();
              const actions = event.currentTarget.querySelector<HTMLButtonElement>('[aria-label^="Actions for"]');
              if (actions?.getAttribute("aria-expanded") !== "true") actions?.click();
            }
      }
      onPointerDown={calls?.down === undefined ? undefined : (event) => calls.down!(event, task)}
      className={`group relative shrink-0 rounded-lg border bg-surface p-3 shadow-sm select-none [-webkit-touch-callout:none] ${
        chosen || selected === true ? "border-brand ring-2 ring-brand/35" : "border-edge hover:border-edge-strong"
      } ${lifted ? "opacity-40" : ""}`}
    >
      {calls !== undefined && (
        <button type="button" data-open onClick={(event) => calls.open(event, task)} onKeyDown={(event) => calls.key(event, task)} aria-pressed={selected} aria-label={`${taskKey(task)} ${task.title}`} className="absolute inset-0 rounded-lg" />
      )}
      <div className="flex min-h-4 items-center gap-1.5">
        {selected !== undefined && (
          <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded border ${selected ? "border-brand bg-brand text-surface" : "border-edge-strong"}`}>
            {selected && <Icon as={Check} size={12} />}
          </span>
        )}
        <span className="text-2xs text-faint tabular-nums">{taskKey(task)}</span>
        {fresh && (
          <span title="New activity" className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand">
            <span className="sr-only">New activity</span>
          </span>
        )}
        <PriorityMark priority={task.priority} />
        <WakeMark wakeup={task.wakeup} />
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
        {writes && calls !== undefined && (
          <span className="relative -my-1 -mr-1 flex" onPointerDown={(event) => event.stopPropagation()}>
            <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`Actions for ${taskKey(task)}`} size="sm" expanded={open} onClick={toggle} />}>
              {(close) => <MoveMenu task={task} calls={calls} ordered={ordered} removable={removable} close={close} />}
            </Menu>
          </span>
        )}
      </div>
      <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere">{task.title}</p>
      {description && task.description !== "" && <p className="mt-1 line-clamp-2 text-xs text-muted">{task.description}</p>}
      {pulls !== undefined && <CardPulls pulls={pulls} />}
      {task.duplicateOf !== null && (
        <p className="mt-1 flex min-w-0 items-center gap-1 text-2xs text-muted">
          <Icon as={Copy} size={11} />
          <span className="truncate">{original === null ? "Duplicate" : `Duplicate of ${original}`}</span>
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
        {!writes || calls === undefined ? (
          <>
            {face}
            {squad !== undefined && <span className="truncate text-xs text-muted">{squad.name}</span>}
          </>
        ) : (
          <span className="relative flex min-w-0 items-center" onPointerDown={(event) => event.stopPropagation()}>
            <Dropdown
              variant="chip"
              label="Assignee"
              items={assigneeItems(looks.agentList, looks.memberList, true, true, looks.squadList)}
              value={assigneeOf(task)}
              onChange={(value) => calls.assign(task, value)}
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
                    {squad !== undefined && <SquadMark size={13} />}
                    <span className="truncate text-fg" title={squad === undefined ? undefined : `${squad.name}, led by ${looks.agents.get(squad.leaderId)?.name ?? "an agent"}`}>
                      {person ?? squad?.name ?? agent?.name}
                    </span>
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
});

function MoveMenu({ task, calls, ordered, removable, close }: { task: Task; calls: CardCalls; ordered: boolean; removable: boolean; close: () => void }): ReactNode {
  const statuses = useAllowed(task.projectId);
  const act = (work: () => void) => (): void => {
    close();
    work();
  };
  const row = `${menuRow("center")} hover:bg-raised`;
  return (
    <>
      {ordered &&
        STEPS.map(([way, words, icon]) => (
          <button key={way} type="button" role="menuitem" className={row} onClick={act(() => calls.step(task, way))}>
            <Icon as={icon} size={14} />
            {words}
          </button>
        ))}
      <p className={MENU_HEADING}>Move to</p>
      {statuses.filter((one) => one.key !== task.status).map(({ key: status, name }) => (
        <button key={status} type="button" role="menuitem" className={row} onClick={act(() => calls.to(task, status))}>
          <span aria-hidden="true" className="flex">
            <StatusMark status={status} />
          </span>
          {name}
        </button>
      ))}
      <p className={MENU_HEADING}>Priority</p>
      {(Object.keys(PRIORITY_NAME) as Priority[]).filter((one) => one !== task.priority).map((priority) => (
        <button key={priority} type="button" role="menuitem" className={row} onClick={act(() => calls.set(task, { priority }))}>
          <PriorityMark priority={priority} />
          {PRIORITY_NAME[priority]}
        </button>
      ))}
      <p className={MENU_HEADING}>Dates</p>
      {(["startOn", "dueOn"] as const).map((key) => (
        <label key={key} className="flex items-center gap-2 px-2 py-1 text-xs text-muted">
          <span className="w-8 shrink-0">{key === "startOn" ? "Start" : "Due"}</span>
          <input type="date" aria-label={key === "startOn" ? "Start date" : "Due date"} value={task[key] ?? ""} onChange={(event) => calls.set(task, { [key]: event.target.value === "" ? null : event.target.value })} className={`${FIELD} min-w-0 flex-1`} />
        </label>
      ))}
      {removable && (
        <button type="button" role="menuitem" className={`${row} text-danger`} onClick={act(() => calls.remove(task))}>
          <Icon as={Trash2} size={14} />
          Delete task…
        </button>
      )}
    </>
  );
}
