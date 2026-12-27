import { CalendarDays, Copy, FolderKanban, Hourglass, ListTree, Lock, Pencil, Plus, Tag } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { FormGroup, FormRow } from "@reemoat/ui";
import { Button, Disclosure, Icon, IconButton } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Calendar } from "../../ui/kit/Calendar";
import { DayField } from "../../ui/kit/DayField";
import { todayOf } from "../../ui/kit/days";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import { AssigneeLabel, SquadMark, assigneeItems, assigneeOf, personName } from "../board/Assign";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { useAllowed } from "../processes/hooks";
import { ago, LabelChip, SMALL_HEADING, PRIORITY_NAME, PriorityMark, StatusMark, useStatuses, useStatusItems } from "../parts";
import { pickable } from "../projects/words";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { blocking, hiddenWords, labelsOf, overdue, under } from "../ties";
import { statusName } from "../statuses";
import { type Priority, type Run, type Subscribing, type Task } from "../types";
import { ADD_EVENT } from "./keys";
import { CardProps, PropRow } from "./PropRow";
import { RUN_WORD } from "./RunBlock";
import { StageField } from "./Subtasks";
import { LabelsPopover, PickPanel, TaskLine, TaskPopover } from "./Ties";

type Key = "project" | "start" | "due" | "labels" | "parent" | "stage" | "waits" | "blocks" | "duplicate";

const WORD: Record<Key, string> = {
  project: "Project", start: "Start", due: "Due", labels: "Labels", parent: "Parent", stage: "Stage", waits: "Waits for", blocks: "Blocks", duplicate: "Duplicate of",
};
const GLYPH = { project: FolderKanban, start: CalendarDays, due: CalendarDays, labels: Tag, parent: ListTree, stage: Hourglass, waits: Lock, blocks: Lock, duplicate: Copy } as const;

export function StatusField({ task }: { task: Task }): ReactNode {
  const { ui, state } = useApp();
  const statuses = useStatuses();
  const statusItems = useStatusItems(useAllowed(task.projectId));
  const shown = (
    <>
      <StatusMark status={task.status} />
      <span className="truncate">{statusName(statuses, task.status)}</span>
    </>
  );
  if (!rightsOf(state.workspace?.role).write) return <span className="flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2 text-sm">{shown}</span>;
  return <QuietPick label="Status" value={task.status as string} items={statusItems} onChange={(status) => ui.change(task, { status })} trigger={shown} />;
}

export function AssigneeQuiet({ task, onPick }: { task: Task; onPick: (value: string) => void }): ReactNode {
  const { state } = useApp();
  const agent = state.agents.find((one) => one.id === task.agentId);
  const squad = state.squads.find((one) => one.id === task.squadId);
  const person = personName(state.members, task.personId);
  const shown =
    squad === undefined ? (
      <AssigneeLabel agent={agent} person={person} />
    ) : (
      <span className="flex min-w-0 items-center gap-2" title={`${squad.name}, led by ${agent?.name ?? "an agent"}`}>
        <SquadMark />
        <span className="truncate">{squad.name}</span>
      </span>
    );
  if (!rightsOf(state.workspace?.role).write) return <span className="flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center text-sm">{shown}</span>;
  const pages = [
    ...(squad === undefined ? [] : [{ value: "go:squad", label: "Squad’s page", group: "Open" }]),
    ...(agent === undefined ? [] : [{ value: "go:agent", label: squad === undefined ? "Agent’s page" : "Leader’s page", group: "Open" }]),
  ];
  return (
    <QuietPick
      label="Assignee"
      value={assigneeOf(task)}
      items={[...assigneeItems(state.agents, state.members, true, true, state.squads), ...pages]}
      search
      onChange={(value) => {
        if (value === "go:squad" && squad !== undefined) go(href.squad(squad.id));
        else if (value === "go:agent" && agent !== undefined) go(href.agent(agent.id));
        else onPick(value);
      }}
      trigger={shown}
    />
  );
}

