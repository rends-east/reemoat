import { Button as KitButton } from "@reemoat/ui";
import { ArrowDown, ArrowUp, ChevronsDownUp, ChevronsUpDown, FilePlus, FileText, FolderPlus, LayoutGrid, Lock, Plus, SlidersHorizontal, Users } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Choices, Dot, Grow, IconButton, Inline, PanelNote, PanelRename, PanelRow, PanelSection, Signs, type ChoiceItem } from "@reemoat/ui";
import { MoreMenu } from "../MoreMenu";
import { PlusMenu } from "../PlusMenu";
import { Button, Empty, FIELD, Skeleton } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { menuClick } from "../board/TaskMenu";
import { RowActions } from "../../ui/kit/RowActions";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { useStored } from "../hooks";
import { Modal } from "../parts";
import { go, href } from "../route";
import { nameOf, useDocActions, type Item, type Place } from "./docActions";
import { SIDE_KIND, SIDE_LABEL, SIDES, useDocs, useDocSide, type Side } from "./hooks";
import { parents, reordered, SORT_NAME, SORTS, tree, type Branch, type Sort } from "./model";
import type { Doc } from "./types";
import { strings } from "../../values.js";

export const SIDE_ICON = { all: LayoutGrid, workspace: Users, private: Lock } as const;
const parentOf = (one: Item): string | null => (one.kind === "doc" ? one.item.folderId : one.item.parentId);

