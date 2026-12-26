import { X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button, Disclosure, Dropdown, FIELD, IconButton } from "../../ui/bits";
import { AssigneeField, AssigneeLabel, personName } from "../board/Assign";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { useAllowed } from "../processes/hooks";
import { ago, PRIORITY_NAME, PriorityMark, StatusMark, useStatuses, useStatusItems } from "../parts";
import { pickable } from "../projects/words";
import { rightsOf } from "../roles";
import { href } from "../route";
import { dayWords, overdue, under } from "../ties";
import { statusName } from "../statuses";
import { type Priority, type Run, type Task, type Subscribing } from "../types";
import { RUN_WORD } from "./RunBlock";
import { StageField } from "./Subtasks";
import { Labels, Links, TaskPicker } from "./Ties";

function Property({ name, mark, children }: { name: string; mark?: string; children: ReactNode }): ReactNode {
  return (
    <div data-key={mark} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 py-1">
      <span className="text-xs text-muted">{name}</span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

export function StatusField({ task }: { task: Task }): ReactNode {
  const { ui, state } = useApp();
  const statuses = useStatuses();
  const statusItems = useStatusItems(useAllowed(task.projectId));
  if (!rightsOf(state.workspace?.role).write) {
    return (
      <span className="flex items-center gap-2 text-sm">
        <StatusMark status={task.status} />
        {statusName(statuses, task.status)}
      </span>
    );
  }
  return (
    <Dropdown
      items={statusItems}
      value={task.status}
      onChange={(status) => ui.change(task, { status })}
      title="Status"
      trigger={
        <>
          <StatusMark status={task.status} />
          <span className="truncate">{statusName(statuses, task.status)}</span>
        </>
      }
    />
  );
}

function DayField({ value, label, writes, onChange }: { value: string | null; label: string; writes: boolean; onChange: (next: string | null) => void }): ReactNode {
  if (!writes) return <span className={value === null ? "text-muted" : ""}>{value === null ? "None" : dayWords(value)}</span>;
  return <input type="date" value={value ?? ""} aria-label={label} onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)} className={`${FIELD} min-w-0`} />;
}

/** Properties first, then the runs and what the record says about itself; an empty one is not drawn. */
const FOLLOWS_AS: Record<string, string> = {
  creator: "made it", assignee: "assigned", mentioned: "mentioned", commenter: "commented", manual: "following", delegated: "their agent made it",
};