const FOLLOWS_AS: Record<string, string> = {
  creator: "made it", assignee: "assigned", mentioned: "mentioned", commenter: "commented", manual: "following", delegated: "their agent made it",
};

function Followers({ task }: { task: Task }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const list = state.followers.get(task.id);
  useEffect(() => {
    void store.box.loadFollowers(task.id);
  }, [store, task.id]);
  const mine = list?.some((one) => one.userId === state.me?.id) === true;
  const act = (what: Subscribing): void => void store.box.subscription(task.id, what).then((done) => done && setLeft(what === "unsubscribe"));
  const count = list === undefined ? "" : ` · ${list.length}`;
  return (
    <PropRow name="Followers">
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`tap press -mx-2 inline-flex min-h-9 max-w-full items-center rounded-md px-2 text-left text-sm hover:bg-raised focus-visible:bg-raised aria-expanded:bg-raised [@media(pointer:coarse)]:min-h-11 ${mine ? "" : "text-muted"}`}
      >
        {mine ? "Following" : "Not following"}
        {count}
      </button>
      {open && (
        <Popover anchor={button} label="Followers" holds="rows" width="18rem" onClose={() => setOpen(false)}>
          {list !== undefined && (
            <div>
              <ul>
                {list.map((one) => (
                  <li key={one.userId} className="flex min-h-8 items-center gap-2 px-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">{names.person(one.userId)}</span>
                    <span className="text-xs text-faint">{FOLLOWS_AS[one.reason] ?? "following"}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-1 flex flex-wrap items-center gap-1 border-t border-edge pt-1">
                <Button size="sm" tone="ghost" onClick={() => act(mine ? "unsubscribe" : "subscribe")}>{mine ? "Unfollow" : "Follow"}</Button>
                {mine && task.children.total > 0 && <Button size="sm" tone="ghost" onClick={() => act("unsubscribe/subtree")}>Unfollow with subtasks</Button>}
                {left && !mine && <Button size="sm" tone="ghost" onClick={() => act("unsubscribe/undo")}>Undo</Button>}
              </div>
            </div>
          )}
        </Popover>
      )}
    </PropRow>
  );
}

export function Props({ task, runs, onAssign, titled = true }: { task: Task; runs: Run[]; onAssign: (agentId: string) => void; titled?: boolean }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  const parent = state.tasks.find((one) => one.id === task.parentId);
  const original = state.tasks.find((one) => one.id === task.duplicateOf);
  const copies = state.tasks.filter((one) => one.duplicateOf === task.id);
  const waits = task.blockedBy.flatMap((id) => state.tasks.find((one) => one.id === id) ?? []);
  const blocks = blocking(state.tasks, task.id);
  const labels = labelsOf(task, state.labels);
  const today = todayOf(new Date());
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState<Key | null>(null);
  const [asked, setAsked] = useState(false);
  const adder = useRef<HTMLButtonElement | null>(null);
  const adderRow = useRef<HTMLDivElement | null>(null);
  const addAt = titled ? adder : adderRow;
  const labelsAt = useRef<HTMLButtonElement | null>(null);
  const waitsAt = useRef<HTMLButtonElement | null>(null);
  const blocksAt = useRef<HTMLButtonElement | null>(null);
  const dupAt = useRef<HTMLButtonElement | null>(null);
  const [more, setMore] = useState<"waits" | "blocks" | "duplicate" | null>(null);
  const [editLabels, setEditLabels] = useState(false);

  const set: Record<Key, boolean> = {
    project: project !== undefined,
    start: task.startOn !== null,
    due: task.dueOn !== null,
    labels: labels.length > 0,
    parent: parent !== undefined,
    stage: parent !== undefined && (task.stage !== null || asked),
    waits: waits.length > 0 || task.hiddenBlockers > 0,
    blocks: blocks.length > 0,
    duplicate: original !== undefined || copies.length > 0,
  };
  // A parent, a subtask and itself are refused by the server, so they are not offered.
  const kin = under(state.tasks, task.id);
  for (let up: string | null = task.parentId; up !== null && !kin.has(up); up = state.tasks.find((one) => one.id === up)?.parentId ?? null) kin.add(up);
  const block = (on: Task, ids: string[]): void => void store.patchTask(on.id, { blockedBy: ids });
  const taken = state.tasks.filter((one) => one.duplicateOf !== null).map((one) => one.id);

  const unset = (Object.keys(WORD) as Key[]).filter((key) => !set[key] && (key !== "stage" || parent !== undefined) && (key !== "duplicate" || copies.length === 0));
  const add = (key: Key): void => {
    if (key === "stage") setAsked(true);
    else setPicking(key);
  };
  useEffect(() => {
    const heard = (event: Event): void => {
      const key = (event as CustomEvent<string>).detail as Key;
      if (writes && unset.includes(key)) setPicking(key);
    };
    window.addEventListener(ADD_EVENT, heard);
    return () => window.removeEventListener(ADD_EVENT, heard);
  });
  const menuItems: MenuItem[] = unset.map((key) => ({ kind: "act", label: WORD[key], icon: GLYPH[key], onPick: () => add(key) }));
  const close = (): void => {
    const key = picking;
    setPicking(null);
    if (key === null) return;
    window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-prop="${WORD[key]}"]`);
      (row?.querySelector<HTMLElement>("button, a") ?? adder.current)?.focus();
    }, 60);
  };

  const projectRows = pickable(state.projects, task.projectId).map((one) => ({ key: one.value, label: one.label, onPick: () => (close(), void store.patchTask(task.id, { projectId: one.value })) }));

  const Group = titled ? Fragment : FormGroup;
  return (
    <div className="flex flex-col gap-3">
      <section aria-label="Properties">
        {titled && <p className={`${SMALL_HEADING} mb-1`}>Properties</p>}
      <CardProps value={!titled}>
        <Group>
        <PropRow name="Status">
          <span data-key="status">
            <StatusField task={task} />
          </span>
        </PropRow>
        <PropRow name="Assignee">
          <span data-key="assignee" className="min-w-0">
            <AssigneeQuiet task={task} onPick={onAssign} />
          </span>
        </PropRow>
        <PropRow name="Priority">
          <span data-key="priority">
            {writes ? (
              <QuietPick
                label="Priority"
                value={task.priority as string}
                items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> }))}
                onChange={(priority) => void store.patchTask(task.id, { priority: priority as Priority })}
                trigger={
                  <>
                    <PriorityMark priority={task.priority} />
                    <span className="truncate">{PRIORITY_NAME[task.priority]}</span>
                  </>
                }
              />
            ) : (
              <span className="flex min-h-9 [@media(pointer:coarse)]:min-h-11 items-center gap-2">
                <PriorityMark priority={task.priority} />
                {PRIORITY_NAME[task.priority]}
              </span>
            )}
          </span>
        </PropRow>
        {set.project && (
          <PropRow name="Project">
            {writes ? (
              <QuietPick
                label="Project"
                value={task.projectId ?? ""}
                search
                items={[{ value: "", label: "No project" }, ...pickable(state.projects, task.projectId)]}
                onChange={(projectId) => void store.patchTask(task.id, { projectId: projectId === "" ? null : projectId })}
                trigger={<span className="truncate">{project?.name}</span>}
              />
            ) : (
              <span className="block min-h-9 py-1.5">{project?.name}</span>
            )}
          </PropRow>
        )}
        {set.start && (
          <PropRow name="Start">
            <DayField value={task.startOn} label="Start date" disabled={!writes} onChange={(startOn) => void store.patchTask(task.id, { startOn })} />
          </PropRow>
        )}
        {set.due && (
          <PropRow name="Due">
            <span data-key="due" title={overdue(task, Date.now()) ? "Overdue" : undefined} className="flex min-w-0 items-center gap-2">
              <DayField value={task.dueOn} label="Due date" disabled={!writes} tone={overdue(task, Date.now()) ? "late" : "normal"} onChange={(dueOn) => void store.patchTask(task.id, { dueOn })} />
              {overdue(task, Date.now()) && <span className="text-xs text-danger">Overdue</span>}
            </span>
          </PropRow>
        )}
        {set.labels && (
          <PropRow name="Labels">
            {writes ? (
              <>
                <button
                  ref={labelsAt}
                  type="button"
                  data-key="labels"
                  aria-label="Labels"
                  aria-haspopup="dialog"
                  aria-expanded={editLabels}
                  onClick={() => setEditLabels(!editLabels)}
                  className="tap press -mx-2 flex min-h-9 max-w-full flex-wrap items-center gap-1 rounded-md px-2 py-1 text-left hover:bg-raised focus-visible:bg-raised aria-expanded:bg-raised [@media(pointer:coarse)]:min-h-11"
                >
                  {labels.map((label) => (
                    <LabelChip key={label.id} label={label} />
                  ))}
                </button>
                {editLabels && <LabelsPopover anchor={labelsAt} task={task} onClose={() => setEditLabels(false)} />}
              </>
            ) : (
              <span className="flex min-h-9 flex-wrap items-center gap-1">
                {labels.map((label) => (
                  <LabelChip key={label.id} label={label} />
                ))}
              </span>
            )}
          </PropRow>
        )}
        {set.parent && parent !== undefined && (
          <PropRow name="Parent">
            <TaskLine task={parent} removeLabel="Remove from the parent" onRemove={writes ? () => void store.patchTask(task.id, { parentId: null, stage: null }) : undefined} />
          </PropRow>
        )}
        {set.stage && (
          <PropRow name="Stage" title="A later stage waits for the earlier ones">
            <StageField task={task} writes={writes} start={task.stage === null} />
          </PropRow>
        )}
        {set.waits && (
          <PropRow name="Waits for">
            <div className="flex flex-col">
              {waits.map((one) => (
                <TaskLine key={one.id} task={one} removeLabel={`Stop waiting for ${one.key}`} onRemove={writes ? () => block(task, task.blockedBy.filter((id) => id !== one.id)) : undefined} />
              ))}
              {task.hiddenBlockers > 0 && <p className="text-xs text-muted">{hiddenWords(task.hiddenBlockers, waits.length)}</p>}
              {writes && (
                <IconButton ref={waitsAt} icon={Plus} label="Add a task it waits for" size="sm" onClick={() => setMore("waits")} />
              )}
            </div>
          </PropRow>
        )}
        {set.blocks && (
          <PropRow name="Blocks">
            <div className="flex flex-col">
              {blocks.map((one) => (
                <TaskLine key={one.id} task={one} removeLabel={`Stop ${one.key} waiting for this`} onRemove={writes ? () => block(one, one.blockedBy.filter((id) => id !== task.id)) : undefined} />
              ))}
              {writes && (
                <IconButton ref={blocksAt} icon={Plus} label="Add a task that waits for this" size="sm" onClick={() => setMore("blocks")} />
              )}
            </div>
          </PropRow>
        )}
        {set.duplicate && (
          <PropRow name={original === undefined ? "Duplicates" : "Duplicate of"}>
            <div className="flex flex-col">
              {original !== undefined && <TaskLine task={original} removeLabel="" />}
              {copies.map((one) => (
                <TaskLine key={one.id} task={one} removeLabel="" />
              ))}
              {writes && copies.length === 0 && <IconButton ref={dupAt} icon={Pencil} label="Change the original" size="sm" onClick={() => setMore("duplicate")} />}
            </div>
          </PropRow>
        )}
        {titled && writes && unset.length > 0 && (
          <div className="mt-1">
            <button
              ref={adder}
              type="button"
              aria-haspopup="menu"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
              className="tap press -mx-2 inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-sm text-muted hover:bg-raised hover:text-fg aria-expanded:bg-raised [@media(pointer:coarse)]:min-h-11"
            >
              <Icon as={Plus} size={14} />
              Add
            </button>
          </div>
        )}
        {menu && <ActionMenu anchor={addAt} label="Add a property" items={menuItems} onClose={() => setMenu(false)} />}
        {picking === "project" && (
          <Popover anchor={addAt} label="Project" holds="rows" width="17rem" onClose={close}>
            <PickPanel label="Project" rows={projectRows} />
          </Popover>
        )}
        {(picking === "start" || picking === "due") && (
          <Popover anchor={addAt} label={picking === "start" ? "Start date" : "Due date"} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={close}>
            <Calendar
              value={null}
              today={today}
              onPick={(day) => {
                close();
                if (day !== null) void store.patchTask(task.id, picking === "start" ? { startOn: day } : { dueOn: day });
              }}
            />
          </Popover>
        )}
        {picking === "labels" && <LabelsPopover anchor={addAt} task={task} onClose={close} />}
        {picking === "parent" && <TaskPopover anchor={addAt} label="Parent" without={under(state.tasks, task.id)} onPick={(one) => void store.patchTask(task.id, { parentId: one.id })} onClose={close} />}
        {picking === "waits" && <TaskPopover anchor={addAt} label="Waits for" without={new Set([...kin, ...task.blockedBy])} onPick={(one) => block(task, [...task.blockedBy, one.id])} onClose={close} />}
        {picking === "blocks" && <TaskPopover anchor={addAt} label="Blocks" without={new Set([...kin, ...blocks.map((one) => one.id)])} onPick={(one) => block(one, [...one.blockedBy, task.id])} onClose={close} />}
        {picking === "duplicate" && <TaskPopover anchor={addAt} label="Duplicate of" note="Choosing another status removes the mark." without={new Set([task.id, ...taken])} onPick={(one) => void store.patchTask(task.id, { duplicateOf: one.id })} onClose={close} />}
        {more === "duplicate" && <TaskPopover anchor={dupAt} label="Duplicate of" note="Choosing another status removes the mark." without={new Set([task.id, ...taken])} onPick={(one) => void store.patchTask(task.id, { duplicateOf: one.id })} onClose={() => setMore(null)} />}
        {more === "waits" && <TaskPopover anchor={waitsAt} label="Waits for" without={new Set([...kin, ...task.blockedBy])} onPick={(one) => block(task, [...task.blockedBy, one.id])} onClose={() => setMore(null)} />}
        {more === "blocks" && <TaskPopover anchor={blocksAt} label="Blocks" without={new Set([...kin, ...blocks.map((one) => one.id)])} onPick={(one) => block(one, [...one.blockedBy, task.id])} onClose={() => setMore(null)} />}
        <Followers key={task.id} task={task} />
        {!titled && writes && unset.length > 0 && (
          <div ref={adderRow}>
            <FormRow kind="act" label="Add" onPress={() => setMenu(!menu)} />
          </div>
        )}
        </Group>
      </CardProps>
      </section>
      {runs.length > 0 && (
        <Disclosure first defaultOpen label={`Run log · ${runs.length}`}>
          <ul className="pt-1">
            {runs.map((run) => (
              <li key={run.id}>
                <button
                  type="button"
                  onClick={() => document.getElementById(run.id)?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
                  className="tap flex min-h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-xs hover:bg-raised"
                >
                  <span className="min-w-0 flex-1 truncate">{state.agents.find((one) => one.id === run.agentId)?.name ?? "Agent"}</span>
                  <span className={run.status === "failed" ? "text-danger" : "text-muted"}>{RUN_WORD[run.status]}</span>
                  <span className="text-faint">{ago(run.queuedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      <Disclosure first label="Details">
        <div className="pt-1">
          <PropRow name="Created">{ago(task.createdAt)}</PropRow>
          <PropRow name="Updated">{ago(task.updatedAt)}</PropRow>
        </div>
      </Disclosure>
    </div>
  );
}
