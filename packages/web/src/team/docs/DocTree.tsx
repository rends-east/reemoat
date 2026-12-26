import { ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, FilePlus, FileText, Folder, FolderPlus, Link2, Lock, Move, Pencil, Plus, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button, Empty, FIELD, Icon, menuRow, Skeleton } from "../../ui/bits";
import type { MenuItem } from "../../ui/kit/ActionMenu";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { copy, Modal, SMALL_HEADING } from "../parts";
import { go, href, shareable } from "../route";
import { useDocs } from "./hooks";
import { parents, reordered, SORT_NAME, SORTS, titled, tree, type Branch, type Sort } from "./model";
import type { Doc, DocFolder, Visibility } from "./types";

type Item = { kind: "doc"; item: Doc } | { kind: "folder"; item: DocFolder };

interface Place {
  parentId: string | null;
  visibility: Visibility;
}

const SIDE_NAME: Record<Visibility, string> = { workspace: "Shared", private: "Private" };
const nameOf = (one: Item): string => (one.kind === "doc" ? titled(one.item.title) : one.item.name);
const parentOf = (one: Item): string | null => (one.kind === "doc" ? one.item.folderId : one.item.parentId);

function readList(value: string): string[] {
  try {
    const read = JSON.parse(value) as unknown;
    return Array.isArray(read) ? read.filter((one): one is string => typeof one === "string") : [];
  } catch {
    return [];
  }
}

export function DocTree({ openId }: { openId: string | null }): ReactNode {
  const { state } = useApp();
  return <Tree key={state.workspace?.id} openId={openId} />;
}

