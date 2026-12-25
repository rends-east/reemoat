import { type ReactNode } from "react";
import { Disclosure, Dropdown } from "../../ui/bits";
import { AssigneeField, AssigneeLabel } from "../board/Assign";
import { useApp } from "../context";
import { ago, DueDate, PRIORITY_NAME, PriorityMark, STATUS_NAME, StatusMark } from "../parts";
import { rightsOf } from "../roles";
import { STATUSES, type Run, type Task } from "../types";
import { RUN_WORD } from "./RunBlock";

function Property({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 py-1">
      <span className="text-xs text-muted">{name}</span>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  );
}

export function StatusField({ task }: { task: Task }): ReactNode {
  const { store, state } = useApp();
  if (!rightsOf(state.workspace?.role).write) {
    return (
      <span className="flex items-center gap-2 text-sm">
        <StatusMark status={task.status} />
        {STATUS_NAME[task.status]}
      </span>
    );
  }
  return (
    <Dropdown
      items={STATUSES.map((value) => ({ value, label: STATUS_NAME[value], adornment: <StatusMark status={value} /> }))}
      value={task.status}
      onChange={(status) => void store.patchTask(task.id, { status })}
      title="Status"
      trigger={
        <>
          <StatusMark status={task.status} />
          <span className="truncate">{STATUS_NAME[task.status]}</span>
        </>
      }
    />
  );
}

/** Properties first, then the runs and what the record says about itself; an empty one is not drawn. */
export function Props({ task, runs, onAssign }: { task: Task; runs: Run[]; onAssign: (agentId: string) => void }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  return (
    <div className="flex flex-col gap-3">
      <section aria-label="Properties">
        <Property name="Status">
          <StatusField task={task} />
        </Property>
        <Property name="Assignee">
          {writes ? <AssigneeField task={task} onPick={onAssign} /> : <AssigneeLabel agent={state.agents.find((one) => one.id === task.agentId)} />}
        </Property>
        {writes ? (
          <Property name="Project">
            <Dropdown
              items={[{ value: "", label: "No project" }, ...state.projects.map((one) => ({ value: one.id, label: one.name }))]}
              value={task.projectId ?? ""}
              onChange={(projectId) => void store.patchTask(task.id, { projectId: projectId === "" ? null : projectId })}
              title="Project"
              trigger={<span className="truncate">{project?.name ?? "No project"}</span>}
            />
          </Property>
        ) : (
          project !== undefined && <Property name="Project">{project.name}</Property>
        )}
        {task.priority !== undefined && (
          <Property name="Priority">
            <span className="flex items-center gap-2">
              <PriorityMark priority={task.priority} />
              {PRIORITY_NAME[task.priority]}
            </span>
          </Property>
        )}
        {task.due !== undefined && (
          <Property name="Due">
            <DueDate at={task.due} />
          </Property>
        )}
        {task.labels !== undefined && <Property name="Labels">{task.labels.join(", ")}</Property>}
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
          <Property name="Created">{ago(task.createdAt)}</Property>
          <Property name="Updated">{ago(task.updatedAt)}</Property>
        </div>
      </Disclosure>
    </div>
  );
}
