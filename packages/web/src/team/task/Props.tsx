import { AlarmClock, CalendarDays, Copy, FolderKanban, GitPullRequest, Hourglass, ListTree, Lock, MessageSquare, Tag, UserRound, Workflow } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AddLine, QuietPick, SideNote, Valued, shortcutAttrs } from "@reemoat/ui";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { DayField } from "../../ui/kit/DayField";
import type { DayFieldSpan } from "@reemoat/ui";
import type { SpanSide } from "../../ui/kit/days";
import { datePatch } from "./dates";
import { SquadMark, assigneeItems, assigneeOf, PeopleFaces, personName, useAssign } from "../board/Assign";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { useChanges } from "../board/changes";
import { useAllowed } from "../processes/hooks";
import { AgentAvatar, LabelChip, PRIORITY_NAME, PriorityMark, StatusMark, useStatuses, useStatusItems } from "../parts";
import { pickable } from "../projects/words";
import { MEMBERS_ONLY, rightsOf } from "../roles";
import { go, href } from "../route";
import { blocking, dayWords, labelsOf, localDay, overdue } from "../ties";
import { statusName } from "../statuses";
import { type Priority, type Run, type Task, type TeamProperty } from "../types";
import { peopleOf, propField } from "@reemoat/protocol";
import { TYPE_ICON } from "../properties/marks";
import { living } from "../properties/model";
import { PropertyValueRow } from "../properties/Value";
import { useStep } from "../processes/TaskStep";
import { today, dayClockWords } from "../prefs";
import { Fold, useFold } from "./Fold";
import { ADD_WORD, addGroups, type AddKey } from "./model";
import { ADD_EVENT } from "./keys";
import { DenseProps, PropRow } from "./PropRow";
import { LinkPopover, type Relation } from "./Relations";
import { LabelsPopover } from "./Ties";
import { ProjectIcon } from "../projects/ProjectIcon";
import { useOrderedProjects } from "../projects/FolderTree";

type Key = "project" | "start" | "due" | "labels" | "parent" | "stage" | "waits" | "blocks" | "duplicate";

const WORD: Record<Key, string> = {
  project: "Project", start: "Start", due: "Due", labels: "Labels", parent: "Parent", stage: "Stage", waits: "Waits for", blocks: "Blocks", duplicate: "Duplicate of",
};
const GLYPH = { project: FolderKanban, start: CalendarDays, due: CalendarDays, labels: Tag, parent: ListTree, stage: Hourglass, wakeup: AlarmClock, waits: Lock, blocks: Lock, duplicate: Copy, pull: GitPullRequest } as const;

export function StatusField({ task, chip = false }: { task: Task; chip?: boolean }): ReactNode {
  const { state } = useApp();
  const changes = useChanges();
  const statuses = useStatuses();
  const statusItems = useStatusItems(useAllowed(task.projectId), task.projectId);
  const shown = (
    <Valued mark={<StatusMark status={task.status} />}>
      <span className="truncate">{statusName(statuses, task.status)}</span>
    </Valued>
  );
  if (!rightsOf(state.workspace?.role).write) return <span className="flex min-h-8 [@media(pointer:coarse)]:min-h-11 items-center gap-2 text-sm">{shown}</span>;
  return (
    <>
      <QuietPick shortcut="status" label="Status" value={task.status as string} items={statusItems} look={chip ? "chip" : "value"} onChange={(status) => changes.change(task, { status })} trigger={shown} />
      {changes.node}
    </>
  );
}

export function AssigneeQuiet({ task, chip = false }: { task: Task; onPick: (value: string) => void; chip?: boolean }): ReactNode {
  const { state } = useApp();
  const changes = useChanges();
  const assign = useAssign(changes.change);
  const agent = state.agents.find((one) => one.id === task.agentId);
  const squad = state.squads.find((one) => one.id === task.squadId);
  const people = peopleOf(task).slice(0, 1);
  const person = people.length === 0 ? null : (personName(state.members, people[0]!) ?? "Somebody");
  const shown = (
    <Valued
      mark={squad !== undefined ? <SquadMark size={14} /> : people.length > 0 ? <PeopleFaces ids={people} size={16} /> : agent !== undefined ? <AgentAvatar agent={agent} size={16} /> : <Icon as={UserRound} size={14} />}
      muted={squad === undefined && person === null && agent === undefined}
      {...(squad !== undefined && { title: `${squad.name}, led by ${agent?.name ?? "an agent"}` })}
    >
      <span className="truncate">{squad?.name ?? person ?? agent?.name ?? "Unassigned"}</span>
    </Valued>
  );
  if (!rightsOf(state.workspace?.role).write) return <span className="flex min-h-8 [@media(pointer:coarse)]:min-h-11 items-center text-sm">{shown}</span>;
  const pages = [
    ...(squad === undefined ? [] : [{ value: "go:squad", label: "Squad’s page", group: "Open" }]),
    ...(agent === undefined ? [] : [{ value: "go:agent", label: squad === undefined ? "Agent’s page" : "Leader’s page", group: "Open" }]),
  ];
  return (
    <>
    <QuietPick
      shortcut="assignee"
      label="Assignee"
      value={assigneeOf(task)}
      items={[...assigneeItems(state.agents, state.members, true, true, state.squads, state), ...pages]}
      search
      look={chip ? "chip" : "value"}
      onChange={(value) => {
        if (value === "go:squad" && squad !== undefined) go(href.squad(squad.id));
        else if (value === "go:agent" && agent !== undefined) go(href.agent(agent.id));
        else assign(task, value);
      }}
      trigger={shown}
    />
    {changes.node}
    </>
  );
}

