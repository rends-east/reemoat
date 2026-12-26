import { ChevronRight, Folder } from "lucide-react";
import { useState, useSyncExternalStore, type DragEvent, type ReactNode } from "react";
import { Button, FIELD, Icon, RowAction, RowMenu } from "../../ui/bits";
import { useApp } from "../context";
import { Modal } from "../parts";
import { rightsOf } from "../roles";
import type { Project, ProjectFolder } from "../types";
import { deleteWords, flat, readShut, shelve, writeShut, type Shelf } from "./folders";

/** What a dragged project carries. */
const DRAGGED = "application/x-reemoat-project";

const storage = (): Storage | null => (typeof window === "undefined" ? null : window.localStorage);

let turns = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useShut(workspace: string): { shut: string[]; toggle: (id: string) => void } {
  useSyncExternalStore(subscribe, () => turns, () => turns);
  const shut = readShut(storage(), workspace);
  return {
    shut,
    toggle: (id) => {
      writeShut(storage(), workspace, shut.includes(id) ? shut.filter((one) => one !== id) : [...shut, id]);
      turns += 1;
      for (const listener of listeners) listener();
    },
  };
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

/** Folders that open and close, then the projects of the same level. */
export function FolderTree({ projects, row, className = "" }: { projects: Project[]; row: (project: Project, menu: ReactNode) => ReactNode; className?: string }): ReactNode {
  const { state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const { shut, toggle } = useShut(state.workspace?.id ?? "");
  const [asking, setAsking] = useState<Asking | null>(null);
  // A guest is told of no folders.
  const folders = state.folders;
  const level = (shelf: Shelf, depth: number): ReactNode => (
    <>
      {shelf.folders.map((branch) => {
        const open = !shut.includes(branch.folder.id);
        return (
          <li key={branch.folder.id}>
            <FolderRow folder={branch.folder} depth={depth} open={open} writes={writes} onToggle={() => toggle(branch.folder.id)} ask={setAsking} />
            {open && <ul>{level(branch, depth + 1)}</ul>}
          </li>
        );
      })}
      {shelf.projects.map((project) => (
        <li key={project.id} style={{ paddingLeft: depth * 12 }}>
          {row(
            project,
            writes && folders.length > 0 && (
              <RowMenu label={`Folder of ${project.name}`}>
                {(close) => (
                  <RowAction
                    label="Move to folder…"
                    onClick={() => {
                      close();
                      setAsking({ what: "file", project });
                    }}
                  />
                )}
              </RowMenu>
            ),
          )}
        </li>
      ))}
    </>
  );
  return (
    <>
      <ul className={className}>{level(shelve(folders, projects), 0)}</ul>
      {asking !== null && <FolderDialog asking={asking} onClose={() => setAsking(null)} />}
    </>
  );
}

function FolderRow({ folder, depth, open, writes, onToggle, ask }: { folder: ProjectFolder; depth: number; open: boolean; writes: boolean; onToggle: () => void; ask: (asking: Asking) => void }): ReactNode {
  const drop = useDrop(folder.id);
  const item = (close: () => void, words: string, asking: Asking): ReactNode => (
    <RowAction
      label={words}
      onClick={() => {
        close();
        ask(asking);
      }}
    />
  );
  return (
    <div {...(writes ? drop.on : {})} style={{ paddingLeft: depth * 12 }} className={`flex items-center rounded-md ${drop.over ? "outline-2 outline-edge-strong" : ""}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="tap flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-raised [@media(pointer:coarse)]:min-h-11">
        <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />
        <Icon as={Folder} size={14} className="text-muted" />
        <span className="min-w-0 flex-1 truncate">{folder.name}</span>
      </button>
      {writes && (
        <RowMenu label={`Folder ${folder.name}`}>
          {(close) => (
            <>
              {item(close, "New folder inside", { what: "new", parentId: folder.id })}
              {item(close, "Rename", { what: "rename", folder })}
              {item(close, "Move to…", { what: "move", folder })}
              {item(close, "Delete", { what: "delete", folder })}
            </>
          )}
        </RowMenu>
      )}
    </div>
  );
}

/** The one menu that makes a first folder. */
export function NewFolderMenu(): ReactNode {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <RowMenu label="Project list">
        {(close) => (
          <RowAction
            label="New folder"
            onClick={() => {
              close();
              setAsking(true);
            }}
          />
        )}
      </RowMenu>
      {asking && <FolderDialog asking={{ what: "new", parentId: null }} onClose={() => setAsking(false)} />}
    </>
  );
}

export function FolderDialog({ asking, onClose }: { asking: Asking; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [name, setName] = useState(asking.what === "rename" ? asking.folder.name : "");
  const done = async (work: (w: string) => Promise<unknown>): Promise<void> => {
    if (await store.changeFolders(work)) onClose();
  };
  if (asking.what === "new" || asking.what === "rename") {
    const save = (): void => {
      if (name.trim() === "") return;
      void done((w) => (asking.what === "new" ? store.client.createProjectFolder(w, name.trim(), asking.parentId) : store.client.renameProjectFolder(w, asking.folder.id, name.trim())));
    };
    return (
      <Modal title={asking.what === "new" ? "New folder" : "Rename folder"} onClose={onClose} footer={<Button size="sm" tone="primary" disabled={name.trim() === ""} onClick={save}>Save</Button>}>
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
      <Modal title={`Delete “${asking.folder.name}”?`} onClose={onClose} footer={<Button size="sm" tone="primary" onClick={() => void done((w) => store.client.deleteProjectFolder(w, asking.folder.id))}>Delete</Button>}>
        <p className="text-sm">{deleteWords(state.folders, state.projects, asking.folder)}</p>
      </Modal>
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
    </Modal>
  );
}
