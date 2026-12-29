import { ArrowDown, ArrowUp, Folder, FolderPlus, Move, Pencil, SquarePen, Trash2 } from "lucide-react";
import { Fragment, useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { PanelItem, PanelRow, Confirm, Text, useReorder, type Pressable } from "@reemoat/ui";
import type { MenuItem } from "../../ui/kit/menuModel";
import { RowActions } from "../../ui/kit/RowActions";
import { Button, FIELD, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { useViews } from "../views/box";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import type { Project, ProjectFolder } from "../types";
import { arranged, deleteWords, flat, readOpen, readShut, shelve, writeOpen, writeShut, type Shelf } from "./folders";
import { NewProject } from "./NewProject";
import { ordered, withShelf } from "./order";

/** What a dragged project carries on the projects page, which still drags by the platform. */
const DRAGGED = "application/x-reemoat-project";

const storage = (): Storage | null => (typeof window === "undefined" ? null : window.localStorage);

let turns = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function useRemembered(read: typeof readShut, write: typeof writeShut, workspace: string): { ids: string[]; toggle: (id: string) => void } {
  useSyncExternalStore(subscribe, () => turns, () => turns);
  const ids = read(storage(), workspace);
  return {
    ids,
    toggle: (id) => {
      write(storage(), workspace, ids.includes(id) ? ids.filter((one) => one !== id) : [...ids, id]);
      turns += 1;
      for (const listener of listeners) listener();
    },
  };
}

export function useShut(workspace: string): { shut: string[]; toggle: (id: string) => void } {
  const { ids, toggle } = useRemembered(readShut, writeShut, workspace);
  return { shut: ids, toggle };
}

export function useOpenProjects(workspace: string): { open: string[]; toggle: (id: string) => void } {
  const { ids, toggle } = useRemembered(readOpen, writeOpen, workspace);
  return { open: ids, toggle };
}

/** The projects, or those given, in the person's order: the one every list and picker of them uses. */
export function useOrderedProjects(projects?: readonly Project[]): Project[] {
  const { store, state } = useApp();
  const order = useViews(store.views).preferences.projects;
  return arranged(state.folders, projects ?? state.projects, order);
}

export type Asking =
  | { what: "new"; parentId: string | null }
  | { what: "rename"; folder: ProjectFolder }
  | { what: "move"; folder: ProjectFolder }
  | { what: "delete"; folder: ProjectFolder }
  | { what: "file"; project: Project };

/** Where a dragged project may be let go; `folderId` null is out of every folder. */
export function useDrop(folderId: string | null): { over: boolean; on: { onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void } } {
  const { store } = useApp();
  const [over, setOver] = useState(false);
  return {
    over,
    on: {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes(DRAGGED)) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (event) => {
        const projectId = event.dataTransfer.getData(DRAGGED);
        setOver(false);
        if (projectId === "") return;
        event.preventDefault();
        void store.changeFolders((w) => store.client.fileProject(w, projectId, folderId));
      },
    },
  };
}

export const draggedProject = (project: Project, writes: boolean): { draggable: boolean; onDragStart: (e: DragEvent) => void } => ({
  draggable: writes,
  onDragStart: (event) => event.dataTransfer.setData(DRAGGED, project.id),
});

export interface ProjectRowParts {
  /** "Move up" and "Move down", for who may order. */
  move: MenuItem[];
  depth: 0 | 1 | 2 | 3 | 4;
  drag: Pressable;
  /** Where the carried row would go, said in its note place; null while it is not carried or not over a place. */
  heldOver: string | null;
}

/** Folders that open and close, then the projects of the same level in the person's order. `row` draws a project at a depth, and is given what moves it. */
export function FolderTree({
  projects,
  order,
  onOrder,
  row,
}: {
  projects: Project[];
  order: readonly string[];
  onOrder: (next: string[]) => void;
  row: (project: Project, parts: ProjectRowParts) => ReactNode;
}): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const { shut, toggle } = useShut(state.workspace?.id ?? "");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [making, setMaking] = useState<string | null>(null);
  // A guest is told of no folders.
  const folders = state.folders;
  const at = (depth: number): 0 | 1 | 2 | 3 | 4 => Math.min(4, depth) as 0 | 1 | 2 | 3 | 4;
  const level = (shelf: Shelf, depth: number): ReactNode => (
    <>
      {shelf.folders.map((branch) => {
        const open = !shut.includes(branch.folder.id);
        return (
          <Fragment key={branch.folder.id}>
            <FolderRow folder={branch.folder} depth={at(depth)} open={open} writes={writes} onToggle={() => toggle(branch.folder.id)} ask={setAsking} newProject={setMaking} />
            {open && level(branch, depth + 1)}
          </Fragment>
        );
      })}
      <Shelved projects={ordered(shelf.projects, order)} order={order} onOrder={onOrder} depth={at(depth)} writes={writes} row={row} />
    </>
  );
  return (
    <>
      {level(shelve(folders, projects), 0)}
      {asking !== null && <FolderDialog asking={asking} onClose={() => setAsking(null)} />}
      {making !== null && <NewProject folderId={making} onClose={() => setMaking(null)} />}
    </>
  );
}

