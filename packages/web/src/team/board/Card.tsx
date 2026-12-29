import { ProjectIcon } from "../projects/ProjectIcon";
import { CardFacts, Dot, Stack, tapPad } from "@reemoat/ui";
import { Check, Copy, Hourglass, UserRoundPlus } from "lucide-react";
import { memo, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Badge, Icon, Spinner } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { WorkingMark } from "../../ui/Mark";
import { AgentAvatar, DueDate, LabelChip, PersonAvatar, PriorityMark, ProgressRing, taskKey } from "../parts";
import { labelsOf } from "../ties";
import { CardPulls } from "../git/Marks";
import type { PullPair } from "../git/types";
import { nameOf, useLooks } from "../views/context";
import { isActive, type Task } from "../types";
import { today as todayIn } from "../prefs";
import { ValueMark } from "../properties/marks";
import { valueWords } from "../properties/model";
import { WakeMark } from "../squads/marks";
import { assigneeItems, assigneeOf } from "./Assign";
import { menuClick, menuKey, TaskDots, type Where } from "./TaskMenu";

/** What a card does, one object for the whole layout; the card says which task it is about. */
export interface CardCalls {
  open(event: MouseEvent, task: Task): void;
  down?(event: PointerEvent<HTMLElement>, task: Task): void;
  key(event: KeyboardEvent<HTMLButtonElement>, task: Task): void;
  assign(task: Task, value: string): void;
  menu(task: Task, where: Where): void;
}

interface CardProps {
  task: Task;
  /** Every pull request of the task, shown whenever there is one. */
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
}

