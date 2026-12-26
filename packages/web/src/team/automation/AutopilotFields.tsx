import type { ReactNode } from "react";
import { Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, FIELD_LABEL } from "../../ui/kit/Field";
import { AssigneeLabel, runnerItems } from "../board/Assign";
import { useApp } from "../context";
import { AREA, Choice, Labelled, Pick, QuietFields } from "./Fields";
import { pickedSubscribers, type Draft } from "./form";
import { squadOfValue, startWords } from "../squads/words";
import { quietWords } from "./words";

const MODE_NAME = { create_task: "Makes a task", run_only: "Runs without a task" } as const;

export function AutopilotFields({ draft, writes, onChange }: { draft: Draft; writes: boolean; onChange: (next: Draft) => void }): ReactNode {
  const { state } = useApp();
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch });
  const squad = state.squads.find((one) => one.id === squadOfValue(draft.agentId));
  const agent = state.agents.find((one) => one.id === (squad?.leaderId ?? draft.agentId));
  const project = state.projects.find((one) => one.id === draft.projectId);
  const people = state.members.filter((one) => one.role !== "guest");
  const named = (id: string): string => state.members.find((one) => one.userId === id)?.name || "Somebody";
  // "Unassigned" and "New agent…" are not choices here.
  const agents = runnerItems(state.agents.filter((one) => !one.archived), state.squads).slice(1);
  const projects = [{ value: "", label: "No project" }, ...state.projects.filter((one) => !one.archived || one.id === draft.projectId).map((one) => ({ value: one.id, label: one.name }))];

  return (
    <div className="flex flex-col gap-3">
      <Labelled label="Title">
        {(id) => <input id={id} readOnly={!writes} maxLength={200} value={draft.title} onChange={(event) => set({ title: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
      </Labelled>
      <Labelled label="Prompt" hint="What the agent is told each time.">
        {(id) => <textarea {...VERBATIM_FIELD} id={id} readOnly={!writes} rows={4} value={draft.prompt} onChange={(event) => set({ prompt: event.target.value })} className={`min-h-28 ${AREA}`} />}
      </Labelled>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <span className={FIELD_LABEL}>Assignee</span>
          {writes ? (
            <Dropdown title="Assignee" items={agents} value={draft.agentId} onChange={(agentId) => set({ agentId })} trigger={<AssigneeLabel agent={agent} person={null} squad={squad} />} />
          ) : (
            <span className="text-sm">{squad?.name ?? agent?.name ?? "An archived agent"}</span>
          )}
          {squad !== undefined && <p className="text-xs text-faint">{startWords(agent?.name ?? "The leader", squad.name)}</p>}
        </div>
        {writes ? (
          <Pick label="Project" items={projects} value={draft.projectId} onChange={(projectId) => set({ projectId })} empty="A project you do not see" />
        ) : (
          <div className="flex min-w-0 flex-col gap-1">
            <span className={FIELD_LABEL}>Project</span>
            <span className="truncate text-sm">{draft.projectId === "" ? "No project" : (project?.name ?? "A project you do not see")}</span>
          </div>
        )}
      </div>
      {writes ? <Choice label="What each firing does" names={MODE_NAME} value={draft.mode} onChange={(mode) => set({ mode })} /> : <p className="text-sm">{MODE_NAME[draft.mode]}</p>}
      {draft.mode === "create_task" && (
        <>
          <Labelled label="Task title" hint="Left empty, the autopilot's title. {{date}} becomes the day.">
            {(id) => <input id={id} readOnly={!writes} maxLength={200} value={draft.taskTitle} onChange={(event) => set({ taskTitle: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
          </Labelled>
          <fieldset className="min-w-0">
            <legend className={FIELD_LABEL}>Subscribers of each task</legend>
            {writes ? (
              people.map((one) => (
                <label key={one.userId} className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className={CHECKBOX}
                    checked={draft.subscribers.includes(one.userId)}
                    onChange={(event) => set({ subscribers: pickedSubscribers(draft.subscribers, people.map((other) => other.userId), one.userId, event.target.checked) })}
                  />
                  <span className="min-w-0 truncate">{one.name || one.email}</span>
                </label>
              ))
            ) : (
              <p className="text-sm">{draft.subscribers.map(named).join(", ") || "Nobody"}</p>
            )}
          </fieldset>
        </>
      )}
      <div className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>Quiet hours</span>
        {writes ? (
          <QuietFields value={draft.quiet} onChange={(quiet) => set({ quiet })} inherit={quietWords(state.workspace?.quiet)} />
        ) : (
          <p className="text-sm">
            {draft.quiet.use === "workspace" ? `As the workspace: ${quietWords(state.workspace?.quiet)}` : draft.quiet.use === "off" ? "None" : quietWords(draft.quiet)}
          </p>
        )}
      </div>
    </div>
  );
}