/** The projects of one folder: they move among themselves, and onto a folder or the heading to be filed. */
function Shelved({ projects, order, onOrder, depth, writes, row }: {
  projects: Project[];
  order: readonly string[];
  onOrder: (next: string[]) => void;
  depth: 0 | 1 | 2 | 3 | 4;
  writes: boolean;
  row: (project: Project, parts: ProjectRowParts) => ReactNode;
}): ReactNode {
  const { store, state } = useApp();
  const folders = state.folders;
  const ids = projects.map((one) => one.id);
  const put = (next: readonly string[]): void => onOrder(withShelf(order, next));
  const reorder = useReorder({
    ids,
    enabled: writes,
    onMove: put,
    onDropOn: (id, target) => {
      const held = projects.find((one) => one.id === id);
      if (held === undefined || (held.folderId ?? "") === target) return;
      void store.changeFolders((w) => store.client.fileProject(w, id, target === "" ? null : target));
    },
  });
  return (
    <>
      {projects.map((project, index) => {
        const step = (by: -1 | 1): void => put(ids.map((_, at) => ids[at === index ? index + by : at === index + by ? index : at]!));
        const move: MenuItem[] = writes
          ? [
              { kind: "act", label: "Move up", icon: ArrowUp, disabled: index === 0, onPick: () => step(-1) },
              { kind: "act", label: "Move down", icon: ArrowDown, disabled: index === projects.length - 1, onPick: () => step(1) },
            ]
          : [];
        return (
          <PanelItem key={project.id} drag={reorder.item(project.id)}>
            {row(project, { move, depth, drag: reorder.press(project.id), heldOver: reorder.dragging === project.id && reorder.over !== null ? (reorder.over === "" ? "out of folders" : `to ${folders.find((one) => one.id === reorder.over)?.name ?? ""}`) : null })}
          </PanelItem>
        );
      })}
    </>
  );
}

function FolderRow({ folder, depth, open, writes, onToggle, ask, newProject }: { folder: ProjectFolder; depth: 0 | 1 | 2 | 3 | 4; open: boolean; writes: boolean; onToggle: () => void; ask: (asking: Asking) => void; newProject: (folderId: string) => void }): ReactNode {
  const items = (): MenuItem[] => [
    { kind: "act", label: "New project", icon: SquarePen, onPick: () => newProject(folder.id) },
    { kind: "act", label: "New folder inside", icon: FolderPlus, onPick: () => ask({ what: "new", parentId: folder.id }) },
    { kind: "act", label: "Rename", icon: Pencil, onPick: () => ask({ what: "rename", folder }) },
    { kind: "act", label: "Move to…", icon: Move, onPick: () => ask({ what: "move", folder }) },
    { kind: "line" },
    { kind: "act", label: "Delete", icon: Trash2, danger: true, onPick: () => ask({ what: "delete", folder }) },
  ];
  return (
    <PanelRow
      expanded={open}
      open={open}
      onPress={onToggle}
      sign={<Icon as={Folder} size={16} />}
      label={folder.name}
      indent={depth}
      {...(writes && { dropId: folder.id, actions: <RowActions label={`Folder ${folder.name}`} items={items} /> })}
    />
  );
}

export function FolderDialog({ asking, onClose }: { asking: Asking; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState(asking.what === "rename" ? asking.folder.name : "");
  const [naming, setNaming] = useState(false);
  const done = async (work: (w: string) => Promise<unknown>): Promise<void> => {
    if (await store.changeFolders(work)) onClose();
  };
  if (asking.what === "new" || asking.what === "rename" || naming) {
    const save = (): void => {
      if (name.trim() === "") return;
      void done(async (w) => {
        if (asking.what === "rename") return store.client.renameProjectFolder(w, asking.folder.id, name.trim());
        const made = await store.client.createProjectFolder(w, name.trim(), asking.what === "new" ? asking.parentId : null);
        if (asking.what === "file") await store.client.fileProject(w, asking.project.id, made.id);
        return made;
      });
    };
    return (
      <Modal title={asking.what === "rename" ? "Rename folder" : "New folder"} onClose={onClose} footer={<Button size="sm" tone="finish" disabled={name.trim() === ""} onClick={save}>Save</Button>}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <input autoFocus value={name} maxLength={64} aria-label="Folder name" onChange={(event) => setName(event.target.value)} className={`w-full ${FIELD}`} />
        </form>
      </Modal>
    );
  }
  if (asking.what === "delete") {
    return (
      <Confirm title={`Delete “${asking.folder.name}”?`} confirm="Delete" danger onClose={onClose} onConfirm={() => void done((w) => store.client.deleteProjectFolder(w, asking.folder.id))}>
        <Text as="p">{deleteWords(state.folders, state.projects, asking.folder)}</Text>
      </Confirm>
    );
  }
  const current = asking.what === "move" ? asking.folder.parentId : (asking.project.folderId ?? null);
  const pick = (folderId: string | null): void =>
    void done((w) => (asking.what === "move" ? store.client.moveProjectFolder(w, asking.folder.id, folderId) : store.client.fileProject(w, asking.project.id, folderId)));
  const choice = (id: string | null, words: string, depth: number): ReactNode => (
    <li key={id ?? ""} style={{ paddingLeft: depth * 12 }}>
      <button type="button" disabled={id === current} onClick={() => pick(id)} className="tap flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised disabled:text-faint">
        <span className="min-w-0 flex-1 truncate">{words}</span>
        {id === current && <span className="text-2xs">here now</span>}
      </button>
    </li>
  );
  return (
    <Modal title={`Move “${asking.what === "move" ? asking.folder.name : asking.project.name}” to`} onClose={onClose}>
      <ul>
        {choice(null, "No folder", 0)}
        {flat(state.folders, asking.what === "move" ? asking.folder.id : null).map((one) => choice(one.folder.id, one.folder.name, one.depth))}
      </ul>
      {asking.what === "file" && (
        <Button size="sm" tone="ghost" onClick={() => setNaming(true)}>
          New folder…
        </Button>
      )}
    </Modal>
  );
}
