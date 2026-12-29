import { useState, type ReactNode } from "react";
import { Button, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Input, QuietPick, Segments, Stack, TextArea, TimeField } from "@reemoat/ui";
import { runnerItems } from "../board/Assign";
import { useApp } from "../context";
import { useOrderedProjects } from "../projects/FolderTree";
import { projectItems } from "../projects/picks";
import { ProjectName } from "../projects/ProjectName";
import { offered } from "../projects/words";
import { squadOfValue, startWords } from "../squads/words";
import { pickedSubscribers, type Draft, type QuietDraft } from "./form";
import { MODE_NAME } from "./list";

export function QuietRows({ value, onChange, inherit, writes }: { value: QuietDraft; onChange: (next: QuietDraft) => void; inherit: string | null; writes: boolean }): ReactNode {
  const set = (patch: Partial<QuietDraft>): void => onChange({ ...value, ...patch });
  const names: Record<string, string> = inherit === null ? { workspace: "None", own: "Set hours" } : { workspace: "As the workspace", off: "None", own: "Own hours" };
  const items = Object.keys(names).map((one) => ({ value: one, label: names[one] ?? one }));
  return (
    <>
      <FormRow label="Quiet hours">
        {writes ? (
          <QuietPick label="Quiet hours" value={value.use} items={items} onChange={(use) => set({ use: use as QuietDraft["use"] })} trigger={<span>{names[value.use]}</span>} align="right" look="words" />
        ) : (
          <span className="text-muted">{names[value.use]}</span>
        )}
      </FormRow>
      {value.use === "own" && (
        <>
          <FormRow label="From"><TimeField label="From" value={value.start} onChange={(start) => set({ start })} disabled={!writes} /></FormRow>
          <FormRow label="To"><TimeField label="To" value={value.end} onChange={(end) => set({ end })} disabled={!writes} /></FormRow>
          <FormRow label="Time zone" field={<Input bare verbatim label="Time zone" value={value.timezone} onChange={(timezone) => set({ timezone })} />} />
        </>
      )}
    </>
  );
}

/** The one who does it, as a picker and as words. */
export function useRunner(agentId: string): { items: ReturnType<typeof runnerItems>; name: string; squadLine: string } {
  const { state } = useApp();
  const squad = state.squads.find((one) => one.id === squadOfValue(agentId));
  const agent = state.agents.find((one) => one.id === (squad?.leaderId ?? agentId));
  return {
    items: runnerItems(state.agents.filter((one) => !one.archived), state.squads).slice(1),
    name: squad?.name ?? agent?.name ?? (agentId === "" ? "Unassigned" : "An archived agent"),
    squadLine: squad === undefined ? "" : startWords(agent?.name ?? "The leader", squad.name),
  };
}

export function AgentRow({ label = "Assignee", value, onChange, writes }: { label?: string; value: string; onChange: (next: string) => void; writes: boolean }): ReactNode {
  const { items, name } = useRunner(value);
  return (
    <FormRow label={label}>
      {writes ? <QuietPick label={label} value={value} items={items} onChange={onChange} trigger={<span>{name}</span>} align="right" look="words" /> : <span className="text-muted">{name}</span>}
    </FormRow>
  );
}

export function useProjectPick(projectId: string): { items: { value: string; label: string }[]; shown: ReactNode } {
  const { state } = useApp();
  const ordered = useOrderedProjects();
  const project = state.projects.find((one) => one.id === projectId);
  return {
    items: [{ value: "", label: "No project" }, ...projectItems(offered(ordered, projectId))],
    shown: project !== undefined ? <ProjectName project={project} /> : <span>{projectId === "" ? "No project" : "A project you do not see"}</span>,
  };
}

export function useSubscriberNames(ids: readonly string[]): string {
  const { state } = useApp();
  return ids.map((id) => state.members.find((one) => one.userId === id)?.name || "Somebody").join(", ") || "Nobody";
}

export function SubscribersDialog({ chosen, onChange, onClose }: { chosen: readonly string[]; onChange: (next: string[]) => void; onClose: () => void }): ReactNode {
  const { state } = useApp();
  const people = state.members.filter((one) => one.role !== "guest");
  return (
    <Dialog title="Subscribers of each task" width="sm" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <FormGroup>
          {people.map((one) => (
            <FormRow
              key={one.userId}
              kind="check"
              marker={false}
              label={one.name || one.email || "Somebody"}
              checked={chosen.includes(one.userId)}
              onChange={(on) => onChange(pickedSubscribers(chosen, people.map((other) => other.userId), one.userId, on))}
            />
          ))}
        </FormGroup>
      </DialogBody>
      <DialogFoot>
        <Button size="sm" kind="primary" onClick={onClose}>Done</Button>
      </DialogFoot>
    </Dialog>
  );
}

const OUTLINE = "Goal:\n\nContext:\n\nSteps:\n1. ";

/** The autopilot's own fields, from the name to the project; its trigger and quiet hours are the form's. */
export function AutopilotFields({ draft, onChange }: { draft: Draft; onChange: (next: Draft) => void }): ReactNode {
  const [choosing, setChoosing] = useState(false);
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch });
  const project = useProjectPick(draft.projectId);
  const subscribers = useSubscriberNames(draft.subscribers);
  return (
    <Stack gap="s">
      <FormGroup>
        <FormRow label="Name" field={<Input bare verbatim label="Name" placeholder="Required" maxLength={200} value={draft.title} onChange={(title) => set({ title })} />} />
      </FormGroup>
      <FormGroup title="Runbook">
        <FormRow label="Runbook" whole field={<TextArea bare verbatim rows={8} label="Runbook" placeholder={OUTLINE} value={draft.prompt} onChange={(prompt) => set({ prompt })} />} />
      </FormGroup>
      <FormGroup>
        <AgentRow value={draft.agentId} writes onChange={(agentId) => set({ agentId })} />
      </FormGroup>
      <Segments<Draft["mode"]> label="Mode" fill items={[{ value: "create_task", label: MODE_NAME.create_task }, { value: "run_only", label: MODE_NAME.run_only }]} value={draft.mode} onChange={(mode) => set({ mode })} />
      <FormGroup>
        {draft.mode === "create_task" && (
          <>
            <FormRow label="Task title" field={<Input bare verbatim label="Task title" placeholder={draft.title.trim() || "The name"} maxLength={200} value={draft.taskTitle} onChange={(taskTitle) => set({ taskTitle })} />} />
            <FormRow label="Subscribers" value={subscribers} onPress={() => setChoosing(true)} />
          </>
        )}
        <FormRow label="Project">
          <QuietPick label="Project" value={draft.projectId} items={project.items} onChange={(projectId) => set({ projectId })} trigger={project.shown} align="right" look="words" />
        </FormRow>
      </FormGroup>
      {choosing && <SubscribersDialog chosen={draft.subscribers} onChange={(next) => set({ subscribers: next })} onClose={() => setChoosing(false)} />}
    </Stack>
  );
}

