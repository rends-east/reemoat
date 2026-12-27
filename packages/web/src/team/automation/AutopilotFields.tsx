import { useState, type ReactNode } from "react";
import { Checkbox, Dialog, DialogBody, DialogFoot, DialogHead, FormGroup, FormRow, Input, Button as KitButton, QuietPick, Stack, Switch, TextArea, TimeField } from "@reemoat/ui";
import { runnerItems } from "../board/Assign";
import { useApp } from "../context";
import { pickedSubscribers, type Draft, type QuietDraft } from "./form";
import { squadOfValue, startWords } from "../squads/words";
import { quietWords } from "./words";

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

export function AutopilotFields({ draft, writes, onChange }: { draft: Draft; writes: boolean; onChange: (next: Draft) => void }): ReactNode {
  const { state } = useApp();
  const [choosing, setChoosing] = useState(false);
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch });
  const squad = state.squads.find((one) => one.id === squadOfValue(draft.agentId));
  const agent = state.agents.find((one) => one.id === (squad?.leaderId ?? draft.agentId));
  const project = state.projects.find((one) => one.id === draft.projectId);
  const people = state.members.filter((one) => one.role !== "guest");
  const named = (id: string): string => state.members.find((one) => one.userId === id)?.name || "Somebody";
  const agents = runnerItems(state.agents.filter((one) => !one.archived), state.squads).slice(1);
  const projects = [{ value: "", label: "No project" }, ...state.projects.filter((one) => !one.archived || one.id === draft.projectId).map((one) => ({ value: one.id, label: one.name }))];
  const who = squad?.name ?? agent?.name ?? (draft.agentId === "" ? "Unassigned" : "An archived agent");
  const where = draft.projectId === "" ? "No project" : (project?.name ?? "A project you do not see");
  const inherit = quietWords(state.workspace?.quiet);
  const subscribers = draft.subscribers.map(named).join(", ") || "Nobody";

  return (
    <Stack gap="s">
      <>
        <FormGroup note="What the agent is told each time.">
          <FormRow label="Title" field={<Input bare verbatim label="Title" placeholder="Required" maxLength={200} value={draft.title} disabled={!writes} onChange={(title) => set({ title })} />} />
          <FormRow label="Prompt" field={<TextArea bare verbatim label="Prompt" value={draft.prompt} disabled={!writes} onChange={(prompt) => set({ prompt })} />} />
        </FormGroup>
      </>
      <>
        <FormGroup note={[squad !== undefined ? startWords(agent?.name ?? "The leader", squad.name) : "", draft.mode === "create_task" ? "Left empty, the autopilot's title. {{date}} becomes the day." : ""].filter((one) => one !== "").join(" ") || undefined}>
          <FormRow label="Assignee">
            {writes ? <QuietPick label="Assignee" value={draft.agentId} items={agents} onChange={(agentId) => set({ agentId })} trigger={<span>{who}</span>} align="right" look="words" /> : <span className="text-muted">{who}</span>}
          </FormRow>
          <FormRow label="Project">
            {writes ? <QuietPick label="Project" value={draft.projectId} items={projects} onChange={(projectId) => set({ projectId })} trigger={<span>{where}</span>} align="right" look="words" /> : <span className="text-muted">{where}</span>}
          </FormRow>
          <FormRow label="Makes a task">
            <Switch label="Makes a task" on={draft.mode === "create_task"} disabled={!writes} onChange={(on) => set({ mode: on ? "create_task" : "run_only" })} />
          </FormRow>
          {draft.mode === "create_task" && (
            <>
              <FormRow label="Task title" field={<Input bare verbatim label="Task title" maxLength={200} value={draft.taskTitle} disabled={!writes} onChange={(taskTitle) => set({ taskTitle })} />} />
              {writes ? <FormRow label="Subscribers" value={subscribers} onPress={() => setChoosing(true)} /> : <FormRow label="Subscribers"><span className="text-muted">{subscribers}</span></FormRow>}
            </>
          )}
        </FormGroup>
      </>
      <FormGroup note={draft.quiet.use === "workspace" ? `The workspace's: ${inherit}.` : undefined}>
        <QuietRows value={draft.quiet} onChange={(quiet) => set({ quiet })} inherit={inherit} writes={writes} />
      </FormGroup>
      {choosing && (
        <Dialog title="Subscribers of each task" width="sm" onClose={() => setChoosing(false)}>
          <DialogHead />
          <DialogBody>
            <Stack gap="2xs">
              {people.map((one) => (
                <Checkbox
                  key={one.userId}
                  label={one.name || one.email || "Somebody"}
                  checked={draft.subscribers.includes(one.userId)}
                  onChange={(on) => set({ subscribers: pickedSubscribers(draft.subscribers, people.map((other) => other.userId), one.userId, on) })}
                />
              ))}
            </Stack>
          </DialogBody>
          <DialogFoot>
            <KitButton kind="primary" onClick={() => setChoosing(false)}>Done</KitButton>
          </DialogFoot>
        </Dialog>
      )}
    </Stack>
  );
}
