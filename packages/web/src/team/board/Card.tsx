import { ProjectIcon } from "../projects/ProjectIcon";
import { peopleOf } from "@reemoat/protocol";
import { CardFacts, Dot, OverTitle, SignRow, PressSign, Stack, tapPad, TieFold, TieFrom, TieLines, Unset } from "@reemoat/ui";
import { Check, Copy } from "lucide-react";
import { AwaitSign } from "../comments/AwaitSign";
import { memo, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Badge, Icon, Spinner } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import { WorkingMark } from "../../ui/Mark";
import { AgentAvatar, DueDate, LabelChip, PriorityMark, ProgressRing, taskKey } from "../parts";
import { labelsOf } from "../ties";
import { CardPulls } from "../git/Marks";
import type { PullPair } from "../git/types";
import { nameOf, useLooks } from "../views/context";
import { isActive, type Task } from "../types";
import { today as todayIn } from "../prefs";
import { ValueMark } from "../properties/marks";
import { valueWords } from "../properties/model";
import { WakeMark } from "../squads/marks";
import { assigneeItems, assigneeOf, PeopleFaces } from "./Assign";
import { menuClick, menuKey, TaskDots, type Picked, type Where } from "./TaskMenu";
import { RenameTitle, useRenaming } from "./renaming";
import { openTask } from "../views/open";

export interface CardCalls {
  open(event: MouseEvent, task: Task): void;
  down?(event: PointerEvent<HTMLElement>, task: Task): void;
  key(event: KeyboardEvent<HTMLButtonElement>, task: Task): void;
  assign(task: Task, value: string): void;
  menu(task: Task, where: Where): void;
  fold?(id: string): void;
  pick?(task: Task, what: Picked, at: HTMLElement): void;
}

interface CardProps {
  task: Task;
  pulls?: readonly PullPair[] | undefined;
  lifted?: boolean;
  chosen?: boolean;
  selected?: boolean;
  fresh?: boolean;
  original?: string | null;
  calls?: CardCalls;
  writes?: boolean;
  compact?: boolean;
  from?: Task | null;
  subs?: "open" | "folded" | null;
}

