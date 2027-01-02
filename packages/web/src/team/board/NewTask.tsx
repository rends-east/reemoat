import { openSetting } from "../settings/SettingsMenu";
import { Folder } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button as KitButton, Tabs, type DayFieldSpan } from "@reemoat/ui";
import { spanChange, type SpanSide } from "../../ui/kit/days";
import { Icon } from "../../ui/bits";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useAllowed, useStepWords } from "../processes/hooks";
import { processFor } from "../processes/model";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { pastedName } from "../../attach";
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
import { useAskAgent } from "./AskAgent";
import { AssigneeLabel, assigneeItems, assigneePatch, PERSON } from "./Assign";
import { DayChip, LabelsChip, Line, MoreChip } from "./Chips";
import { Sheet } from "./Sheet";
import { TwinNotice } from "./TwinNotice";

interface Draft {
  title?: string;
  description?: string;
  status?: TaskStatus;
  agentId?: string;
  personId?: string;
  personIds?: string[];
  projectId?: string;
  priority?: Priority;
  labelIds?: string[];
  startOn?: string;
  dueOn?: string;
  values?: PropertyValues;
  pictures?: { id: string; at: number }[];
}

const empty = (value: unknown): boolean => value === "" || value === "none" || value === "todo" || (typeof value === "object" && value !== null && Object.keys(value).length === 0);
const written = (draft: Draft): Draft | null => {
  const kept = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined && !empty(value)));
  return Object.keys(kept).length === 0 ? null : kept;
};

const PICTURE_KEPT_MS = 23 * 3_600_000;

const FIELD_NAME: Record<CreateField, string> = { status: "Status", project: "Project", priority: "Priority", labels: "Labels", start: "Start date", due: "Due date" };

