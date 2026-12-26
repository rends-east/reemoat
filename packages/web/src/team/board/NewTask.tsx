import { Maximize2, Minimize2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Dropdown, FIELD, IconButton, tabPill } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useAllowed, useStepWords } from "../processes/hooks";
import { processFor } from "../processes/model";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { Modal, StatusMark, taskKey, useStatuses, useStatusItems } from "../parts";
import { DRAFT_KEY } from "../shell/Rail";
import { statusName } from "../statuses";
import type { TaskStatus } from "../types";
import { squadOfValue } from "../squads/words";
import { AssigneeLabel, runnerItems } from "./Assign";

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

export function NewTask({ preset, onClose }: { preset: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; title?: string }; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [draft, setDraft] = useState(() => (preset.title === undefined ? readDraft() : { title: preset.title, description: "" }));
  const [picked, setStatus] = useState<TaskStatus>(preset.status ?? "todo");
  const statuses = useStatuses();
  const [agentId, setAgentId] = useState(preset.agentId ?? "");
  const [projectId, setProjectId] = useState(preset.projectId ?? "");
  const [again, setAgain] = useState(false);
  const [mode, setMode] = useState<"manual" | "ask">("manual");
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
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
  const held = draft.title.trim() === "" || busy || files.waiting || files.failed;
  const edit = (next: Draft): void => {
    setDraft(next);
    writeDraft(next);
  };

  const create = async (): Promise<void> => {
    const title = draft.title.trim();
    if (held) return;
    setBusy(true);
    const made = await store.createTask({
      title,
      description: draft.description,
      status,
      ...(agentId !== "" && (squad === undefined ? { agentId } : { squadId: squad.id })),
      ...(project !== undefined && { projectId: project.id }),
      ...(preset.parentId !== undefined && { parentId: preset.parentId }),
      ...(files.ids.length > 0 && { fileIds: files.ids }),
    });
    setBusy(false);
    if (made === null) return;
    store.uploads.sent(slot, files.ids);
    edit({ title: "", description: "" });
    toast("ok", `${taskKey(made)} created`);
    if (!again) onClose();
  };

  return (
    <Modal
      title={preset.parentId === undefined ? "New task" : "New subtask"}
      wide={wide}
      onClose={onClose}
      actions={<IconButton icon={wide ? Minimize2 : Maximize2} label={wide ? "Smaller" : "Larger"} size="nav" onClick={() => setWide(!wide)} />}
      footer={
        <>
          <label className="mr-auto flex min-h-9 items-center gap-2 text-xs text-muted">
            <input type="checkbox" className={CHECKBOX} checked={again} onChange={(event) => setAgain(event.target.checked)} />
            Create another
          </label>
          <Button tone="primary" disabled={held || mode === "ask"} onClick={() => void create()}>
            Create task
          </Button>
        </>
      }
    >
      <div role="tablist" aria-label="How to create it" className="mb-3 flex gap-1">
        <button type="button" role="tab" aria-selected={mode === "manual"} onClick={() => setMode("manual")} className={tabPill(mode === "manual")}>By hand</button>
        <button type="button" role="tab" aria-selected={mode === "ask"} onClick={() => setMode("ask")} className={tabPill(mode === "ask")}>Ask an agent</button>
      </div>
      {mode === "ask" ? (
        <p className="py-6 text-center text-sm text-muted">Describing a task in a sentence for an agent to write is not built yet.</p>
      ) : (
        <form
          {...target.handlers}
          className={`flex flex-col gap-3 rounded-md ${target.over ? "bg-raised" : ""}`}
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void create();
          }}
        >
          <input autoFocus value={draft.title} maxLength={500} onChange={(event) => edit({ ...draft, title: event.target.value })} aria-label="Title" placeholder="Task title" className={`${FIELD} w-full`} />
          <textarea
            {...VERBATIM_FIELD}
            value={draft.description}
            onChange={(event) => edit({ ...draft, description: event.target.value })}
            aria-label="Description"
            placeholder="Add a description…"
            className={`w-full resize-none rounded-md border border-edge-strong bg-surface p-3 text-sm outline-none ${wide ? "h-[45dvh]" : "h-32"}`}
          />
          <div className="flex flex-col items-start gap-1.5">
            <UploadChips slot={slot} items={uploads} />
            <AttachButton onPick={attach} disabled={busy} />
            {(files.waiting || files.failed) && (
              <p role="status" className="text-xs text-muted">
                {files.waiting ? "Creating waits for the files to upload." : "Retry or remove the file that failed first."}
              </p>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Dropdown
              items={statusItems}
              value={status}
              onChange={setStatus}
              title="Status"
              trigger={
                <>
                  <StatusMark status={status} />
                  {statusName(statuses, status)}
                </>
              }
            />
            <Dropdown
              items={[{ value: "", label: "No project" }, ...projects.map((one) => ({ value: one.id, label: one.name }))]}
              value={project?.id ?? ""}
              onChange={setProjectId}
              title="Project"
              trigger={<span className="truncate">{project?.name ?? "No project"}</span>}
            />
            <Dropdown items={runnerItems(state.agents, state.squads)} value={agentId} onChange={setAgentId} title="Assignee" trigger={<AssigneeLabel agent={agent} squad={squad} />} />
          </div>
          {shelved !== undefined && (
            <p role="status" className="text-xs text-muted">{shelved.name} is archived, so the task will be in no project.</p>
          )}
          {handedTo !== null && (
            <p role="status" className="rounded-md bg-raised px-3 py-2 text-xs">
              The process hands a task in {statusName(statuses, status)} to {handedTo} as soon as it is created.
            </p>
          )}
          {agent !== undefined && (
            <p role="status" className="rounded-md bg-raised px-3 py-2 text-xs">
              {agent.name} starts as soon as the task is created{squad === undefined ? "." : `, as the leader of ${squad.name}.`}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
}