export function Props({
  task,
  runs,
  seen,
  onAssign,
  onWakeup,
  onLink,
  onRelation,
}: {
  task: Task;
  runs: Run[];
  seen: Set<string>;
  onAssign: (agentId: string) => void;
  onWakeup: (() => void) | null;
  onLink: (() => void) | null;
  onRelation: (kind: Relation) => void;
}): ReactNode {
  const { state } = useApp();
  const changes = useChanges();
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  const ordered = useOrderedProjects();
  const parent = state.tasks.find((one) => one.id === task.parentId);
  const labels = labelsOf(task, state.labels);
  const [menu, setMenu] = useState(false);
  const [opening, setOpening] = useState<Key | null>(null);
  const [openingName, setOpeningName] = useState<string | null>(null);
  const [parenting, setParenting] = useState(false);
  const [, redraw] = useState(0);
  const adder = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const [unfolded, unfold] = useFold("properties");
  const step = useStep(task, runs);
  const from = task.fromCommentId != null && task.parentId !== null ? `${href.task(task.parentId)}/${task.fromCommentId}` : null;
  const labelsAt = useRef<HTMLButtonElement | null>(null);
  const [editLabels, setEditLabels] = useState(false);

  const set: Record<Key, boolean> = {
    project: project !== undefined,
    start: task.startOn !== null,
    due: task.dueOn !== null,
    labels: labels.length > 0,
    parent: parent !== undefined,
    stage: parent !== undefined && task.stage !== null,
    waits: task.blockedBy.length > 0 || task.hiddenBlockers > 0,
    blocks: blocking(state.tasks, task.id).length > 0,
    duplicate: task.duplicateOf !== null || state.tasks.some((one) => one.duplicateOf === task.id),
  };
  for (const key of Object.keys(set) as Key[]) if (set[key]) seen.add(key);
  const shown = (key: Key): boolean => set[key] || seen.has(key);

  const unset = (Object.keys(set) as Key[]).filter((key) => !set[key] && (key === "parent" || !seen.has(key)) && (key !== "stage" || parent !== undefined));
  const own = living(state.properties);
  for (const one of own) if (task.properties?.[one.id] !== undefined) seen.add(propField(one.id));
  const drawn = own.filter((one) => seen.has(propField(one.id)));
  const rest = own.filter((one) => !seen.has(propField(one.id)));
  const addProperty = (property: TeamProperty): void => {
    unfold(true);
    seen.add(propField(property.id));
    if (property.type === "checkbox") void changes.store.patchTask(task.id, { properties: { [property.id]: true } });
    else setOpeningName(property.name);
    redraw((at) => at + 1);
  };

  const can = new Set<AddKey>([...unset, ...(onWakeup !== null ? ["wakeup" as const] : []), ...(onLink !== null ? ["pull" as const] : [])]);
  const add = (key: AddKey): void => {
    if (key === "wakeup") return onWakeup?.();
    if (key === "pull") return onLink?.();
    if (key === "waits" || key === "blocks" || key === "duplicate") return onRelation(key);
    unfold(true);
    if (key === "parent") return setParenting(true);
    seen.add(key);
    setOpening(key);
    redraw((at) => at + 1);
  };
  useEffect(() => {
    if (openingName === null) return;
    setOpeningName(null);
    list.current?.querySelector<HTMLElement>(`[data-prop="${CSS.escape(openingName)}"] button`)?.click();
  }, [openingName]);
  useEffect(() => {
    if (opening === null) return;
    setOpening(null);
    list.current?.querySelector<HTMLElement>(`[data-prop="${WORD[opening]}"] button`)?.click();
  }, [opening]);
  useEffect(() => {
    const heard = (event: Event): void => {
      const key = (event as CustomEvent<string>).detail;
      if (!writes) return;
      if (can.has(key as AddKey)) add(key as AddKey);
      else if (!unfolded) {
        unfold(true);
        window.setTimeout(() => document.querySelector<HTMLElement>(`[data-key="${key}"] button, button[data-key="${key}"]`)?.click(), 60);
      }
    };
    window.addEventListener(ADD_EVENT, heard);
    return () => window.removeEventListener(ADD_EVENT, heard);
  });
  const menuItems: MenuItem[] = addGroups(can).flatMap(({ title, keys }): MenuItem[] => [
    { kind: "heading", label: title },
    ...keys.map((key): MenuItem => ({ kind: "act", label: ADD_WORD[key], icon: GLYPH[key], onPick: () => add(key) })),
  ]);
  if (rest.length > 0 && menuItems.length > 0) menuItems.push({ kind: "line" });
  menuItems.push(...rest.map((one): MenuItem => ({ kind: "act", label: one.name, icon: TYPE_ICON[one.type], onPick: () => addProperty(one) })));

  const dates = (side: SpanSide): DayFieldSpan => ({ start: task.startOn, due: task.dueOn, side, onPick: (which, day) => void changes.store.patchTask(task.id, datePatch(task, which, day)) });
  const nothing = (words: string): ReactNode => <span className="truncate text-faint">{words}</span>;
  const chips = labels.length === 0 ? nothing("Add label") : labels.map((label) => <LabelChip key={label.id} label={label} />);
  const projectMark = (
    <Valued mark={project === undefined ? <Icon as={FolderKanban} size={14} /> : <ProjectIcon project={project} size={14} />}>
      {project === undefined ? nothing("No project") : <span className="truncate" title={project.name}>{project.name}</span>}
    </Valued>
  );
  const late = overdue(task, Date.now());
  const siblings = parent === undefined ? [] : state.tasks.filter((one) => one.parentId === parent.id);
  const highest = Math.max(0, ...siblings.map((one) => one.stage ?? 0));
  const stageItems = [{ value: "", label: "No stage" }, ...Array.from({ length: Math.min(highest + 1, 1000) }, (_, at) => ({ value: String(at + 1), label: `Stage ${at + 1}` }))];
  const stageMark = (
    <Valued mark={<Icon as={Hourglass} size={14} />}>{task.stage === null ? nothing("No stage") : <span className="truncate">{`Stage ${task.stage}`}</span>}</Valued>
  );

  return (
    <Fold id="properties" title="Properties">
      <div ref={list}>
        <DenseProps value>
          <PropRow name="Status" {...(!writes && { locked: MEMBERS_ONLY })}>
            <span data-key="status">
              <StatusField task={task} />
            </span>
          </PropRow>
          <PropRow name="Assignee" {...(!writes && { locked: MEMBERS_ONLY })}>
            <span data-key="assignee" className="min-w-0">
              <AssigneeQuiet task={task} onPick={onAssign} />
            </span>
          </PropRow>
          <PropRow name="Priority" {...(!writes && { locked: MEMBERS_ONLY })}>
            <span data-key="priority">
              {writes ? (
                <QuietPick
                  shortcut="priority"
                  label="Priority"
                  value={task.priority as string}
                  items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} size={12} /> }))}
                  onChange={(priority) => void changes.store.patchTask(task.id, { priority: priority as Priority })}
                  trigger={
                    <Valued mark={<PriorityMark priority={task.priority} choice />}>
                      <span className="truncate">{PRIORITY_NAME[task.priority]}</span>
                    </Valued>
                  }
                />
              ) : (
                <span className="flex min-h-8 [@media(pointer:coarse)]:min-h-11 items-center">
                  <Valued mark={<PriorityMark priority={task.priority} choice />}>{PRIORITY_NAME[task.priority]}</Valued>
                </span>
              )}
            </span>
          </PropRow>
          {shown("project") && (
            <PropRow name="Project" {...(!writes && { locked: MEMBERS_ONLY })}>
              <span data-key="project" className="flex min-w-0">
                {writes ? (
                  <QuietPick
                    shortcut="project"
                    label="Project"
                    value={task.projectId ?? ""}
                    search
                    items={[{ value: "", label: "No project" }, ...pickable(ordered, task.projectId).map((one) => ({ ...one, adornment: <ProjectIcon project={ordered.find((each) => each.id === one.value)!} size={12} /> }))]}
                    onChange={(projectId) => void changes.store.patchTask(task.id, { projectId: projectId === "" ? null : projectId })}
                    trigger={projectMark}
                  />
                ) : (
                  <span className="flex min-h-8 items-center">{projectMark}</span>
                )}
              </span>
            </PropRow>
          )}
          {shown("start") && (
            <PropRow name="Start" {...(!writes && { locked: MEMBERS_ONLY })}>
              <DayField value={task.startOn} label="Start date" placeholder="No start date" disabled={!writes} mark={<Icon as={CalendarDays} size={14} />} span={dates("start")} onChange={(startOn) => void changes.store.patchTask(task.id, { startOn })} />
            </PropRow>
          )}
          {shown("due") && (
            <PropRow name="Due" {...(!writes && { locked: MEMBERS_ONLY })}>
              <span data-key="due" title={late ? "Overdue" : undefined} className="flex w-full min-w-0">
                <DayField
                  value={task.dueOn}
                  label="Due date"
                  shortcut="due"
                  placeholder="No due date"
                  disabled={!writes}
                  tone={late ? "late" : "normal"}
                  mark={<Icon as={CalendarDays} size={14} />}
                  {...(late && { after: <span className="text-xs text-danger">Overdue</span> })}
                  span={dates("due")}
                  onChange={(dueOn) => void changes.store.patchTask(task.id, { dueOn })}
                />
              </span>
            </PropRow>
          )}
          {shown("labels") && (
            <PropRow name="Labels" {...(!writes && { locked: MEMBERS_ONLY })}>
              {writes ? (
                <>
                  <button
                    ref={labelsAt}
                    type="button"
                    data-key="labels"
                    {...shortcutAttrs("labels")}
                    aria-label="Labels"
                    aria-haspopup="dialog"
                    aria-expanded={editLabels}
                    onClick={() => setEditLabels(!editLabels)}
                    className="tap press -mx-2 flex min-h-8 w-[calc(100%+1rem)] flex-wrap items-center gap-1 rounded-md px-2 py-1 text-left hover:bg-hover focus-visible:bg-hover aria-expanded:bg-chosen [@media(pointer:coarse)]:min-h-11"
                  >
                    {chips}
                  </button>
                  {editLabels && <LabelsPopover anchor={labelsAt} task={task} onClose={() => setEditLabels(false)} />}
                </>
              ) : (
                <span className="flex min-h-8 flex-wrap items-center gap-1">{chips}</span>
              )}
            </PropRow>
          )}
          {parent !== undefined && shown("stage") && (
            <PropRow name="Stage" {...(!writes && { locked: MEMBERS_ONLY })} title="A later stage waits for the earlier ones">
              {writes ? (
                <QuietPick label="Stage" value={task.stage === null ? "" : String(task.stage)} items={stageItems} onChange={(stage) => void changes.store.patchTask(task.id, { stage: stage === "" ? null : Number(stage) })} trigger={stageMark} />
              ) : (
                <span className="flex min-h-8 items-center">{stageMark}</span>
              )}
            </PropRow>
          )}
          {from !== null && (
            <PropRow name="From">
              <a href={from} className="tap inline-flex min-h-8 items-center underline decoration-edge-strong underline-offset-2">
                <Valued mark={<Icon as={MessageSquare} size={14} />}>
                  <span className="truncate">A comment{parent === undefined ? "" : ` on ${parent.key}`}</span>
                </Valued>
              </a>
            </PropRow>
          )}
          {step !== null && (
            <PropRow name="Process" title={step.title}>
              <span className="flex min-h-8 min-w-0 items-center">
                <Valued mark={<Icon as={Workflow} size={14} />}>
                  <span className="truncate">{step.process.name}</span>
                </Valued>
              </span>
            </PropRow>
          )}
          {drawn.map((property) => (
            <PropRow key={property.id} name={property.name} {...(!writes && { locked: MEMBERS_ONLY })}>
              <PropertyValueRow
                property={property}
                value={task.properties?.[property.id]}
                writes={writes}
                onChange={(next) => void changes.store.patchTask(task.id, { properties: { [property.id]: next } })}
              />
            </PropRow>
          ))}
        </DenseProps>
      </div>
      {writes && menuItems.length > 0 && <AddLine ref={adder} label="Add" expanded={menu} onPress={() => setMenu(!menu)} />}
      {menu && <ActionMenu anchor={adder} label="Add a property" items={menuItems} onClose={() => setMenu(false)} />}
      {changes.node}
      {parenting && <LinkPopover task={task} kind="parent" anchor={adder} onClose={() => setParenting(false)} />}
    </Fold>
  );
}

export function Created({ task }: { task: Task }): ReactNode {
  const names = useNames();
  const day = dayWords(localDay(task.createdAt));
  const year = today(task.createdAt).slice(0, 4);
  const exact = (at: number): string => dayClockWords(at, { month: "short", day: "numeric", year: "numeric" });
  const who = task.createdBy === undefined || task.createdBy === null ? "" : ` by ${names.person(task.createdBy)}`;
  return <SideNote title={`Created ${exact(task.createdAt)} · Updated ${exact(task.updatedAt)}`}>{`Created${who} · ${day}${year === today().slice(0, 4) ? "" : `, ${year}`}`}</SideNote>;
}