function readList(value: string): string[] {
  try {
    return strings(JSON.parse(value));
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
  const [chosen, setSide] = useDocSide();
  const choose = (next: Side): void => {
    setSide(next);
    go(href.section("docs"));
  };
  const [held, setHeld] = useStored(`reemoat.team.docShut.${w}`, "[]");
  const shut = readList(held);
  const setShut = (next: string[]): void => setHeld(JSON.stringify(next));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [naming, setNaming] = useState<Place | null>(null);
  const dragged = useRef<Item | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const waiting = store.docs.waiting();
  const actions = useDocActions(openId);
  const [menu, setMenu] = useState<{ label: string; items: MenuItem[]; x: number; y: number } | null>(null);
  const chosenSort: Sort = SORTS.find((one) => one === sort) ?? "manual";

  const revealed = useRef<string | null>(null);
  const openDoc = docs.docs.find((one) => one.id === openId);
  useEffect(() => {
    if (openId === null) revealed.current = null;
    if (openDoc === undefined || revealed.current === openDoc.id) return;
    revealed.current = openDoc.id;
    if (chosen !== "all" && chosen !== openDoc.visibility) setSide(openDoc.visibility);
    const above = parents(docs.folders, openDoc.folderId);
    if (above.some((one) => shut.includes(one))) setShut(shut.filter((one) => !above.includes(one)));
  }, [openId, openDoc?.id]);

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
    if (session !== undefined) {
      session.edit({ title: name });
      return void session.flush();
    }
    void store.docs.act(async (workspace) => {
      if (one.kind === "folder") await store.client.docs.renameFolder(workspace, one.item.id, name.trim());
      else store.docs.noted(await store.client.docs.patch(workspace, one.item.id, { baseRevision: one.item.revision, title: name.trim() }));
    });
  };

  const place = (one: Item, to: Place, before: string | null): void => {
    const cross = one.item.visibility !== to.visibility;
    if (!actions.allowed(one, to.visibility)) return void toast("error", "You may not change who sees this.");
    if (one.kind === "folder" && to.parentId !== null && (to.parentId === one.item.id || parents(docs.folders, to.parentId).includes(one.item.id))) return;
    if (cross || (before === null && parentOf(one) !== to.parentId)) return actions.move(one, to, cross);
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
    const unsaved = one.kind === "doc" && waiting.has(one.item.id);
    const { item } = one;
    const here: Place = { parentId: parentOf(one), visibility: item.visibility };
    const into: Place = one.kind === "folder" ? { parentId: item.id, visibility: item.visibility } : here;
    const at = extra.siblings.indexOf(item.id);
    const step = (by: -1 | 1): void => place(one, here, by < 0 ? (extra.siblings[at - 1] ?? null) : (extra.siblings[at + 2] ?? null));
    const current = one.kind === "doc" && item.id === openId;
    const folder = one.kind === "folder";
    const items = (): MenuItem[] =>
      actions.items(one, {
        ...(folder && {
          inside: [
            { kind: "act", label: "New document inside", icon: FilePlus, onPick: () => create(into) },
            { kind: "act", label: "New folder inside", icon: FolderPlus, onPick: () => setNaming(into) },
          ],
        }),
        rename: () => setRenaming(item.id),
        steps: [
          ...(at > 0 ? ([{ kind: "act", label: "Move up", icon: ArrowUp, onPick: () => step(-1) }] satisfies MenuItem[]) : []),
          ...(at >= 0 && at < extra.siblings.length - 1 ? ([{ kind: "act", label: "Move down", icon: ArrowDown, onPick: () => step(1) }] satisfies MenuItem[]) : []),
        ],
      });
    return (
      <PanelRow
        key={item.id}
        indent={Math.min(4, depth) as 0 | 1 | 2 | 3 | 4}
        {...(folder ? { expanded: extra.open === true, open: extra.open === true } : { icon: FileText })}
        to={folder ? undefined : href.doc(item.id)}
        onPress={() => setShut(extra.open === true ? [...shut, item.id] : shut.filter((other) => other !== item.id))}
        active={current}
        faint={one.kind === "doc" && one.item.title === ""}
        label={nameOf(one)}
        note={
          unsaved ? <span title="Has text that is not saved yet"><Dot tone="faint" /></span> : undefined
        }
        count={counts === "1" ? extra.count : undefined}
        drop={over === item.id}
        drag={{
          draggable: renaming !== item.id,
          onContextMenu: (event) => {
            if (renaming === item.id) return;
            menuClick(event, (point) => setMenu({ label: `Actions for ${nameOf(one)}`, items: items(), ...point }));
          },
          onDragStart: (event) => {
            event.stopPropagation();
            dragged.current = one;
            event.dataTransfer.setData("text/plain", nameOf(one));
          },
          onDragEnd: () => {
            dragged.current = null;
            setOver(null);
          },
          ...drop(folder ? into : here, one),
        }}
        edit={
          renaming === item.id ? (
            <PanelRename value={one.kind === "doc" ? one.item.title : one.item.name} max={one.kind === "doc" ? 300 : 200} label="New name" onDone={(name) => rename(one, name)} onCancel={() => setRenaming(null)} />
          ) : undefined
        }
        actions={<RowActions label={`Actions for ${nameOf(one)}`} items={items} />}
      />
    );
  };

  const inside = (visibility: Place["visibility"]): Place => ({ parentId: null, visibility });
  const listMenu = (): MenuItem[] => [
    ...(chosen === "all"
      ? []
      : ([{ kind: "act", label: "New folder", icon: FolderPlus, onPick: () => setNaming(inside(chosen)) }, { kind: "line" }] satisfies MenuItem[])),
    { kind: "act", label: "Collapse all folders", icon: ChevronsDownUp, onPick: () => setShut(docs.folders.map((one) => one.id)) },
    { kind: "act", label: "Expand all folders", icon: ChevronsUpDown, onPick: () => setShut([]) },
    { kind: "sub", label: "Order", icon: SlidersHorizontal, items: SORTS.map((one) => ({ kind: "pick", label: SORT_NAME[one], checked: one === chosenSort, keep: "one", onPick: () => setSort(one) })) },
    { kind: "pick", label: "Show counts", checked: counts === "1", keep: true, onPick: () => setCounts(counts === "1" ? "0" : "1") },
  ];

  const level = (held: { folders: Branch[]; docs: Doc[] }, depth: number): ReactNode => {
    const folders = held.folders.map((other) => other.folder.id);
    const files = held.docs.map((other) => other.id);
    return (
      <>
        {held.folders.map((one) => {
          const open = !shut.includes(one.folder.id);
          return (
            <Fragment key={one.folder.id}>
              {row({ kind: "folder", item: one.folder }, depth, { open, count: one.count, siblings: folders })}
              {open && level(one, depth + 1)}
            </Fragment>
          );
        })}
        {held.docs.map((doc) => row({ kind: "doc", item: doc }, depth, { siblings: files }))}
      </>
    );
  };

  const contents = (visibility: Place["visibility"], held: { folders: Branch[]; docs: Doc[] }): ReactNode =>
    held.folders.length + held.docs.length === 0 ? <PanelNote key={visibility}>Nothing here yet…</PanelNote> : level(held, 0);

  if (!docs.loaded) return <Skeleton rows={4} />;
  if (docs.failed && docs.docs.length === 0) return <Empty failed action={<Button size="sm" onClick={() => void store.docs.load()}>Retry</Button>}>The documents did not load.</Empty>;

  const shownSides = chosen === "all" ? (["workspace", "private"] as const) : ([chosen] as const);
  const trees = shownSides.map((visibility) => ({ visibility, held: tree(docs.folders.filter((one) => one.visibility === visibility), docs.docs.filter((one) => one.visibility === visibility), chosenSort) }));
  const choices: ChoiceItem<Side>[] = SIDES.map((value) => ({ value, label: SIDE_LABEL[value], icon: SIDE_ICON[value], over: value !== "all" && over === value, href: href.section("docs") }));
  const onSign = (event: DragEvent): Place | null => {
    const value = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-value]")?.dataset["value"] : undefined;
    return value === "workspace" || value === "private" ? inside(value) : null;
  };

  return (
    <nav aria-label="Documents" className="contents">
      <PanelSection
        label={SIDE_LABEL[chosen]}
        lead={
          <Inline gap="2xs" controls="sm">
            <div
              className="flex"
              onDragOver={(event) => {
                const to = onSign(event);
                if (to === null) return setOver(null);
                drop(to, null).onDragOver(event);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                const to = onSign(event);
                if (to !== null) drop(to, null).onDrop(event);
              }}
            >
              <Choices label="Which documents" items={choices} value={chosen} onChange={choose} />
            </div>
            <Grow />
            <Signs>
              {chosen !== "all" && <IconButton icon={Plus} label={`New ${SIDE_KIND[chosen]} document`} onClick={() => create(inside(chosen))} />}
              <MoreMenu label={`${SIDE_LABEL[chosen]}: documents`} items={listMenu} />
            </Signs>
          </Inline>
        }
      >
        {chosen === "all" ? undefined : trees.map(({ visibility, held }) => <Fragment key={visibility}>{contents(visibility, held)}</Fragment>)}
      </PanelSection>
      {chosen === "all" &&
        trees.map(({ visibility, held }) => (
          <PanelSection
            key={visibility}
            title={SIDE_LABEL[visibility]}
            dropId={visibility}
            headDrag={drop(inside(visibility), null)}
            over={over === visibility}
            action={
              <PlusMenu
                label={`New in ${SIDE_LABEL[visibility]}`}
                items={[
                  { kind: "act", label: "New document", icon: FilePlus, onPick: () => create(inside(visibility)) },
                  { kind: "act", label: "New folder", icon: FolderPlus, onPick: () => setNaming(inside(visibility)) },
                ]}
              />
            }
          >
            {contents(visibility, held)}
          </PanelSection>
        ))}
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
      {menu !== null && <ActionMenu at={menu} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />}
      {actions.dialogs}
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
        className="flex flex-col gap-4"
      >
        <input autoFocus value={name} maxLength={200} onChange={(event) => setName(event.target.value)} aria-label="Folder name" placeholder="Folder name" className={`min-w-0 flex-1 ${FIELD}`} />
        <KitButton wide kind="finish" type="submit" disabled={name.trim() === ""}>Create</KitButton>
      </form>
    </Modal>
  );
}
