import { Folder } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, Icon, tabPill } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useAllowed, useStepWords } from "../processes/hooks";
import { processFor } from "../processes/model";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { PRIORITY_NAME, PriorityMark, StatusMark, taskKey, useStatuses, useStatusItems } from "../parts";
import { DRAFT_KEY } from "../shell/Rail";
import { CREATE_FIELDS, usePrefs, type CreateField } from "../prefs";
import { statusName } from "../statuses";
import { href } from "../route";
import type { Priority, TaskStatus } from "../types";
import { squadOfValue } from "../squads/words";
import type { Twin } from "../texts";
import { AskAgent } from "./AskAgent";
import { AssigneeLabel, runnerItems } from "./Assign";
import { SHORTCUT, DayChip, LabelsChip, Line, MoreChip } from "./Chips";
import { Sheet } from "./Sheet";
import { TwinNotice } from "./TwinNotice";

interface Draft {
  title: string;
  description: string;
}

function readDraft(): Draft {
  try {
    const stored = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "null") as Partial<Draft> | null;
    return { title: stored?.title ?? "", description: stored?.description ?? "" };
  } catch {
    return { title: "", description: "" };
  }
}

function writeDraft(draft: Draft): void {
  try {
    if (draft.title === "" && draft.description === "") window.localStorage.removeItem(DRAFT_KEY);
    else window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // The draft lasts as long as the window does.
  }
}

const FIELD_NAME: Record<CreateField, string> = { status: "Status", project: "Project", priority: "Priority", labels: "Labels", start: "Start date", due: "Due date" };