export function NewTask({ preset, onClose }: { preset: { status?: TaskStatus; parentId?: string; projectId?: string; agentId?: string; personId?: string; labelIds?: string[]; title?: string; ask?: string; properties?: PropertyValues }; onClose: () => void }): ReactNode {
  const { store, state, ui } = useApp();
  const [asking, setAsking] = useState(preset.ask !== undefined);
  const [twin, setTwin] = useState<Twin | null>(null);
  const ask = useAskAgent(preset, onClose);
  const key = taskDraftKey(state.workspace?.id ?? "", state.me?.id ?? "");
  const [kept] = useState(() => readDraft<Draft>(key));
  const own = useRef<Draft>(kept ?? {});
  const [shownKept, setShownKept] = useState(kept !== null);
  const [draft, setDraft] = useState(() => ({ title: preset.title ?? kept?.title ?? "", description: kept?.description ?? "" }));
  const [picked, setStatus] = useState<TaskStatus>(preset.status ?? kept?.status ?? "todo");
  const statuses = useStatuses();
  const [agentId, setAgentId] = useState(preset.personId === undefined ? (preset.agentId ?? kept?.agentId ?? "") : "");
  const [person, setPerson] = useState(preset.personId ?? (preset.agentId === undefined ? (kept?.personId ?? kept?.personIds?.[0] ?? "") : ""));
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
    setAgentId(preset.personId === undefined ? (preset.agentId ?? "") : "");
    setPerson(preset.personId ?? "");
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
  const ordered = useOrderedProjects();
  const who = state.members.some((one) => one.userId === person) ? person : "";
  const assignTo = (next: string): void => {
    const nextPerson = next.startsWith(PERSON) ? next.slice(PERSON.length) : "";
    const nextAgent = nextPerson === "" ? next : "";
    setPerson(nextPerson);
    setAgentId(nextAgent);
    keep({ agentId: nextAgent, personId: nextPerson, personIds: undefined });
  };
  const projects = offered(ordered, projectId || null).filter((one) => !one.archived);
  const project = projects.find((one) => one.id === projectId);
  const allowed = useAllowed(project?.id);
  const statusItems = useStatusItems(allowed, projectId === "" ? null : projectId);
  const status = allowed.some((one) => one.key === picked) ? picked : "todo";
  const step = project === undefined || agentId !== "" || who !== "" ? undefined : processFor(state.processes, state.projects, project.id)?.steps.find((one) => one.status === status);
  const handedTo = useStepWords(project?.id, step);
  const shelved = state.projects.find((one) => one.id === projectId && one.archived);
  const w = state.workspace?.id ?? "";
  const slot = `reemoat.team.new.${w}`;
  const uploads = useUploads(slot);
  const [placing, setPlacing] = useState(0);
  const sent = sendable(uploads);
  const files = { ...sent, waiting: sent.waiting || placing > 0 };
  const attach = (chosen: File[]): void => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES });
  const target = useFileTarget(attach);
  const pictures = {
    keep: async (file: File) => {
      setPlacing((now) => now + 1);
      try {
        const kept = await store.client.uploadFile(w, file, pastedName(file.name, file.type, Date.now()), () => {}, new AbortController().signal);
        keep({ pictures: [...(own.current.pictures ?? []), { id: kept.id, at: Date.now() }] });
        return kept;
      } finally {
        setPlacing((now) => now - 1);
      }
    },
    rest: attach,
  };
  const held = busy || files.waiting || files.failed;
  const edit = (next: { title: string; description: string }): void => {
    if (next.title.trim() !== "") setBare(false);
    setDraft(next);
    keep({ ...(next.title !== draft.title && { title: next.title }), ...(next.description !== draft.description && { description: next.description }) });
  };

  const chosen = labelIds.filter((id) => state.labels.some((one) => one.id === id));

  const dates = (side: SpanSide): DayFieldSpan => ({
    start: startOn === "" ? null : startOn,
    due: dueOn === "" ? null : dueOn,
    side,
    onPick: (which, day) => {
      const next = spanChange({ start: startOn === "" ? null : startOn, due: dueOn === "" ? null : dueOn }, which, day);
      if (next.start !== undefined) setStartOn(next.start ?? "");
      if (next.due !== undefined) setDueOn(next.due ?? "");
      keep({ ...(next.start !== undefined && { startOn: next.start ?? "" }), ...(next.due !== undefined && { dueOn: next.due ?? "" }) });
    },
  });

  const fields = usePrefs().createFields;
  const [extra, setExtra] = useState<readonly CreateField[]>([]);
  const opened = useRef<HTMLSpanElement | null>(null);
  const [asked, setAsked] = useState<CreateField | null>(null);
  useEffect(() => {
    if (asked === null) return;
    const frame = requestAnimationFrame(() => {
      setAsked(null);
      opened.current?.querySelector("button")?.click();
    });
    return () => cancelAnimationFrame(frame);
  }, [asked]);
  const marked = (field: CreateField) => (asked === field ? opened : undefined);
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
    const placed = (own.current.pictures ?? []).filter((one) => Date.now() - one.at < PICTURE_KEPT_MS && draft.description.includes(`attachment://${one.id}`)).map((one) => one.id);
    const fileIds = [...files.ids, ...placed];
    const made = await store.createOrTwin({
      ...(allowDuplicate && { allowDuplicate }),
      title,
      description: draft.description,
      status,
      ...(agentId !== "" && (assigneePatch(agentId) as { agentId?: string; squadId?: string })),
      ...(who !== "" && { personId: who }),
      ...(project !== undefined && { projectId: project.id }),
      ...(preset.parentId !== undefined && { parentId: preset.parentId }),
      ...(fileIds.length > 0 && { fileIds }),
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
        onPress: () => ui.newTask({ status, ...(preset.parentId !== undefined && { parentId: preset.parentId }), ...(project !== undefined && { projectId: project.id }), ...(agentId !== "" && { agentId }), ...(who !== "" && { personId: who }), ...(chosen.length > 0 && { labelIds: chosen }), ...(Object.keys(set).length > 0 && { properties: set }), title: "" }),
      },
    ]);
    onClose();
  };

  const parent = preset.parentId === undefined ? undefined : state.tasks.find((one) => one.id === preset.parentId);
  const ways = preset.parentId === undefined ? (
    <Tabs bare label="How to make it" items={[{ value: "write", label: "Write manually" }, { value: "ask", label: "Ask an agent" }]} value={asking ? "ask" : "write"} onChange={(next) => setAsking(next === "ask")} />
  ) : undefined;
  const hidden: MenuItem[] = CREATE_FIELDS.filter((one) => !show[one] && (one !== "labels" || state.labels.length > 0)).map((one) => ({
    kind: "act",
    label: FIELD_NAME[one],
    onPick: () => {
      setExtra([...extra, one]);
      setAsked(one);
    },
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
      openSetting({ section: "preferences", setting: "Fields in a new task" });
    },
  });
  const chips = (
    <>
      {show.status && (
        <span ref={marked("status")} className="flex min-w-0">
          <QuietPick
            look="chip"
            label="Status"
            value={status}
            items={statusItems}
            onChange={(next) => (setStatus(next), keep({ status: next }))}
            trigger={
              <>
                <StatusMark status={status} size={12} />
                <span className="truncate">{statusName(statuses, status)}</span>
              </>
            }
          />
        </span>
      )}
      {show.project && (
        <span ref={marked("project")} className="flex min-w-0">
          <QuietPick
            look="chip"
            label="Project"
            value={project?.id ?? ""}
            items={[{ value: "", label: "No project" }, ...projectItems(projects)]}
            onChange={(next) => (setProjectId(next), keep({ projectId: next }))}
            search={projects.length > 7}
            trigger={
              <>
                {project === undefined ? <Icon as={Folder} size={12} className="shrink-0 text-faint" /> : <ProjectIcon project={project} size={12} />}
                <span className="max-w-64 truncate">{project?.name ?? "Project"}</span>
              </>
            }
          />
        </span>
      )}
      {show.priority && (
        <span ref={marked("priority")} className="flex min-w-0">
          <QuietPick
            look="chip"
            label="Priority"
            value={priority}
            items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} size={12} /> }))}
            onChange={(next) => (setPriority(next), keep({ priority: next }))}
            trigger={
              <>
                <PriorityMark priority={priority} size={12} />
                <span className="truncate">{priority === "none" ? "Priority" : PRIORITY_NAME[priority]}</span>
              </>
            }
          />
        </span>
      )}
      {show.labels && state.labels.length > 0 && (
        <span ref={marked("labels")} className="flex min-w-0">
          <LabelsChip labels={state.labels} chosen={chosen} onChange={(next) => (setLabelIds(next), keep({ labelIds: next }))} />
        </span>
      )}
      {show.start && <DayChip name="Start" value={startOn} onChange={(next) => (setStartOn(next), keep({ startOn: next }))} open={extra.includes("start")} span={dates("start")} />}
      {show.due && <DayChip name="Due" value={dueOn} onChange={(next) => (setDueOn(next), keep({ dueOn: next }))} open={extra.includes("due")} span={dates("due")} />}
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
      <AttachButton chip onPick={attach} disabled={busy} />
      <MoreChip items={hidden} />
    </>
  );

  const writing: Omit<ComponentProps<typeof Sheet>, "title" | "tabs" | "wide" | "onWide" | "onClose"> = {
    who: (
      <Line name="Assignee">
        <QuietPick
          look="plain"
          label="Assign to"
          value={who === "" ? agentId : `${PERSON}${who}`}
          search
          items={assigneeItems(state.agents, state.members, false, true, state.squads, state).map((one) => (one.value === "" ? { ...one, label: "Nobody yet" } : one))}
          onChange={assignTo}
          trigger={agent === undefined && who === "" ? <span>Nobody yet</span> : <AssigneeLabel agent={agent} people={who === "" ? [] : [who]} {...(squad !== undefined && { squad })} />}
        />
      </Line>
    ),
    name: { value: draft.title, onChange: (title) => edit({ ...draft, title }), label: "Title", placeholder: "Task title", maxLength: 500 },
    nameRef,
    invalid: bare,
    text: { value: draft.description, onChange: (description) => edit({ ...draft, description }), label: "Description", placeholder: "Add a description…", rich: { pictures } },
    under: (
      <>
        <UploadChips slot={slot} items={uploads} />
        {(files.waiting || files.failed) && (
          <p role="status" className="text-xs text-muted">
            {files.waiting ? "Creating waits for the files to upload." : "Retry or remove the file that failed first."}
          </p>
        )}
      </>
    ),
    chips,
    notes: (
      <>
        {shelved !== undefined && <p role="status">{shelved.name} is archived, so the task will be in no project.</p>}
        {handedTo !== null && <p role="status">The process hands a task in {statusName(statuses, status)} to {handedTo} as soon as it is created.</p>}
        {twin !== null && <TwinNotice twin={twin.twin} onOpen={onClose} onAnyway={() => void create(true)} />}
      </>
    ),
    foot: (
      <>
        <KitButton wide kind="finish" shortcut="send" type="submit" disabled={held || draft.title.trim() === ""} busy={busy}>
          {agent === undefined ? "Create task" : "Create and start"}
        </KitButton>
      </>
    ),
    over: target.over,
    handlers: target.handlers,
    onSubmit: () => void create(),
  };

  return (
    <Sheet
      title={preset.parentId === undefined ? "New task" : `New subtask of ${parent === undefined ? "a task" : taskKey(parent)}`}
      tabs={ways}
      slim
      wide={wide}
      {...(shownKept && { onClear: clear })}
      onWide={() => setWide(!wide)}
      onClose={onClose}
      {...(asking ? ask : writing)}
    />
  );
}
