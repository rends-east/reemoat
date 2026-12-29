import { openSetting } from "../settings/SettingsMenu";
import { Segments } from "@reemoat/ui";
import { Folder } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button as KitButton, FootActs, Inline } from "@reemoat/ui";
import { Icon } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useAllowed, useStepWords } from "../processes/hooks";
import { processFor } from "../processes/model";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { PRIORITY_NAME, PriorityMark, StatusMark, taskKey, useStatuses, useStatusItems } from "../parts";
import { readDraft, taskDraftKey, writeDraft } from "./draft";
import { ProjectIcon } from "../projects/ProjectIcon";
import { projectItems } from "../projects/picks";
import { useOrderedProjects } from "../projects/FolderTree";
import { offered } from "../projects/words";
import { CREATE_FIELDS, usePrefs, type CreateField } from "../prefs";
import { statusName } from "../statuses";
import { href } from "../route";
import type { Priority, PropertyValues, TaskStatus } from "../types";
import { TYPE_ICON } from "../properties/marks";
import { living } from "../properties/model";
import { PropertyChip } from "../properties/Value";
import { squadOfValue } from "../squads/words";
import type { Twin } from "../texts";
import { AskAgent } from "./AskAgent";
import { AssigneeLabel, runnerItems } from "./Assign";
import { SHORTCUT, DayChip, LabelsChip, Line, MoreChip } from "./Chips";
import { Sheet } from "./Sheet";
import { TwinNotice } from "./TwinNotice";

/** What a person set by hand in this form, and nothing a place or a preset put there. */
interface Draft {
  title?: string;
  description?: string;
  status?: TaskStatus;
  agentId?: string;
  projectId?: string;
  priority?: Priority;
  labelIds?: string[];
  startOn?: string;
  dueOn?: string;
  values?: PropertyValues;
}

const empty = (value: unknown): boolean => value === "" || value === "none" || value === "todo" || (typeof value === "object" && value !== null && Object.keys(value).length === 0);
const written = (draft: Draft): Draft | null => {
  const kept = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined && !empty(value)));
  return Object.keys(kept).length === 0 ? null : kept;
};

const FIELD_NAME: Record<CreateField, string> = { status: "Status", project: "Project", priority: "Priority", labels: "Labels", start: "Start date", due: "Due date" };