function Tree({ openId }: { openId: string | null }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const w = state.workspace?.id ?? "";
  const [sort, setSort] = useStored("reemoat.team.docSort", "manual");
  const [counts, setCounts] = useStored("reemoat.team.docCounts", "0");
  const [held, setHeld] = useStored(`reemoat.team.docShut.${w}`, "[]");
  const shut = readList(held);
  const setShut = (next: string[]): void => setHeld(JSON.stringify(next));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [naming, setNaming] = useState<Place | null>(null);
  const [moving, setMoving] = useState<Item | null>(null);
  const [asked, setAsked] = useState<{ words: string; act: string; danger?: boolean; run(): void } | null>(null);
  const dragged = useRef<Item | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const waiting = store.docs.waiting();
  const chosenSort: Sort = SORTS.find((one) => one === sort) ?? "manual";

  // The open document's folders are opened once; after that the person decides.
  const revealed = useRef<string | null>(null);
  const openDoc = docs.docs.find((one) => one.id === openId);
  useEffect(() => {
    if (openDoc === undefined || revealed.current === openDoc.id) return;
    revealed.current = openDoc.id;
    const above = parents(docs.folders, openDoc.folderId);
    if (above.some((one) => shut.includes(one))) setShut(shut.filter((one) => !above.includes(one)));
  }, [openDoc?.id]);

  const create = (place: Place): void =>
    void store.docs.act(async (workspace) => {
      const made = await store.client.docs.create(workspace, { folderId: place.parentId, visibility: place.visibility });
      store.docs.noted(made);
      setShut(shut.filter((one) => one !== place.parentId));
      go(href.doc(made.id));
    });

  const rename = (one: Item, name: string): void => {
    setRenaming(null);
    if (name.trim() === nameOf(one) || (one.kind === "folder" && name.trim() === "")) return;
    const session = one.kind === "doc" ? store.docs.session(one.item.id) : undefined;
    // One being written takes its new name with what is being written, not around it.
    if (session !== undefined) {
      session.edit({ title: name });
      return void session.flush();
    }
    void store.docs.act(async (workspace) => {
      if (one.kind === "folder") await store.client.docs.renameFolder(workspace, one.item.id, name.trim());
      else store.docs.noted(await store.client.docs.patch(workspace, one.item.id, { baseRevision: one.item.revision, title: name.trim() }));
    });
  };

  const move = (one: Item, to: Place, cross: boolean): void => {
    const run = (): void =>
      void store.docs.act((workspace) => {
        const target = { id: to.parentId, ...(cross && { visibility: to.visibility }) };
        return one.kind === "doc" ? store.client.docs.move(workspace, one.item.id, target) : store.client.docs.moveFolder(workspace, one.item.id, target);
      });
    if (!cross) return run();
    setAsked({
      words:
        to.visibility === "workspace"
          ? `Share “${nameOf(one)}”? Every member of the workspace will see it${one.kind === "folder" ? " and everything inside" : ""}.`
          : `Make “${nameOf(one)}” private? Only you will see it${one.kind === "folder" ? " and everything inside" : ""}, and agent runs of others on it are stopped.`,
      act: to.visibility === "workspace" ? "Share" : "Make private",
      run,
    });
  };

  const allowed = (one: Item, visibility: Visibility): boolean => one.item.visibility === visibility || (visibility === "workspace" ? one.item.may.publish : one.item.may.take);

  const place = (one: Item, to: Place, before: string | null): void => {
    const cross = one.item.visibility !== to.visibility;
    if (!allowed(one, to.visibility)) return void toast("error", "You may not change who sees this.");
    if (one.kind === "folder" && to.parentId !== null && (to.parentId === one.item.id || parents(docs.folders, to.parentId).includes(one.item.id))) return;
    if (cross || (before === null && parentOf(one) !== to.parentId)) return move(one, to, cross);
    const siblings =
      one.kind === "doc"
        ? docs.docs.filter((other) => other.folderId === to.parentId && other.visibility === to.visibility)
        : docs.folders.filter((other) => other.parentId === to.parentId && other.visibility === to.visibility);
    const side = tree(docs.folders.filter((folder) => folder.visibility === to.visibility), docs.docs.filter((doc) => doc.visibility === to.visibility), chosenSort);
    const level = to.parentId === null ? side : find(side.folders, to.parentId);
    const shown = one.kind === "doc" ? (level?.docs.map((doc) => doc.id) ?? []) : (level?.folders.map((branch) => branch.folder.id) ?? []);
    const ids = reordered(shown.length > 0 ? shown : siblings.map((other) => other.id), one.item.id, before);
    setSort("manual");
    void store.docs.act((workspace) => store.client.docs.reorder(workspace, { kind: one.kind, parentId: to.parentId, visibility: to.visibility, ids }));
  };

  const drop = (to: Place, before: Item | null) => ({
    onDragOver: (event: DragEvent) => {
      if (dragged.current === null) return;
      event.preventDefault();
      event.stopPropagation();
      setOver(before?.item.id ?? to.parentId ?? to.visibility);
    },
    onDrop: (event: DragEvent) => {
      const one = dragged.current;
      setOver(null);
      if (one === null) return;
      event.preventDefault();
      event.stopPropagation();
      if (before !== null && before.kind === one.kind) {
        if (before.item.id !== one.item.id) place(one, to, before.item.id);
      } else place(one, to, null);
    },
  });

  const actionsOf = (one: Item, into: Place, step: (by: -1 | 1) => void, at: number, count: number): MenuItem[] => {
    const { item } = one;
    const remove = (): void =>
      setAsked({
        words: one.kind === "doc" ? `Delete “${nameOf(one)}” with its history and discussions? There is no way back.` : `Delete the folder “${nameOf(one)}”? It has to be empty.`,
        act: "Delete",
        danger: true,
        run: () =>
          void store.docs.act(async (workspace) => {
            if (one.kind === "folder") return store.client.docs.removeFolder(workspace, item.id);
            await store.client.docs.remove(workspace, item.id);
            store.docs.discard(item.id);
            if (item.id === openId) go(href.section("docs"));
          }),
      });
    return [
      ...(one.kind === "folder"
        ? ([
            { kind: "act", label: "New document inside", icon: FilePlus, onPick: () => create(into) },
            { kind: "act", label: "New folder inside", icon: FolderPlus, onPick: () => setNaming(into) },
          ] satisfies MenuItem[])
        : []),
      { kind: "act", label: "Rename", icon: Pencil, onPick: () => setRenaming(item.id) },
      ...(one.kind === "doc" ? ([{ kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(href.doc(item.id)), "Link") }] satisfies MenuItem[]) : []),
      { kind: "act", label: "Move to…", icon: Move, onPick: () => setMoving(one) },
      ...(at > 0 ? ([{ kind: "act", label: "Move up", icon: ArrowUp, onPick: () => step(-1) }] satisfies MenuItem[]) : []),
      ...(at >= 0 && at < count - 1 ? ([{ kind: "act", label: "Move down", icon: ArrowDown, onPick: () => step(1) }] satisfies MenuItem[]) : []),
      ...(item.visibility === "private" && item.may.publish ? ([{ kind: "act", label: "Share with workspace", icon: Users, onPick: () => move(one, { parentId: null, visibility: "workspace" }, true) }] satisfies MenuItem[]) : []),
      ...(item.visibility === "workspace" && item.may.take ? ([{ kind: "act", label: "Make private", icon: Lock, onPick: () => move(one, { parentId: null, visibility: "private" }, true) }] satisfies MenuItem[]) : []),
      ...(item.may.delete ? ([{ kind: "line" }, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: remove }] satisfies MenuItem[]) : []),
    ];
  };

  const row = (one: Item, depth: number, extra: { open?: boolean; count?: number; siblings: string[] }): ReactNode => {
    const { item } = one;
    const here: Place = { parentId: parentOf(one), visibility: item.visibility };
    const into: Place = one.kind === "folder" ? { parentId: item.id, visibility: item.visibility } : here;
    const at = extra.siblings.indexOf(item.id);
    const step = (by: -1 | 1): void => place(one, here, by < 0 ? (extra.siblings[at - 1] ?? null) : (extra.siblings[at + 2] ?? null));
    const current = one.kind === "doc" && item.id === openId;
    return (
      <div
        draggable={renaming !== item.id}
        onDragStart={(event) => {
          event.stopPropagation();
          dragged.current = one;
          event.dataTransfer.setData("text/plain", nameOf(one));
        }}
        onDragEnd={() => {
          dragged.current = null;
          setOver(null);
        }}
        {...drop(one.kind === "folder" ? into : here, one)}
        style={{ paddingLeft: depth * 12 }}
        className={`group/row relative mb-0.5 flex items-center rounded-md ${current ? "bg-raised font-medium" : "hover:bg-raised/60"} ${over === item.id ? "outline-2 outline-edge-strong" : ""}`}
      >
        {renaming === item.id ? (
          <input
            autoFocus
            defaultValue={one.kind === "doc" ? one.item.title : one.item.name}
            maxLength={one.kind === "doc" ? 300 : 200}
            aria-label="New name"
            onBlur={(event) => rename(one, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setRenaming(null);
            }}
            className={`min-w-0 flex-1 ${FIELD}`}
          />
        ) : (
          <button
            type="button"
            aria-current={current ? "page" : undefined}
            aria-expanded={one.kind === "folder" ? extra.open : undefined}
            onClick={() => (one.kind === "doc" ? go(href.doc(item.id)) : setShut(extra.open === true ? [...shut, item.id] : shut.filter((other) => other !== item.id)))}
            className="tap flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm [@media(pointer:coarse)]:min-h-11"
          >
            {one.kind === "folder" ? (
              <>
                <Icon as={ChevronRight} size={13} className={`text-faint transition-transform ${extra.open === true ? "rotate-90" : ""}`} />
                <Icon as={Folder} size={14} className="text-muted" />
              </>
            ) : (
              <Icon as={FileText} size={14} className="ml-5 text-muted" />
            )}
            <span className={`min-w-0 flex-1 truncate ${one.kind === "doc" && one.item.title === "" ? "text-faint" : ""}`}>{nameOf(one)}</span>
            {one.kind === "doc" && waiting.has(item.id) && <span title="Has text that is not saved yet" className="h-2 w-2 shrink-0 rounded-full bg-brand" />}
            {counts === "1" && extra.count !== undefined && <span className="text-2xs text-faint tabular-nums">{extra.count}</span>}
          </button>
        )}
        <RowActions label={`Actions for ${nameOf(one)}`} items={() => actionsOf(one, into, step, at, extra.siblings.length)} />
      </div>
    );
  };

  const listMenu = (place: Place): MenuItem[] => [
    { kind: "act", label: "New folder", icon: FolderPlus, onPick: () => setNaming(place) },
    { kind: "line" },
    { kind: "act", label: "Collapse all folders", icon: ChevronsDownUp, onPick: () => setShut(docs.folders.map((one) => one.id)) },
    { kind: "act", label: "Expand all folders", icon: ChevronsUpDown, onPick: () => setShut([]) },
    { kind: "sub", label: "Order", icon: SlidersHorizontal, items: SORTS.map((one) => ({ kind: "pick", label: SORT_NAME[one], checked: one === chosenSort, onPick: () => setSort(one) })) },
    { kind: "pick", label: "Show counts", checked: counts === "1", keep: true, onPick: () => setCounts(counts === "1" ? "0" : "1") },
  ];

  const branch = (one: Branch, depth: number, siblings: string[]): ReactNode => {
    const open = !shut.includes(one.folder.id);
    return (
      <li key={one.folder.id}>
        {row({ kind: "folder", item: one.folder }, depth, { open, count: one.count, siblings })}
        {open && level(one, depth + 1)}
      </li>
    );
  };

  const level = (held: { folders: Branch[]; docs: Doc[] }, depth: number): ReactNode => (
    <ul>
      {held.folders.map((one) => branch(one, depth, held.folders.map((other) => other.folder.id)))}
      {held.docs.map((doc) => (
        <li key={doc.id}>{row({ kind: "doc", item: doc }, depth, { siblings: held.docs.map((other) => other.id) })}</li>
      ))}
    </ul>
  );

  if (!docs.loaded) return <Skeleton rows={4} />;
  if (docs.failed && docs.docs.length === 0) return <Empty failed action={<Button size="sm" onClick={() => void store.docs.load()}>Retry</Button>}>The documents did not load.</Empty>;

  return (
    <nav aria-label="Documents">
      {(["workspace", "private"] as const).map((visibility) => {
        const side = tree(docs.folders.filter((one) => one.visibility === visibility), docs.docs.filter((one) => one.visibility === visibility), chosenSort);
        const root: Place = { parentId: null, visibility };
        return (
          <section key={visibility} aria-label={SIDE_NAME[visibility]} className="mb-3">
            <div {...drop(root, null)} className={`group/row relative flex min-h-8 items-center rounded-md pl-2 ${over === visibility ? "outline-2 outline-edge-strong" : ""}`}>
              <h3 className="min-w-0 flex-1 text-2xs font-semibold text-faint">{SIDE_NAME[visibility]}</h3>
              <button
                type="button"
                aria-label={`New ${SIDE_NAME[visibility].toLowerCase()} document`}
                title={`New ${SIDE_NAME[visibility].toLowerCase()} document`}
                onClick={() => create(root)}
                className="tap press absolute top-1/2 right-10 inline-flex min-h-8 min-w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:bg-edge hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:right-12"
              >
                <Icon as={Plus} size={16} />
              </button>
              <RowActions label={`${SIDE_NAME[visibility]} documents`} items={() => listMenu(root)} />
            </div>
            {level(side, 0)}
            {side.folders.length + side.docs.length === 0 && <p className="px-2 py-1 text-xs text-faint">Nothing here yet.</p>}
          </section>
        );
      })}
      {naming !== null && (
        <NameFolder
          onClose={() => setNaming(null)}
          onName={(name) => {
            setNaming(null);
            setShut(shut.filter((one) => one !== naming.parentId));
            void store.docs.act((workspace) => store.client.docs.createFolder(workspace, { name, parentId: naming.parentId, visibility: naming.visibility }));
          }}
        />
      )}
      {moving !== null && (
        <Modal title={`Move “${nameOf(moving)}”`} onClose={() => setMoving(null)}>
          {(["workspace", "private"] as const)
            .filter((visibility) => allowed(moving, visibility))
            .map((visibility) => (
              <div key={visibility}>
                <p className={`${SMALL_HEADING} px-2.5 py-1.5`}>{SIDE_NAME[visibility]}</p>
                {[null, ...docs.folders.filter((one) => one.visibility === visibility && one.id !== moving.item.id && !parents(docs.folders, one.parentId).includes(moving.item.id))].map((folder) => (
                  <button
                    key={folder?.id ?? "root"}
                    type="button"
                    onClick={() => {
                      setMoving(null);
                      move(moving, { parentId: folder?.id ?? null, visibility }, visibility !== moving.item.visibility);
                    }}
                    className={`${menuRow("center")} hover:bg-raised`}
                  >
                    <Icon as={Folder} size={14} />
                    <span className="min-w-0 truncate">{folder?.name ?? "Top level"}</span>
                  </button>
                ))}
              </div>
            ))}
        </Modal>
      )}
      {asked !== null && (
        <Modal
          title={asked.act}
          onClose={() => setAsked(null)}
          footer={
            <>
              <Button size="sm" onClick={() => setAsked(null)}>Cancel</Button>
              <Button size="sm" tone={asked.danger === true ? "destructive" : "primary"} onClick={() => (setAsked(null), asked.run())}>{asked.act}</Button>
            </>
          }
        >
          <p className="text-sm wrap-anywhere">{asked.words}</p>
        </Modal>
      )}
    </nav>
  );
}

function find(branches: readonly Branch[], id: string): Branch | undefined {
  for (const one of branches) {
    const found = one.folder.id === id ? one : find(one.folders, id);
    if (found !== undefined) return found;
  }
  return undefined;
}

function NameFolder({ onName, onClose }: { onName: (name: string) => void; onClose: () => void }): ReactNode {
  const [name, setName] = useState("");
  return (
    <Modal title="New folder" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() !== "") onName(name.trim());
        }}
        className="flex gap-2"
      >
        <input autoFocus value={name} maxLength={200} onChange={(event) => setName(event.target.value)} aria-label="Folder name" placeholder="Folder name" className={`min-w-0 flex-1 ${FIELD}`} />
        <Button size="sm" type="submit" tone="primary" disabled={name.trim() === ""}>Create</Button>
      </form>
    </Modal>
  );
}