export const Card = memo(function Card({ task, pulls, lifted = false, chosen = false, selected, fresh = false, original = null, calls, writes = false }: CardProps): ReactNode {
  const looks = useLooks();
  const agentId = isActive(task.run) ? task.run?.agentId : task.agentId;
  const agent = agentId == null ? undefined : looks.agents.get(agentId);
  const person = isActive(task.run) || task.personId === null ? null : nameOf(looks.members.get(task.personId));
  const queued = task.run?.status === "queued" || task.run?.status === "claimed" || task.run?.status === "waiting_folder";
  const running = task.run?.status === "running";
  const labels = labelsOf(task, looks.labels);
  const squad = task.squadId == null ? undefined : looks.squads.get(task.squadId);
  const project = task.projectId === null || looks.unnamed === true || looks.unnamed === task.projectId ? undefined : looks.projects.get(task.projectId);
  const face = person !== null ? <PersonAvatar name={person} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} dim={queued} /> : null;

  return (
    <article
      data-card={task.id}
      onContextMenu={calls === undefined ? undefined : (event) => menuClick(event, (at) => calls.menu(task, { at }))}
      onPointerDown={calls?.down === undefined ? undefined : (event) => calls.down!(event, task)}
      className={`group/row group relative shrink-0 rounded-lg bg-surface p-3 select-none [-webkit-touch-callout:none] ${
        chosen || selected === true ? "ring-2 ring-live" : ""
      } ${lifted ? "opacity-40" : ""}`}
    >
      {calls !== undefined && (
        <button type="button" data-open onClick={(event) => calls.open(event, task)} onKeyDown={(event) => { const anchor = { current: event.currentTarget }; if (!menuKey(event, () => calls.menu(task, { anchor }))) calls.key(event, task); }} aria-pressed={selected} aria-label={`${taskKey(task)} ${task.title}`} className="absolute inset-0 rounded-lg" />
      )}
      <div className="flex h-5 items-center gap-2">
        {selected !== undefined && (
          <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded border ${selected ? "border-brand bg-brand text-surface" : "border-edge-strong"}`}>
            {selected && <Icon as={Check} size={12} />}
          </span>
        )}
        <span className="shrink-0 text-2xs whitespace-nowrap text-faint tabular-nums">{taskKey(task)}</span>
        <PriorityMark priority={task.priority} />
        <WakeMark wakeup={task.wakeup} />
        {task.waiting && (
          <span className="inline-flex shrink-0 items-center gap-1 text-2xs whitespace-nowrap text-muted" title="Waiting for other tasks">
            <Icon as={Hourglass} size={11} />
            Waiting
          </span>
        )}
        <span className="min-w-0 flex-1" />
        {running && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs font-medium whitespace-nowrap transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:group-hover/row:opacity-100 [@media(pointer:coarse)]:group-focus-within/row:opacity-100">
            <span className="text-live-ink"><WorkingMark /></span>
            {task.run?.cancelling ? "Stopping" : "Working"}
          </span>
        )}
        {queued && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-2xs whitespace-nowrap text-muted transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:group-hover/row:opacity-100 [@media(pointer:coarse)]:group-focus-within/row:opacity-100">
            <Spinner />
            {task.run?.status === "waiting_folder" ? "Waiting for folder" : "Queued"}
          </span>
        )}
        {task.run?.status === "failed" && <span className="shrink-0 text-2xs font-medium whitespace-nowrap text-danger transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:group-hover/row:opacity-100 [@media(pointer:coarse)]:group-focus-within/row:opacity-100">Run failed</span>}
        {fresh && (
          <span title="New activity" className="shrink-0">
            <Dot tone="mark" size={6} />
            <span className="sr-only">New activity</span>
          </span>
        )}
        {calls !== undefined && selected === undefined && (
          <span className="relative -ml-2 h-5 w-0 shrink-0 [@media(pointer:coarse)]:ml-0 [@media(pointer:coarse)]:w-8">
            <span className="absolute top-1/2 right-0 flex -translate-y-1/2">
              <TaskDots task={task} open={calls.menu} />
            </span>
          </span>
        )}
      </div>
      <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere">{task.title}</p>
      {pulls !== undefined && <CardPulls pulls={pulls} />}
      {task.duplicateOf !== null && (
        <p className="mt-1 flex min-w-0 items-center gap-1 text-2xs text-muted">
          <Icon as={Copy} size={11} />
          <span className="truncate">{original === null ? "Duplicate" : `Duplicate of ${original}`}</span>
        </p>
      )}
      <div className="mt-2">
        <Stack gap="xs">
          {(project !== undefined || labels.length > 0) && (
            <div className="flex h-5 min-w-0 items-center gap-2 overflow-hidden">
              {project !== undefined && <span className="flex min-w-0 shrink items-center gap-1 text-2xs leading-tight font-semibold text-muted"><ProjectIcon project={project} size={12} /><span className="truncate">{project.name}</span></span>}
              {labels.slice(0, 2).map((label) => (
                <LabelChip key={label.id} label={label} />
              ))}
              {labels.length > 2 && <Badge>+{labels.length - 2}</Badge>}
            </div>
          )}
          <CardValues task={task} />
          <div className="flex min-h-7 items-center gap-2">
            {!writes || calls === undefined ? (
              <>
                {face}
                {squad !== undefined && <span className="min-w-0 flex-1 truncate text-xs text-muted">{squad.name}</span>}
              </>
            ) : (
              <span className="relative flex min-w-0 shrink items-center" onPointerDown={(event) => event.stopPropagation()}>
                <QuietPick
                  label="Assignee"
                  search
                  items={assigneeItems(looks.agentList, looks.memberList, true, true, looks.squadList)}
                  value={assigneeOf(task)}
                  onChange={(value) => calls.assign(task, value)}
                  title={face === null ? "Assign" : undefined}
                  className={`-mx-1! min-h-7! px-1! relative! ${tapPad(24)}`}
                  trigger={
                    face === null ? (
                      <span className="inline-flex size-6 items-center justify-center rounded-full border border-dashed border-edge-strong text-muted">
                        <Icon as={UserRoundPlus} size={14} />
                      </span>
                    ) : (
                      <>
                        {face}
                                            <span className="truncate text-xs" title={squad === undefined ? undefined : `${squad.name}, led by ${looks.agents.get(squad.leaderId)?.name ?? "an agent"}`}>
                          {person ?? squad?.name ?? agent?.name}
                        </span>
                      </>
                    )
                  }
                />
              </span>
            )}
            <span className="min-w-0 flex-1" />
            <DueDate task={task} now={Date.now()} />
            {task.children.total > 0 && <ProgressRing done={task.children.closed} total={task.children.total} />}
          </div>
        </Stack>
      </div>
    </article>
  );
});

/** The properties the view shows on its cards, those the task has. */
function CardValues({ task }: { task: Task }): ReactNode {
  const looks = useLooks();
  const set = looks.cardFields.flatMap((property) => (task.properties?.[property.id] === undefined ? [] : [{ property, value: task.properties[property.id]! }]));
  if (set.length === 0) return null;
  const members = [...looks.memberList];
  const today = todayIn();
  return (
    <CardFacts
      items={set.map(({ property, value }) => {
        const words = property.type === "checkbox" ? (value === true ? property.name : `Not ${property.name}`) : valueWords(property, value, members, today);
        return { key: property.id, mark: <ValueMark property={property} value={value} members={members} size={12} />, words, title: `${property.name}: ${words}` };
      })}
    />
  );
}