export function NewTask({ preset, onClose }: { preset: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; labelIds?: string[]; title?: string; ask?: string; properties?: PropertyValues }; onClose: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const [asking, setAsking] = useState(preset.ask !== undefined);
  const [twin, setTwin] = useState<Twin | null>(null);
  const key = taskDraftKey(state.workspace?.id ?? "", state.me?.id ?? "");
  const [kept] = useState(() => readDraft<Draft>(key));
  const own = useRef<Draft>(kept ?? {});
  const [shownKept, setShownKept] = useState(kept !== null);
  const [draft, setDraft] = useState(() => ({ title: preset.title ?? kept?.title ?? "", description: kept?.description ?? "" }));
  const [picked, setStatus] = useState<TaskStatus>(preset.status ?? kept?.status ?? "todo");
  const statuses = useStatuses();
  const [agentId, setAgentId] = useState(preset.agentId ?? kept?.agentId ?? "");
  const [projectId, setProjectId] = useState(preset.projectId ?? kept?.projectId ?? "");
  const [priority, setPriority] = useState<Priority>(kept?.priority ?? "none");
  const [labelIds, setLabelIds] = useState<string[]>(preset.labelIds ?? kept?.labelIds ?? []);
  const [startOn, setStartOn] = useState(kept?.startOn ?? "");
  const [dueOn, setDueOn] = useState(kept?.dueOn ?? "");
  const [values, setValues] = useState<PropertyValues>(preset.properties ?? kept?.values ?? {});
  const [added, setAdded] = useState<readonly string[]>([]);
  const keep = (patch: Draft): void => {
    own.current = { ...own.current, ...patch };
    writeDraft(key, written(own.current));
  };
  const clear = (): void => {
    own.current = {};
    writeDraft(key, null);
    setShownKept(false);
    setDraft({ title: preset.title ?? "", description: "" });
    setStatus(preset.status ?? "todo");
    setAgentId(preset.agentId ?? "");
    setProjectId(preset.projectId ?? "");
    setPriority("none");
    setLabelIds(preset.labelIds ?? []);
    setStartOn("");
    setDueOn("");
    setValues(preset.properties ?? {});
  };
  const changeValues = (change: (now: PropertyValues) => PropertyValues): void => setValues((now) => {
    const next = change(now);
    keep({ values: next });
    return next;
  });
  const properties = living(state.properties);
  const set = Object.fromEntries(Object.entries(values).filter(([id]) => properties.some((one) => one.id === id)));
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bare, setBare] = useState(false);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const squad = state.squads.find((one) => one.id === squadOfValue(agentId));
  const agent = state.agents.find((one) => one.id === (squad?.leaderId ?? agentId));
  // An archived project takes no new task, so one named by the preset or archived meanwhile is let go.
  const ordered = useOrderedProjects();
  const projects = offered(ordered, projectId || null).filter((one) => !one.archived);
  const project = projects.find((one) => one.id === projectId);
  const allowed = useAllowed(project?.id);
  const statusItems = useStatusItems(allowed, projectId === "" ? null : projectId);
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
  const edit = (next: { title: string; description: string }): void => {
    if (next.title.trim() !== "") setBare(false);
    setDraft(next);
    keep({ ...(next.title !== draft.title && { title: next.title }), ...(next.description !== draft.description && { description: next.description }) });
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
      ...(Object.keys(set).length > 0 && { properties: set }),
    });
    setBusy(false);
    if (made === null) return;
    if ("twin" in made) return setTwin(made);
    store.uploads.sent(slot, files.ids);
    writeDraft(key, null);
    toast("ok", `${taskKey(made)} created`, [
      { label: "Open", href: href.task(made.id) },
      {
        label: "Create another",
        onPress: () => ui.newTask({ status, ...(preset.parentId !== undefined && { parentId: preset.parentId }), ...(project !== undefined && { projectId: project.id }), ...(agentId !== "" && { agentId }), ...(chosen.length > 0 && { labelIds: chosen }), ...(Object.keys(set).length > 0 && { properties: set }), title: "" }),
      },
    ]);
    onClose();
  };

  const parent = preset.parentId === undefined ? undefined : state.tasks.find((one) => one.id === preset.parentId);
  const ways = preset.parentId === undefined && (
    <Segments label="How to make it" items={[{ value: "write", label: "Write it" }, { value: "ask", label: "Ask an agent" }]} value={asking ? "ask" : "write"} onChange={(next) => setAsking(next === "ask")} />
  );
  if (asking) return <AskAgent tabs={ways} preset={preset} onClose={onClose} />;

  const hidden: MenuItem[] = CREATE_FIELDS.filter((one) => !show[one] && (one !== "labels" || state.labels.length > 0)).map((one) => ({
    kind: "act",
    label: FIELD_NAME[one],
    onPick: () => setExtra([...extra, one]),
  }));
  const unset = properties.filter((one) => values[one.id] === undefined && !added.includes(one.id));
  if (unset.length > 0 && hidden.length > 0) hidden.push({ kind: "line" });
  hidden.push(
    ...unset.map((one): MenuItem => ({
      kind: "act",
      label: one.name,
      icon: TYPE_ICON[one.type],
      onPick: () => {
        setAdded([...added, one.id]);
        if (one.type === "checkbox") changeValues((now) => ({ ...now, [one.id]: true }));
      },
    })),
  );
  if (hidden.length > 0) hidden.push({ kind: "line" });
  hidden.push({
    kind: "act",
    label: "Choose fields",
    onPick: () => {
      onClose();
      openSetting({ section: "preferences", setting: "Fields shown when creating a task" });
    },
  });
  const chips = (
    <>
      {show.status && (
        <QuietPick
          look="chip"
          label="Status"
          value={status}
          items={statusItems}
          onChange={(next) => (setStatus(next), keep({ status: next }))}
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
          items={[{ value: "", label: "No project" }, ...projectItems(projects)]}
          onChange={(next) => (setProjectId(next), keep({ projectId: next }))}
          search={projects.length > 7}
          trigger={
            <>
              {project === undefined ? <Icon as={Folder} size={14} className="shrink-0 text-faint" /> : <ProjectIcon project={project} size={14} />}
              <span className="max-w-64 truncate">{project?.name ?? "Project"}</span>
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
          onChange={(next) => (setPriority(next), keep({ priority: next }))}
          trigger={
            <>
              <PriorityMark priority={priority} />
              <span className="truncate">{priority === "none" ? "Priority" : PRIORITY_NAME[priority]}</span>
            </>
          }
        />
      )}
      {show.labels && state.labels.length > 0 && <LabelsChip labels={state.labels} chosen={chosen} onChange={(next) => (setLabelIds(next), keep({ labelIds: next }))} />}
      {show.start && <DayChip name="Start" value={startOn} onChange={(next) => (setStartOn(next), keep({ startOn: next }))} open={extra.includes("start")} />}
      {show.due && <DayChip name="Due" value={dueOn} onChange={(next) => (setDueOn(next), keep({ dueOn: next }))} open={extra.includes("due")} />}
      {properties.filter((one) => values[one.id] !== undefined || added.includes(one.id)).map((one) => (
        <PropertyChip
          key={one.id}
          property={one}
          value={values[one.id]}
          asked={added.includes(one.id) && values[one.id] === undefined && one.type !== "checkbox"}
          onChange={(next) =>
            changeValues((now) => {
              const { [one.id]: _gone, ...rest } = now;
              return next === null ? rest : { ...rest, [one.id]: next };
            })
          }
        />
      ))}
      <MoreChip items={hidden} />
      <AttachButton chip onPick={attach} disabled={busy} />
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
              onChange={(next) => (setAgentId(next), keep({ agentId: next }))}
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
          <KitButton wide kind="finish" type="submit" disabled={held} busy={busy}>
            <Inline gap="xs">
              <span>{agent === undefined ? "Create task" : "Create and start"}</span>
              <span aria-hidden className="text-2xs [@media(pointer:coarse)]:hidden">{SHORTCUT}</span>
            </Inline>
          </KitButton>
          {shownKept && <FootActs cancel={{ label: "Clear", onPress: clear }} />}
        </>
      }
      over={target.over}
      handlers={target.handlers}
      onSubmit={() => void create()}
    />
  );
}