export const Card = memo(function Card({ task, pulls, lifted = false, chosen = false, selected, fresh = false, original = null, calls, writes = false, compact = false, from = null, subs = null }: CardProps): ReactNode {
  const looks = useLooks();
  const renaming = useRenaming(task.id);
  const pick = writes && calls?.pick !== undefined && selected === undefined ? (what: Picked) => (at: HTMLElement) => calls.pick!(task, what, at) : null;
  const pressed = (what: Picked, words: string, sign: ReactNode): ReactNode => (pick === null ? sign : <PressSign label={`${words} of ${taskKey(task)}`} onPress={pick(what)}>{sign}</PressSign>);
  const agentId = isActive(task.run) ? task.run?.agentId : task.agentId;
  const agent = agentId == null ? undefined : looks.agents.get(agentId);
  const people = isActive(task.run) ? [] : peopleOf(task);
  const person = people.length > 0 ? nameOf(looks.members.get(people[0]!)) : null;
  const queued = task.run?.status === "queued" || task.run?.status === "claimed" || task.run?.status === "waiting_folder";
  const running = task.run?.status === "running";
  const labels = labelsOf(task, looks.labels);
  const squad = task.squadId == null ? undefined : looks.squads.get(task.squadId);
  const project = task.projectId === null || looks.unnamed === true || looks.unnamed === task.projectId ? undefined : looks.projects.get(task.projectId);
  const face = people.length > 0 ? <PeopleFaces ids={people} size={20} /> : agent !== undefined ? <AgentAvatar agent={agent} size={20} dim={queued} /> : null;

  const who = !writes || calls === undefined ? (
    <>
      {face ?? (compact && <Unset label="Unassigned" />)}
      {!compact && squad !== undefined && <span className="min-w-0 truncate text-xs text-muted">{squad.name}</span>}
    </>
  ) : (
    <span className="relative flex min-w-0 shrink items-center" onPointerDown={(event) => event.stopPropagation()}>
      <QuietPick
        label="Assignee"
        search
        items={assigneeItems(looks.agentList, looks.memberList, true, true, looks.squadList)}
        value={assigneeOf(task)}
        onChange={(value) => calls.assign(task, value)}
        arrow={false}
        {...(face === null || compact ? { look: "face" as const, className: face === null && !compact ? "-mx-1 -left-[0.34375rem]" : "-mx-1" } : { className: `-mx-1! min-h-7! px-1! relative! ${tapPad(24)}` })}
        trigger={
          face === null ? (
            <Unset label="Unassigned" />
          ) : (
            <>
              {face}
              {!compact && (
                <span className="truncate text-xs" title={squad === undefined ? undefined : `${squad.name}, led by ${looks.agents.get(squad.leaderId)?.name ?? "an agent"}`}>
                  {person ?? squad?.name ?? agent?.name}
                </span>
              )}
            </>
          )
        }
      />
    </span>
  );
  const fold = subs === null ? null : <TieFold folded={subs === "folded"} closed={task.children.closed} total={task.children.total} onPress={calls?.fold === undefined ? undefined : () => calls.fold!(task.id)} />;
  const head = (
    <div className="flex h-5 items-center gap-2">
      {selected !== undefined && (
        <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded-box border ${selected ? "border-brand bg-brand text-on-brand" : "border-edge-strong"}`}>
          {selected && <Check size={12} strokeWidth={3} aria-hidden={true} />}
        </span>
      )}
      <span className="shrink-0 text-2xs whitespace-nowrap text-faint tabular-nums">{taskKey(task)}</span>
      {task.priority === "none" ? <PriorityMark priority={task.priority} /> : pressed("priority", "Priority", <PriorityMark priority={task.priority} />)}
      <WakeMark wakeup={task.wakeup} />
      <AwaitSign task={task} compact={compact} {...(!compact && { only: "other" as const })} />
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
          {task.run?.status === "waiting_folder" && !compact ? "Waiting for folder" : "Queued"}
        </span>
      )}
      {task.run?.status === "failed" && <span className="shrink-0 text-2xs font-medium whitespace-nowrap text-danger transition-opacity group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:group-hover/row:opacity-100 [@media(pointer:coarse)]:group-focus-within/row:opacity-100">Run failed</span>}
      {fresh && (
        <span title="New activity" className="shrink-0 transition-opacity group-has-[[data-dots][aria-expanded=true]]/row:opacity-0 group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:group-hover/row:opacity-100 [@media(pointer:coarse)]:group-focus-within/row:opacity-100">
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
  );

  return (
    <article
      data-card={task.id}
      data-rename-home=""
      onContextMenu={calls === undefined ? undefined : (event) => menuClick(event, (at) => calls.menu(task, { at }))}
      onPointerDown={calls?.down === undefined ? undefined : (event) => calls.down!(event, task)}
      className={`group/row group relative shrink-0 rounded-lg bg-surface px-2.5 pt-1 pb-1.5 select-none [-webkit-touch-callout:none] ${
        chosen || selected === true ? "ring-2 ring-live" : ""
      } ${lifted ? "opacity-40" : ""}`}
    >
      {calls !== undefined && (
        <button type="button" data-open onClick={(event) => calls.open(event, task)} onKeyDown={(event) => { const anchor = { current: event.currentTarget }; if (!menuKey(event, () => calls.menu(task, { anchor }))) calls.key(event, task); }} aria-pressed={selected} aria-label={`${taskKey(task)} ${task.title}`} className="absolute inset-0 rounded-lg" />
      )}
      {from !== null && <TieFrom words={`${taskKey(from)} ${from.title}`} onPress={calls === undefined ? undefined : () => openTask(from.id, false)} />}
      {compact ? (
        <TieLines head={head} title={renaming ? <span className="relative z-1 block"><RenameTitle task={task} /></span> : task.title} foot={fold} end={who} />
      ) : (
        <>
          {head}
          {renaming ? (
            <OverTitle title={task.title}><RenameTitle task={task} /></OverTitle>
          ) : (
            <p className="mt-1 line-clamp-3 text-sm font-medium wrap-anywhere">{task.title}</p>
          )}
          <div className="mt-1 flex min-w-0 empty:hidden">
            <AwaitSign task={task} only="mine" />
          </div>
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
                <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  {project !== undefined && pressed("project", "Project", <span className="flex max-w-full min-w-0 items-center gap-1 text-2xs leading-tight font-semibold text-muted"><ProjectIcon project={project} size={12} /><span className="truncate">{project.name}</span></span>)}
                  {labels.length > 0 &&
                    pressed("labels", "Labels", (
                      <SignRow>
                        {labels.slice(0, 2).map((label) => (
                          <LabelChip key={label.id} label={label} />
                        ))}
                        {labels.length > 2 && <Badge>+{labels.length - 2}</Badge>}
                      </SignRow>
                    ))}
                </div>
              )}
              <CardValues task={task} pick={pick} />
              <div className="flex min-h-7 items-center gap-2">
                {who}
                <span className="min-w-0 flex-1" />
                {task.dueOn !== null && pressed("due", "Due date", <DueDate task={task} now={Date.now()} />)}
                {fold === null ? task.children.total > 0 && <ProgressRing done={task.children.closed} total={task.children.total} /> : <span className="relative left-1.5 flex shrink-0">{fold}</span>}
              </div>
            </Stack>
          </div>
        </>
      )}
    </article>
  );
});

function CardValues({ task, pick }: { task: Task; pick: ((what: Picked) => (at: HTMLElement) => void) | null }): ReactNode {
  const looks = useLooks();
  const set = looks.cardFields.flatMap((property) => (task.properties?.[property.id] === undefined ? [] : [{ property, value: task.properties[property.id]! }]));
  if (set.length === 0) return null;
  const members = [...looks.memberList];
  const today = todayIn();
  return (
    <CardFacts
      {...(pick !== null && { onPress: (key: string, at: HTMLElement) => pick(`prop:${key}`)(at) })}
      items={set.map(({ property, value }) => {
        const words = property.type === "checkbox" ? (value === true ? property.name : `Not ${property.name}`) : valueWords(property, value, members, today);
        return { key: property.id, mark: <ValueMark property={property} value={value} members={members} size={12} />, words, title: `${property.name}: ${words}` };
      })}
    />
  );
}
