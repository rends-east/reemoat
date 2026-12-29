import { ActionMenu, Button as KitButton, FootActs, IconButton, Inline, MarkButton } from "@reemoat/ui";
import { CalendarDays, Folder, FolderOpen, Lock, MoreHorizontal, UserRound, Users, Workflow } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Icon, type DropdownItem } from "../../ui/bits";
import { Popover } from "../../ui/kit/Popover";
import { QuietPick } from "../../ui/kit/QuietPick";
import type { NewProjectFields } from "../api";
import { assigneeItems } from "../board/Assign";
import { SHORTCUT, DayChip, CHIP } from "../board/Chips";
import { projectDraftKey, readDraft, writeDraft } from "../board/draft";
import { Sheet } from "../board/Sheet";
import { useApp } from "../context";
import { EmojiPicker } from "../emoji/EmojiPicker";
import { repoName } from "../git/model";
import { PRIORITY_NAME, PriorityMark } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PROJECT_STATUSES, type Access, type PlaceBody, type Priority, type ProjectStatus } from "../types";
import { AccessDialog, ACCESS_CHOICE } from "./AccessDialog";
import { LeadName, type Lead } from "./fields";
import { flat } from "./folders";
import { folderName, PlaceDialog } from "./PlaceDialog";
import { ProjectIcon } from "./ProjectIcon";
import { RepoChip, type PickedRepo } from "./RepoChip";
import { projectRefusal, PROJECT_STATUS_NAME } from "./words";

type Extra = "leadId" | "startOn" | "dueOn" | "folderId";

interface Draft {
  icon: string | null;
  name: string;
  description: string;
  access: Access;
  status: ProjectStatus;
  priority: Priority;
  leadType: Lead["leadType"];
  leadId: string | null;
  startOn: string | null;
  dueOn: string | null;
  processId: string | null;
  folderId: string | null;
  repos: PickedRepo[];
  place: PlaceBody | null;
  people: string[];
}

const BLANK: Draft = { icon: null, name: "", description: "", access: "workspace", status: "planned", priority: "none", leadType: null, leadId: null, startOn: null, dueOn: null, processId: null, folderId: null, repos: [], place: null, people: [] };

const written = (draft: Partial<Draft>): Partial<Draft> | null => {
  const kept = Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(BLANK[key as keyof Draft])));
  return Object.keys(kept).length === 0 ? null : kept;
};

