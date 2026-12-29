import { Archive, ArchiveRestore, Bell, BellRing, ExternalLink, Folder, Link2, Pencil, Pin, PinOff, SquarePen, Trash2 } from "lucide-react";
import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ActionMenu, Input, toast } from "@reemoat/ui";
import { menuClick } from "../board/TaskMenu";
import { Button } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/menuModel";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { rightsOf } from "../roles";
import { href, shareable } from "../route";
import type { Project } from "../types";
import { DeleteProject } from "./DeleteProject";
import { FolderDialog } from "./FolderTree";
import { projectHref } from "./lastTab";
import { projectCan } from "./words";

type App = Pick<ReturnType<typeof useApp>, "store" | "ui" | "state">;

export type ProjectAsk = { what: "rename" | "file" | "delete"; project: Project };

export interface ProjectPlace {
  at: "list" | "panel" | "page";
  /** Opens what needs a window; `ProjectDialogs` draws it. */
  ask(asked: ProjectAsk): void;
  openTab(url: string): void;
  /** The panel's "Move up" and "Move down". */
  move?: readonly MenuItem[];
}

export async function setArchived({ store }: Pick<App, "store">, project: Pick<Project, "id" | "name">, archived: boolean): Promise<void> {
  await store.archiveProject(project.id, archived);
  if (store.get().projects.find((one) => one.id === project.id)?.archived !== archived) return;
  toast("ok", `${archived ? "Archived" : "Restored"} ${project.name}`, { label: "Undo", onPress: () => void store.archiveProject(project.id, !archived) }, `project:${project.id}`);
}

export function projectMenu(project: Project, app: App, place: ProjectPlace): MenuItem[] {
  const { store, state, ui } = app;
  const role = state.workspace?.role ?? "guest";
  const writes = rightsOf(role).write;
  const can = projectCan(role, state.me?.id ?? "", project);
  const pin = { type: "project" as const, id: project.id };
  const pinned = store.views.isPinned(pin);
  const following = project.following === true;
  const items: MenuItem[] = [];
  if (writes && !project.archived) items.push({ kind: "act", label: "New task", icon: SquarePen, onPick: () => ui.newTask({ projectId: project.id }) });
  items.push({ kind: "act", label: "Open in a new tab", icon: ExternalLink, onPick: () => place.openTab(shareable(projectHref(project.id))) });
  if (can.edit && place.at !== "page") items.push({ kind: "act", label: "Rename…", icon: Pencil, onPick: () => place.ask({ what: "rename", project }) });
  if (writes) items.push({ kind: "act", label: "Move to folder…", icon: Folder, onPick: () => place.ask({ what: "file", project }) });
  items.push(
    { kind: "act", label: pinned ? "Unpin" : "Pin", icon: pinned ? PinOff : Pin, onPick: () => void store.views.togglePin(pin) },
    { kind: "act", label: following ? "Following" : "Follow", icon: following ? BellRing : Bell, onPick: () => void store.follow(project.id, !following) },
    { kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(href.project(project.id)), "Link") },
  );
  if (can.edit) items.push({ kind: "act", label: project.archived ? "Restore" : "Archive", icon: project.archived ? ArchiveRestore : Archive, onPick: () => void setArchived(app, project, !project.archived) });
  items.push(...(place.move ?? []));
  if (can.remove) items.push({ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => place.ask({ what: "delete", project }) });
  return items;
}

/** The windows the menu opens; `onGone` leaves a page whose project was deleted. */
export function ProjectDialogs({ asked, onClose, onGone }: { asked: ProjectAsk | null; onClose: () => void; onGone?: () => void }): ReactNode {
  if (asked === null) return null;
  const { what, project } = asked;
  if (what === "rename") return <RenameProject project={project} onClose={onClose} />;
  if (what === "file") return <FolderDialog asking={{ what: "file", project }} onClose={onClose} />;
  return (
    <DeleteProject
      project={project}
      onClose={onClose}
      onDone={() => {
        onClose();
        onGone?.();
      }}
    />
  );
}

/** `items(project)` for any "…", `context` for a right click, and `dialogs` to draw once beside them. */
export function useProjectMenu(at: ProjectPlace["at"], onGone?: () => void) {
  const app = useApp();
  const [asked, ask] = useState<ProjectAsk | null>(null);
  const [pressed, press] = useState<{ x: number; y: number; project: Project; items: MenuItem[] } | null>(null);
  const link = useRef<HTMLAnchorElement | null>(null);
  const openTab = (url: string): void => {
    if (link.current === null) return;
    link.current.href = url;
    link.current.click();
  };
  const items = (project: Project, move?: readonly MenuItem[]): MenuItem[] => projectMenu(project, app, { at, ask, openTab, ...(move !== undefined && { move }) });
  return {
    items,
    context: (event: MouseEvent, project: Project, move?: readonly MenuItem[]): void => {
      // A carried row has taken the press already; Shift asks for the browser's own menu.
      if (!event.defaultPrevented && !event.shiftKey) menuClick(event, (point) => press({ ...point, project, items: items(project, move) }));
    },
    dialogs: (
      <>
        {pressed !== null && <ActionMenu at={pressed} label={`Actions for ${pressed.project.name}`} items={pressed.items} onClose={() => press(null)} />}
        <a ref={link} target="_blank" rel="noopener noreferrer" hidden aria-hidden="true" tabIndex={-1} />
        <ProjectDialogs asked={asked} onClose={() => ask(null)} {...(onGone !== undefined && { onGone })} />
      </>
    ),
  };
}

function RenameProject({ project, onClose }: { project: Project; onClose: () => void }): ReactNode {
  const { store } = useApp();
  const [name, setName] = useState(project.name);
  const off = name.trim() === "";
  const save = async (): Promise<void> => {
    if (off) return;
    if (name.trim() === project.name || (await store.patchProject(project.id, { name: name.trim() }))) onClose();
  };
  return (
    <Modal title="Rename project" onClose={onClose} footer={<Button size="sm" tone="finish" disabled={off} onClick={() => void save()}>Save</Button>}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Input autoFocus label="Project name" maxLength={120} value={name} onChange={setName} />
      </form>
    </Modal>
  );
}