export function NewTask({ preset, onClose }: { preset: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; title?: string; ask?: string }; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [asking, setAsking] = useState(preset.ask !== undefined);
  const [twin, setTwin] = useState<Twin | null>(null);
  const [draft, setDraft] = useState(() => (preset.title === undefined ? readDraft() : { title: preset.title, description: "" }));
  const [picked, setStatus] = useState<TaskStatus>(preset.status ?? "todo");
  const statuses = useStatuses();
  const [agentId, setAgentId] = useState(preset.agentId ?? "");
  const [projectId, setProjectId] = useState(preset.projectId ?? "");
  const [priority, setPriority] = useState<Priority>("none");
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [startOn, setStartOn] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [again, setAgain] = useState(false);
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bare, setBare] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const squad = state.squads.find((one) => one.id === squadOfValue(agentId));
  const agent = state.agents.find((one) => one.id === (squad?.leaderId ?? agentId));
  // An archived project takes no new task, so one named by the preset or archived meanwhile is let go.
  const projects = state.projects.filter((one) => !one.archived);
  const project = projects.find((one) => one.id === projectId);
  const allowed = useAllowed(project?.id);
  const statusItems = useStatusItems(allowed);
  const status = allowed.some((one) => one.key === picked) ? picked : "todo";
  const step = project === undefined || agentId !== "" ? undefined : processFor(state.processes, state.projects, project.id)?.steps.find((one) => one.status === status);
  const handedTo = useStepWords(project?.id, step);
  const shelved = state.projects.find((one) => one.id === projectId && one.archived);
  const w = state.workspace?.id ?? "";
  const slot = `reemoat.team.new.${w}`;
  const uploads = useUploads(slot);
  const files = sendable(uploads);
  const attach = (chosen: File[]): void => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES });
  const target = useFileTarget(attach);
  const held = busy || files.waiting || files.failed;
  const edit = (next: Draft): void => {
    if (next.title.trim() !== "") setBare(false);
    setDraft(next);
    writeDraft(next);
  };

  const chosen = labelIds.filter((id) => state.labels.some((one) => one.id === id));

  // A field already holding something is never out of sight.
  const fields = usePrefs().createFields;
  const [extra, setExtra] = useState<readonly CreateField[]>([]);
  const show: Record<CreateField, boolean> = {
    status: extra.includes("status") || fields.status || preset.status !== undefined,
    project: extra.includes("project") || fields.project || projectId !== "",
    priority: extra.includes("priority") || fields.priority || priority !== "none",
    labels: extra.includes("labels") || fields.labels || chosen.length > 0,
    start: extra.includes("start") || fields.start || startOn !== "",
    due: extra.includes("due") || fields.due || dueOn !== "",
  };

  const create = async (allowDuplicate = false): Promise<void> => {
    const title = draft.title.trim();
    if (held) return;
    if (title === "") {
      setBare(true);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setTwin(null);
    const made = await store.createOrTwin({
      ...(allowDuplicate && { allowDuplicate }),
      title,
      description: draft.description,
      status,
      ...(agentId !== "" && (squad === undefined ? { agentId } : { squadId: squad.id })),
      ...(project !== undefined && { projectId: project.id }),
      ...(preset.parentId !== undefined && { parentId: preset.parentId }),
      ...(files.ids.length > 0 && { fileIds: files.ids }),
      ...(priority !== "none" && { priority }),
      ...(chosen.length > 0 && { labelIds: chosen }),
      ...(startOn !== "" && { startOn }),
      ...(dueOn !== "" && { dueOn }),
    });
    setBusy(false);
    if (made === null) return;
    if ("twin" in made) return setTwin(made);
    store.uploads.sent(slot, files.ids);
    edit({ title: "", description: "" });
    toast("ok", `${taskKey(made)} created`, { label: "Open", href: href.task(made.id) });
    if (!again) onClose();
  };

  const parent = preset.parentId === undefined ? undefined : state.tasks.find((one) => one.id === preset.parentId);
  const ways = preset.parentId === undefined && (
    <div role="tablist" aria-label="How to make it" className="flex gap-1">
      {[false, true].map((one) => (
        <button key={String(one)} type="button" role="tab" aria-selected={asking === one} onClick={() => setAsking(one)} className={tabPill(asking === one)}>
          {one ? "Ask an agent" : "Write it"}
        </button>
      ))}
    </div>
  );
  if (asking) return <AskAgent tabs={ways} preset={preset} onClose={onClose} />;

  const hidden: MenuItem[] = CREATE_FIELDS.filter((one) => !show[one] && (one !== "labels" || state.labels.length > 0)).map((one) => ({
    kind: "act",
    label: FIELD_NAME[one],
    onPick: () => setExtra([...extra, one]),
  }));
  const chips = (
    <>
      {show.status && (
        <QuietPick
          look="chip"
          label="Status"
          value={status}
          items={statusItems}
          onChange={setStatus}
          trigger={
            <>
              <StatusMark status={status} />
              <span className="truncate">{statusName(statuses, status)}</span>
            </>
          }
        />
      )}
      {show.project && (
        <QuietPick
          look="chip"
          label="Project"
          value={project?.id ?? ""}
          items={[{ value: "", label: "No project" }, ...projects.map((one) => ({ value: one.id, label: one.name }))]}
          onChange={setProjectId}
          search={projects.length > 7}
          trigger={
            <>
              <Icon as={Folder} size={14} className="shrink-0 text-faint" />
              <span className="truncate">{project?.name ?? "Project"}</span>
            </>
          }
        />
      )}
      {show.priority && (
        <QuietPick
          look="chip"
          label="Priority"
          value={priority}
          items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> }))}
          onChange={setPriority}
          trigger={
            <>
              <PriorityMark priority={priority} />
              <span className="truncate">{priority === "none" ? "Priority" : PRIORITY_NAME[priority]}</span>
            </>
          }
        />
      )}
      {show.labels && state.labels.length > 0 && <LabelsChip labels={state.labels} chosen={chosen} onChange={setLabelIds} />}
      {show.start && <DayChip name="Start" value={startOn} onChange={setStartOn} />}
      {show.due && <DayChip name="Due" value={dueOn} onChange={setDueOn} />}
      {hidden.length > 0 && <MoreChip items={hidden} />}
    </>
  );

  return (
    <Sheet
      title={preset.parentId === undefined ? "New task" : `New subtask of ${parent === undefined ? "a task" : taskKey(parent)}`}
      tabs={ways === false ? undefined : ways}
      wide={wide}
      onWide={() => setWide(!wide)}
      onClose={onClose}
      who={
        <>
          <Line name="Assign to">
            <QuietPick
              label="Assign to"
              value={agentId}
              search
              items={runnerItems(state.agents, state.squads).map((one) => (one.value === "" ? { ...one, label: "Nobody yet" } : one))}
              onChange={setAgentId}
              trigger={agent === undefined ? <span className="text-muted">Nobody yet</span> : <AssigneeLabel agent={agent} {...(squad !== undefined && { squad })} />}
            />
          </Line>
        </>
      }
      name={{ value: draft.title, onChange: (title) => edit({ ...draft, title }), label: "Title", placeholder: "Task title", maxLength: 500 }}
      nameRef={nameRef}
      invalid={bare}
      text={{ value: draft.description, onChange: (description) => edit({ ...draft, description }), label: "Description", placeholder: "Add a description…" }}
      under={
        <>
          <UploadChips slot={slot} items={uploads} />
          {(files.waiting || files.failed) && (
            <p role="status" className="text-xs text-muted">
              {files.waiting ? "Creating waits for the files to upload." : "Retry or remove the file that failed first."}
            </p>
          )}
        </>
      }
      chips={chips}
      notes={
        <>
          {shelved !== undefined && <p role="status">{shelved.name} is archived, so the task will be in no project.</p>}
          {handedTo !== null && <p role="status">The process hands a task in {statusName(statuses, status)} to {handedTo} as soon as it is created.</p>}
          {twin !== null && <TwinNotice twin={twin.twin} onOpen={onClose} onAnyway={() => void create(true)} />}
        </>
      }
      foot={
        <>
          <span className="mr-auto">
            <AttachButton onPick={attach} disabled={busy} />
          </span>
          <button
            type="button"
            aria-pressed={again}
            onClick={() => setAgain(!again)}
            className={`tap press inline-flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium hover:bg-raised [@media(pointer:coarse)]:min-h-11 ${again ? "bg-raised text-fg" : "text-muted"}`}
          >
            Create another
          </button>
          <Button size="sm" tone="primary" type="submit" disabled={held}>
            {agent === undefined ? "Create task" : "Create and start"}
            <span aria-hidden className="text-2xs opacity-70 [@media(pointer:coarse)]:hidden">{SHORTCUT}</span>
          </Button>
        </>
      }
      over={target.over}
      handlers={target.handlers}
      onSubmit={() => void create()}
    />
  );
}
