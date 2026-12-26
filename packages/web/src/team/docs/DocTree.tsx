import { ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, FilePlus, FileText, Folder, FolderPlus, Link2, Lock, MoreHorizontal, Move, Pencil, SlidersHorizontal, Trash2, Users } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button, Empty, FIELD, Icon, IconButton, Menu, menuRow, MENU_HEADING, Skeleton } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { copy, Modal } from "../parts";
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
        className={`group mb-0.5 flex items-center rounded-md ${current ? "bg-raised font-medium" : "hover:bg-raised/60"} ${over === item.id ? "outline-2 outline-edge-strong" : ""}`}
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
        <Menu align="right" panelClassName="w-52" trigger={(open, toggle) => <IconButton icon={MoreHorizontal} label={`Actions for ${nameOf(one)}`} size="sm" expanded={open} onClick={toggle} />}>
          {(close) => {
            const act = (work: () => void) => (): void => {
              close();
              work();
            };
            return (
              <>
                {one.kind === "folder" && (
                  <>
                    <Act icon={FilePlus} onClick={act(() => create(into))}>New document inside</Act>
                    <Act icon={FolderPlus} onClick={act(() => setNaming(into))}>New folder inside</Act>
                  </>
                )}
                <Act icon={Pencil} onClick={act(() => setRenaming(item.id))}>Rename</Act>
                {one.kind === "doc" && <Act icon={Link2} onClick={act(() => copy(shareable(href.doc(item.id)), "Link"))}>Copy link</Act>}
                <Act icon={Move} onClick={act(() => setMoving(one))}>Move to…</Act>
                {at > 0 && <Act icon={ArrowUp} onClick={act(() => step(-1))}>Move up</Act>}
                {at >= 0 && at < extra.siblings.length - 1 && <Act icon={ArrowDown} onClick={act(() => step(1))}>Move down</Act>}
                {item.visibility === "private" && item.may.publish && <Act icon={Users} onClick={act(() => move(one, { parentId: null, visibility: "workspace" }, true))}>Share with workspace</Act>}
                {item.visibility === "workspace" && item.may.take && <Act icon={Lock} onClick={act(() => move(one, { parentId: null, visibility: "private" }, true))}>Make private</Act>}
                {item.may.delete && (
                  <Act
                    icon={Trash2}
                    onClick={act(() =>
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
                      }),
                    )}
                  >
                    Delete
                  </Act>
                )}
              </>
            );
          }}
        </Menu>
      </div>
    );
  };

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
  if (docs.failed && docs.docs.length === 0) return <Empty failed action={<Button onClick={() => void store.docs.load()}>Retry</Button>}>The documents did not load.</Empty>;

  return (
    <nav aria-label="Documents">
      <div className="mb-1 flex items-center justify-end gap-1">
        <IconButton icon={ChevronsDownUp} label="Collapse all folders" size="sm" onClick={() => setShut(docs.folders.map((one) => one.id))} />
        <IconButton icon={ChevronsUpDown} label="Expand all folders" size="sm" onClick={() => setShut([])} />
        <Menu align="right" panelClassName="w-48" trigger={(open, toggle) => <IconButton icon={SlidersHorizontal} label="Order and counts" size="sm" expanded={open} onClick={toggle} />}>
          {(close) => (
            <>
              <p className={MENU_HEADING}>Order</p>
              {SORTS.map((one) => (
                <button key={one} type="button" role="menuitemradio" aria-checked={one === chosenSort} onClick={() => (close(), setSort(one))} className={`${menuRow("center")} hover:bg-raised ${one === chosenSort ? "font-semibold" : ""}`}>
                  {SORT_NAME[one]}
                </button>
              ))}
              <button type="button" role="menuitemcheckbox" aria-checked={counts === "1"} onClick={() => (close(), setCounts(counts === "1" ? "0" : "1"))} className={`${menuRow("center")} hover:bg-raised`}>
                {counts === "1" ? "Hide counts" : "Show counts"}
              </button>
            </>
          )}
        </Menu>
      </div>
      {(["workspace", "private"] as const).map((visibility) => {
        const side = tree(docs.folders.filter((one) => one.visibility === visibility), docs.docs.filter((one) => one.visibility === visibility), chosenSort);
        const root: Place = { parentId: null, visibility };
        return (
          <section key={visibility} aria-label={SIDE_NAME[visibility]} className="mb-3">
            <div {...drop(root, null)} className={`flex items-center gap-1 rounded-md pl-2 ${over === visibility ? "outline-2 outline-edge-strong" : ""}`}>
              <h3 className="min-w-0 flex-1 text-2xs font-semibold text-faint">{SIDE_NAME[visibility]}</h3>
              <IconButton icon={FilePlus} label={`New ${SIDE_NAME[visibility].toLowerCase()} document`} size="sm" onClick={() => create(root)} />
              <IconButton icon={FolderPlus} label={`New ${SIDE_NAME[visibility].toLowerCase()} folder`} size="sm" onClick={() => setNaming(root)} />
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
                <p className={MENU_HEADING}>{SIDE_NAME[visibility]}</p>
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
              <Button onClick={() => setAsked(null)}>Cancel</Button>
              <Button tone={asked.danger === true ? "destructive" : "primary"} onClick={() => (setAsked(null), asked.run())}>{asked.act}</Button>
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

function Act({ icon, onClick, children }: { icon: typeof Pencil; onClick: () => void; children: ReactNode }): ReactNode {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={`${menuRow("center")} hover:bg-raised`}>
      <Icon as={icon} size={14} />
      {children}
    </button>
  );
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
        <Button type="submit" tone="primary" disabled={name.trim() === ""}>Create</Button>
      </form>
    </Modal>
  );
}
