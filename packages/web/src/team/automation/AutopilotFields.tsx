import { useRef, useState, type ReactNode } from "react";
import { Dialog, DialogBody, DialogHead, FormGroup, FormRow, Input, QuietPick, SearchInput, Text, TimeField, TitleField } from "@reemoat/ui";
import { runnerItems } from "../board/Assign";
import { useApp } from "../context";
import { VERBATIM_FIELD } from "../../ui/composing";
import { DocText } from "../editor/DocText";
import type { EditorHandle } from "../editor/TextEditor";
import { useOrderedProjects } from "../projects/FolderTree";
import { projectItems } from "../projects/picks";
import { ProjectName } from "../projects/ProjectName";
import { offered } from "../projects/words";
import { squadOfValue, startWords } from "../squads/words";
import { ZonePick } from "../zones";
import { pickedSubscribers, type Draft, type QuietDraft, unknownPlaceholder } from "./form";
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
          <FormRow label="Time zone"><ZonePick value={value.timezone} onChange={(timezone) => set({ timezone })} /></FormRow>
        </>
      )}
    </>
  );
}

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
  const { ui } = useApp();
  const offered = items.length > 0 ? items : [{ value: "new", label: "New agent…" }];
  return (
    <FormRow label={label}>
      {writes ? <QuietPick label={label} search value={value} items={offered} onChange={(next) => (next === "new" ? ui.newAgent() : onChange(next))} trigger={<span>{name}</span>} align="right" look="words" /> : <span className="text-muted">{name}</span>}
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
  const [query, setQuery] = useState("");
  const shown = people.filter((one) => (one.name || one.email || "Somebody").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Dialog title="Subscribers of each task" width="sm" onClose={onClose}>
      <DialogHead />
      <DialogBody>
        <SearchInput label="Search people" placeholder="Search" value={query} onChange={setQuery} />
        <FormGroup>
          {shown.map((one) => (
            <FormRow
              key={one.userId}
              kind="check"
              marker={false}
              label={one.name || one.email || "Somebody"}
              checked={chosen.includes(one.userId)}
              onChange={(on) => onChange(pickedSubscribers(chosen, people.map((other) => other.userId), one.userId, on))}
            />
          ))}
          {shown.length === 0 && <FormRow label={<Text tone="muted">No match</Text>} />}
        </FormGroup>
      </DialogBody>
    </Dialog>
  );
}

const OUTLINE = (
  <>
    <Text role="heading" as="h2" tone="faint">Goal</Text>
    <p><br /></p>
    <Text role="heading" as="h2" tone="faint">Context</Text>
    <p><br /></p>
    <Text role="heading" as="h2" tone="faint">Steps</Text>
    <ol>
      <li><p><br /></p></li>
    </ol>
  </>
);

export function AutopilotFields({ draft, onChange, named = false }: { draft: Draft; onChange: (next: Draft) => void; named?: boolean }): ReactNode {
  const runbook = useRef<EditorHandle | null>(null);
  const [choosing, setChoosing] = useState(false);
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch });
  const project = useProjectPick(draft.projectId);
  const subscribers = useSubscriberNames(draft.subscribers);
  return (
    <>
        <div>
          <TitleField fixed={named} maxLength={200} aria-label="Name" placeholder="Name this autopilot…" {...VERBATIM_FIELD} value={draft.title} onChange={(title) => set({ title })} onEnter={() => runbook.current?.focus("start")} />
          {unknownPlaceholder(draft.title) && <Text role="small" tone="danger" as="p">A title knows no placeholder but {"{{date}}"}.</Text>}
        </div>
        <FormGroup title="Runbook">
          <FormRow label="Runbook" whole field={<DocText framed reach={runbook} label="Runbook" outline={OUTLINE} value={draft.prompt} onChange={(prompt) => set({ prompt })} />} />
        </FormGroup>
      <FormGroup title={draft.mode === "create_task" ? "Task" : "Run"}>
        <AgentRow value={draft.agentId} writes onChange={(agentId) => set({ agentId })} />
        <FormRow label="Mode">
          <QuietPick<Draft["mode"]> label="Mode" value={draft.mode} items={[{ value: "create_task", label: MODE_NAME.create_task }, { value: "run_only", label: MODE_NAME.run_only }]} onChange={(mode) => set({ mode })} trigger={<span>{MODE_NAME[draft.mode]}</span>} align="right" look="words" />
        </FormRow>
        {draft.mode === "create_task" && (
          <>
            <FormRow label="Task title" field={<Input bare verbatim label="Task title" placeholder={draft.title.trim() || "Same as the name…"} maxLength={200} value={draft.taskTitle} onChange={(taskTitle) => set({ taskTitle })} />} />
            <FormRow label="Subscribers" value={subscribers} onPress={() => setChoosing(true)} />
          </>
        )}
        <FormRow label="Project">
          <QuietPick label="Project" search value={draft.projectId} items={project.items} onChange={(projectId) => set({ projectId })} trigger={project.shown} align="right" look="words" />
        </FormRow>
      </FormGroup>
      {choosing && <SubscribersDialog chosen={draft.subscribers} onChange={(next) => set({ subscribers: next })} onClose={() => setChoosing(false)} />}
    </>
  );
}