function Followers({ task }: { task: Task }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [left, setLeft] = useState(false);
  const list = state.followers.get(task.id);
  useEffect(() => {
    void store.box.loadFollowers(task.id);
  }, [store, task.id]);
  const mine = list?.some((one) => one.userId === state.me?.id) === true;
  const act = (what: Subscribing): void => void store.box.subscription(task.id, what).then((done) => done && setLeft(what === "unsubscribe"));
  return (
    <Disclosure first defaultOpen label={list === undefined ? "Followers" : `Followers · ${list.length}`}>
      {list !== undefined && (
        <div className="pt-1">
          <ul>
            {list.map((one) => (
              <li key={one.userId} className="flex min-h-7 items-center gap-2 px-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate">{names.person(one.userId)}</span>
                <span className="text-faint">{FOLLOWS_AS[one.reason] ?? "following"}</span>
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <Button size="sm" onClick={() => act(mine ? "unsubscribe" : "subscribe")}>{mine ? "Unfollow" : "Follow"}</Button>
            {mine && task.children.total > 0 && <Button size="sm" tone="ghost" onClick={() => act("unsubscribe/subtree")}>Unfollow with subtasks</Button>}
            {left && !mine && <Button size="sm" tone="ghost" onClick={() => act("unsubscribe/undo")}>Undo</Button>}
          </div>
        </div>
      )}
    </Disclosure>
  );
}

export function Props({ task, runs, onAssign }: { task: Task; runs: Run[]; onAssign: (agentId: string) => void }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  const parent = state.tasks.find((one) => one.id === task.parentId);
  return (
    <div className="flex flex-col gap-3">
      <section aria-label="Properties">
        <Property name="Status" mark="status">
          <StatusField task={task} />
        </Property>
        <Property name="Assignee" mark="assignee">
          {writes ? <AssigneeField task={task} onPick={onAssign} /> : <AssigneeLabel agent={state.agents.find((one) => one.id === task.agentId)} person={personName(state.members, task.personId)} squad={state.squads.find((one) => one.id === task.squadId)} />}
          {writes && task.agentId !== null && (
            <span className="flex flex-wrap gap-x-3 text-2xs text-muted">
              {task.squadId != null && <a href={href.squad(task.squadId)} className="underline underline-offset-2 hover:text-fg">Squad’s page</a>}
              <a href={href.agent(task.agentId)} className="underline underline-offset-2 hover:text-fg">{task.squadId == null ? "Agent’s page" : "Leader’s page"}</a>
            </span>
          )}
        </Property>
        {writes ? (
          <Property name="Project">
            <Dropdown
              items={[{ value: "", label: "No project" }, ...pickable(state.projects, task.projectId)]}
              value={task.projectId ?? ""}
              onChange={(projectId) => {
                if (projectId !== (task.projectId ?? "")) void store.patchTask(task.id, { projectId: projectId === "" ? null : projectId });
              }}
              title="Project"
              trigger={<span className="truncate">{project?.name ?? "No project"}</span>}
            />
          </Property>
        ) : (
          project !== undefined && <Property name="Project">{project.name}</Property>
        )}
        <Property name="Priority" mark="priority">
          {writes ? (
            <Dropdown
              items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> }))}
              value={task.priority}
              onChange={(priority) => void store.patchTask(task.id, { priority })}
              title="Priority"
              trigger={
                <>
                  <PriorityMark priority={task.priority} />
                  <span className="truncate">{PRIORITY_NAME[task.priority]}</span>
                </>
              }
            />
          ) : (
            <span className="flex items-center gap-2">
              <PriorityMark priority={task.priority} />
              {PRIORITY_NAME[task.priority]}
            </span>
          )}
        </Property>
        <Property name="Start">
          <DayField value={task.startOn} label="Start date" writes={writes} onChange={(startOn) => void store.patchTask(task.id, { startOn })} />
        </Property>
        <Property name="Due" mark="due">
          <span className="flex flex-col items-start gap-0.5">
            <DayField value={task.dueOn} label="Due date" writes={writes} onChange={(dueOn) => void store.patchTask(task.id, { dueOn })} />
            {overdue(task, Date.now()) && <span className="text-2xs font-medium text-danger">Overdue</span>}
          </span>
        </Property>
        <Property name="Labels" mark="labels">
          <Labels task={task} writes={writes} />
        </Property>
        {(writes || parent !== undefined) && (
          <Property name="Parent">
            {parent === undefined ? (
              <TaskPicker label="Set a parent" without={under(state.tasks, task.id)} onPick={(one) => void store.patchTask(task.id, { parentId: one.id })} />
            ) : (
              <span className="flex min-w-0 items-center gap-1">
                <a href={href.task(parent.id)} className="min-w-0 flex-1 truncate underline decoration-edge-strong underline-offset-2">
                  {parent.key} {parent.title}
                </a>
                {writes && <IconButton icon={X} label="Remove from the parent" size="sm" onClick={() => void store.patchTask(task.id, { parentId: null, stage: null })} />}
              </span>
            )}
          </Property>
        )}
        {parent !== undefined && (
          <Property name="Stage">
            <StageField task={task} writes={writes} />
          </Property>
        )}
      </section>
      <Links task={task} writes={writes} />
      <Followers key={task.id} task={task} />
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
          <Property name="Created">{ago(task.createdAt)}</Property>
          <Property name="Updated">{ago(task.updatedAt)}</Property>
        </div>
      </Disclosure>
    </div>
  );
}