/** Made in one write with all that it needs, and then opened on its Overview. What was typed is kept until it is. */
export function NewProject({ folderId, onClose }: { folderId?: string; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const me = state.me?.id ?? "";
  const role = state.workspace?.role;
  const key = projectDraftKey(state.workspace?.id ?? "", me);
  const [kept] = useState(() => readDraft<Draft>(key));
  const own = useRef<Partial<Draft>>(kept ?? {});
  const preset: Partial<Draft> = folderId === undefined ? {} : { folderId };
  const [draft, setDraft] = useState<Draft>(() => ({ ...BLANK, ...kept, ...preset }));
  const [shownKept, setShownKept] = useState(kept !== null);
  const [bare, setBare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ at: number; words: string } | null>(null);
  const [access, setAccess] = useState(false);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState<Extra | null>(null);
  const [menu, setMenu] = useState(false);
  const [placing, setPlacing] = useState(false);
  const more = useRef<HTMLDivElement | null>(null);
  const added = useRef<HTMLSpanElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const iconButton = useRef<HTMLButtonElement | null>(null);
  const set = (patch: Partial<Draft>): void => {
    own.current = { ...own.current, ...patch };
    writeDraft(key, written(own.current));
    setDraft((held) => ({ ...held, ...patch }));
  };
  useEffect(() => void store.loadProcesses(), [store]);
  const clear = (): void => {
    own.current = {};
    writeDraft(key, null);
    setDraft({ ...BLANK, ...preset });
    setShownKept(false);
    setFailed(null);
    setError(null);
  };

  const boss = rightsOf(role).people;
  const processes = state.processes ?? [];
  // A process is for an owner, an admin, or whoever will lead the project.
  const mayProcess = boss || (draft.leadType === "person" && draft.leadId === me);
  const folders = flat(state.folders);
  const mine = state.machines.filter((one) => one.mine);
  // A kept draft may name a machine that is gone.
  const local = mine.some((one) => one.id === draft.place?.machineId) ? draft.place : null;
  const others = draft.people.filter((id) => id !== me && state.members.some((one) => one.userId === id));
  const listed = draft.access === "private" ? [me, ...others] : others;

  const create = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (busy || w === undefined) return;
    if (draft.name.trim() === "") {
      setBare(true);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    setFailed(null);
    const fields: NewProjectFields = {
      icon: draft.icon,
      description: draft.description,
      status: draft.status,
      priority: draft.priority,
      leadType: draft.leadType,
      leadId: draft.leadId,
      startOn: draft.startOn,
      dueOn: draft.dueOn,
      ...(draft.leadType === "agent" && { openLead: true }),
      ...(draft.repos.length > 0 && { repos: draft.repos }),
      ...(local !== null && { places: [local] }),
      ...(mayProcess && draft.processId !== null && processes.some((one) => one.id === draft.processId) && { processId: draft.processId }),
      ...(draft.folderId !== null && folders.some((one) => one.folder.id === draft.folderId) && { folderId: draft.folderId }),
      // Adding to an open project is for an owner or admin.
      ...(others.length > 0 && (draft.access === "private" || boss) && { people: others }),
    };
    try {
      const made = await store.client.createProject(w, draft.name.trim(), draft.access, fields);
      writeDraft(key, null);
      await store.refreshPeople();
      onClose();
      go(href.project(made.id));
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
      const words = projectRefusal(cause) ?? errorText(cause);
      const told = ApiError.isApiError(cause) ? (cause.detail as { at?: unknown; field?: unknown } | null | undefined) : undefined;
      // A refused folder names its own list, so it marks no repository.
      if (told?.field === "places") return setError(`Local folder: ${words}`);
      const at = told?.at;
      const repo = typeof at === "number" ? draft.repos[at] : undefined;
      if (typeof at === "number" && repo !== undefined) setFailed({ at, words });
      setError(repo === undefined ? words : `${repoName(repo.url)}: ${words}`);
    }
  };

  const [none, ...rest] = assigneeItems(state.agents, state.members, false, false);
  const leadItems: DropdownItem<string>[] = [{ ...none!, label: "No lead" }, ...rest.map((one) => ({ ...one, description: null }))];
  const leadValue = draft.leadId === null ? "" : draft.leadType === "person" ? `person:${draft.leadId}` : draft.leadId;
  const pickLead = (next: string): void => set(next === "" ? { leadType: null, leadId: null } : next.startsWith("person:") ? { leadType: "person", leadId: next.slice("person:".length) } : { leadType: "agent", leadId: next });
  const process = processes.find((one) => one.id === draft.processId) ?? processes.find((one) => one.isDefault);
  const folder = folders.find((one) => one.folder.id === draft.folderId)?.folder;
  const accessWords = `Access: ${draft.access === "workspace" ? ACCESS_CHOICE.workspace : listed.length === 1 ? "only you" : `${listed.length} people`}`;
  // What is under "…": shown as a chip once it holds something, or while it is being picked.
  const extras: { key: Extra; label: string; icon: typeof Folder; held: boolean }[] = [
    { key: "leadId", label: "Lead", icon: UserRound, held: draft.leadId !== null },
    { key: "startOn", label: "Start", icon: CalendarDays, held: draft.startOn !== null },
    { key: "dueOn", label: "Due", icon: CalendarDays, held: draft.dueOn !== null },
    ...(folders.length > 0 ? [{ key: "folderId" as const, label: "Folder", icon: Folder, held: folder !== undefined }] : []),
  ];
  const shows = (key: Extra): boolean => extras.some((one) => one.key === key && (one.held || adding === key));
  const rest_ = extras.filter((one) => !shows(one.key));
  const add = (key: Extra): void => {
    setAdding(key);
    // A frame later: the menu that picked it is still putting the focus back.
    requestAnimationFrame(() => requestAnimationFrame(() => added.current?.querySelector("button")?.click()));
  };

  return (
    <>
      <Sheet
        title="New project"
        onClose={onClose}
        name={{ value: draft.name, onChange: (name) => (setBare(false), set({ name })), label: "Project name", placeholder: "Project name", maxLength: 120 }}
        nameRef={nameRef}
        nameLead={
          <MarkButton buttonRef={iconButton} label={draft.icon === null ? "Add an icon" : `Change the icon, ${draft.icon}`} open={picking} size={20} onClick={() => setPicking(!picking)}>
            <ProjectIcon project={draft} size={20} />
          </MarkButton>
        }
        invalid={bare}
        text={{ value: draft.description, onChange: (description) => set({ description }), label: "Description", placeholder: "Add a description…" }}
        chips={
          <>
            <RepoChip repos={draft.repos} failed={failed} onChange={(repos) => (setFailed(null), setError(null), set({ repos }))} />
            <QuietPick<ProjectStatus>
              look="chip"
              label="Status"
              value={draft.status}
              items={PROJECT_STATUSES.map((value) => ({ value, label: PROJECT_STATUS_NAME[value] }))}
              onChange={(status) => set({ status })}
              trigger={<span className="truncate">{PROJECT_STATUS_NAME[draft.status]}</span>}
            />
            <QuietPick<Priority>
              look="chip"
              label="Priority"
              value={draft.priority}
              items={(Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> }))}
              onChange={(priority) => set({ priority })}
              trigger={
                <>
                  <PriorityMark priority={draft.priority} />
                  <span className="truncate">{draft.priority === "none" ? "Priority" : PRIORITY_NAME[draft.priority]}</span>
                </>
              }
            />
            <QuietPick<string>
              look="chip"
              label="Process"
              value={process?.id ?? ""}
              items={processes.map((one) => ({ value: one.id, label: one.name }))}
              disabled={!mayProcess || process === undefined}
              onChange={(processId) => set({ processId })}
              trigger={
                <>
                  <Icon as={Workflow} size={14} className="shrink-0 text-faint" />
                  <span className="truncate">{process?.name ?? "Process"}</span>
                </>
              }
            />
            <button type="button" aria-haspopup="dialog" aria-label={accessWords} onClick={() => setAccess(true)} className={CHIP}>
              <Icon as={draft.access === "private" ? Lock : Users} size={14} className="shrink-0 text-faint" />
              <span className="truncate">{accessWords}</span>
            </button>
            {shows("leadId") && (
              <span ref={adding === "leadId" ? added : undefined} className="min-w-0">
                <QuietPick<string>
                  look="chip"
                  label="Lead"
                  value={leadValue}
                  items={leadItems}
                  search
                  onChange={(next) => (setAdding(null), pickLead(next))}
                  trigger={
                    draft.leadId === null ? (
                      <>
                        <Icon as={UserRound} size={14} className="shrink-0 text-faint" />
                        <span>Lead</span>
                      </>
                    ) : (
                      <LeadName leadType={draft.leadType} leadId={draft.leadId} />
                    )
                  }
                />
              </span>
            )}
            {(["startOn", "dueOn"] as const).map(
              (key) =>
                shows(key) && (
                  <span key={key} ref={adding === key ? added : undefined} className="min-w-0">
                    <DayChip name={key === "startOn" ? "Start" : "Due"} value={draft[key] ?? ""} onChange={(next) => (setAdding(null), set({ [key]: next === "" ? null : next }))} />
                  </span>
                ),
            )}
            {shows("folderId") && (
              <span ref={adding === "folderId" ? added : undefined} className="min-w-0">
                <QuietPick<string>
                  look="chip"
                  label="Folder"
                  value={folder?.id ?? ""}
                  items={[{ value: "", label: "No folder" }, ...folders.map(({ folder: one, depth }) => ({ value: one.id, label: `${" ".repeat(depth)}${one.name}` }))]}
                  onChange={(next) => (setAdding(null), set({ folderId: next === "" ? null : next }))}
                  trigger={
                    <>
                      <Icon as={Folder} size={14} className="shrink-0 text-faint" />
                      <span className="truncate">{folder?.name ?? "Folder"}</span>
                    </>
                  }
                />
              </span>
            )}
            {local !== null && (
              <QuietPick<"change" | "remove">
                look="chip"
                label="Local folder"
                value={null}
                items={[{ value: "change", label: "Change…" }, { value: "remove", label: "Remove" }]}
                onChange={(next) => (next === "change" ? setPlacing(true) : set({ place: null }))}
                trigger={
                  <>
                    <Icon as={FolderOpen} size={14} className="shrink-0" />
                    <span className="truncate">{`${local.label ?? folderName(local.path)} on ${mine.find((one) => one.id === local.machineId)?.name}`}</span>
                  </>
                }
              />
            )}
            {(rest_.length > 0 || (mine.length > 0 && local === null)) && (
              <div ref={more}>
                <IconButton icon={MoreHorizontal} label="More fields" size="sm" expanded={menu} haspopup="menu" onClick={() => setMenu(!menu)} />
              </div>
            )}
            {menu && (
              <ActionMenu
                anchor={more}
                label="More fields"
                items={[
                  ...rest_.map((one) => ({ kind: "act" as const, label: one.label, icon: one.icon, onPick: () => add(one.key) })),
                  ...(mine.length > 0 && local === null ? [{ kind: "act" as const, label: "Local folder", icon: FolderOpen, onPick: () => setPlacing(true) }] : []),
                ]}
                onClose={() => setMenu(false)}
              />
            )}
          </>
        }
        notes={error === null ? undefined : <p role="alert" className="text-danger">{error}</p>}
        foot={
          <>
            <KitButton wide kind="finish" type="submit" busy={busy}>
              <Inline gap="xs">
                <span>Create project</span>
                <span aria-hidden className="text-2xs [@media(pointer:coarse)]:hidden">{SHORTCUT}</span>
              </Inline>
            </KitButton>
            {shownKept && <FootActs cancel={{ label: "Clear", onPress: clear }} />}
          </>
        }
        onSubmit={() => void create()}
      />
      {picking && (
        <Popover anchor={iconButton} label="Icon" width="20rem" onClose={() => setPicking(false)} initialFocus={() => null}>
          <EmojiPicker onPick={(icon) => (setPicking(false), set({ icon }))} {...(draft.icon !== null && { onRemove: () => (setPicking(false), set({ icon: null })) })} />
        </Popover>
      )}
      {placing && (
        <PlaceDialog
          machines={mine}
          old={local}
          onSave={async (place) => (set({ place }), null)}
          onClose={() => setPlacing(false)}
        />
      )}
      {access && (
        <AccessDialog
          access="workspace"
          initial={draft.access}
          people={listed}
          keep={[me, ...(draft.leadType === "person" && draft.leadId !== null ? [draft.leadId] : [])]}
          mayAccess
          mayList={(chosen) => chosen === "private" || boss}
          onSave={(next) => {
            const people = [...new Set([...listed.filter((id) => !next.drop.includes(id)), ...next.add])];
            set({ access: next.access, people: people.filter((id) => id !== me) });
            return null;
          }}
          onClose={() => setAccess(false)}
          onInvite={onClose}
        />
      )}
    </>
  );
}
