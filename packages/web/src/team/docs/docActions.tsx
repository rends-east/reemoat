/** What may be done with a document or a folder, one source for every menu, and the questions those ask. */
import { Confirm, FormGroup, FormRow, Icon, Stack, Text, type MenuItem } from "@reemoat/ui";
import { ExternalLink, Folder, History, Link2, Lock, Move, Pencil, Trash2, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApp } from "../context";
import { copy, Modal } from "../parts";
import { go, href, shareable } from "../route";
import { useNewTab } from "../views/newTab";
import { useDocs } from "./hooks";
import { SIDE_NAME } from "./list";
import { parents, titled } from "./model";
import type { Doc, DocFolder, Visibility } from "./types";

export type Item = { kind: "doc"; item: Doc } | { kind: "folder"; item: DocFolder };

export interface Place {
  parentId: string | null;
  visibility: Visibility;
}

export const nameOf = (one: Item): string => (one.kind === "doc" ? titled(one.item.title) : one.item.name);

/** `inside` and `steps` are the tree's own entries, which only it can carry out. */
export interface Extra {
  inside?: MenuItem[];
  rename?: () => void;
  steps?: MenuItem[];
}

export function useDocActions(openId: string | null): {
  items: (one: Item, extra?: Extra) => MenuItem[];
  move: (one: Item, to: Place, cross: boolean) => void;
  allowed: (one: Item, visibility: Visibility) => boolean;
  dialogs: ReactNode;
} {
  const { store } = useApp();
  const docs = useDocs();
  const tab = useNewTab();
  const [moving, setMoving] = useState<Item | null>(null);
  const [asked, setAsked] = useState<{ title: string; words: string; act: string; danger: boolean; run(): void } | null>(null);

  const allowed = (one: Item, visibility: Visibility): boolean => one.item.visibility === visibility || (visibility === "workspace" ? one.item.may.publish : one.item.may.take);

  const move = (one: Item, to: Place, cross: boolean): void => {
    const run = (): void =>
      void store.docs.act((workspace) => {
        const target = { id: to.parentId, ...(cross && { visibility: to.visibility }) };
        return one.kind === "doc" ? store.client.docs.move(workspace, one.item.id, target) : store.client.docs.moveFolder(workspace, one.item.id, target);
      });
    if (!cross) return run();
    const share = to.visibility === "workspace";
    const inside = one.kind === "folder" ? " and everything inside" : "";
    setAsked({
      title: share ? "Share with workspace" : "Make private",
      words: share
        ? `Share “${nameOf(one)}”? Every member of the workspace will see it${inside}.`
        : `Make “${nameOf(one)}” private? Only you will see it${inside}, and agent runs of others on it are stopped.`,
      act: share ? "Share" : "Make private",
      danger: false,
      run,
    });
  };

  const remove = (one: Item): void =>
    setAsked({
      title: "Delete",
      words: one.kind === "doc" ? `Delete “${nameOf(one)}” with its history and discussions? There is no way back.` : `Delete the folder “${nameOf(one)}”? It has to be empty.`,
      act: "Delete",
      danger: true,
      run: () =>
        void store.docs.act(async (workspace) => {
          if (one.kind === "folder") return store.client.docs.removeFolder(workspace, one.item.id);
          await store.client.docs.remove(workspace, one.item.id);
          store.docs.discard(one.item.id);
          if (one.item.id === openId) go(href.section("docs"));
        }),
    });

  const items = (one: Item, extra: Extra = {}): MenuItem[] => {
    const { item } = one;
    const doc = one.kind === "doc";
    return [
      ...(doc ? [{ kind: "act", label: "Open in new tab", icon: ExternalLink, onPick: () => tab.open(shareable(href.doc(item.id))) } as const] : []),
      ...(extra.inside ?? []),
      ...(extra.rename === undefined ? [] : [{ kind: "act", label: "Rename", icon: Pencil, onPick: extra.rename } as const]),
      ...(doc
        ? ([
            { kind: "act", label: "Copy link", icon: Link2, onPick: () => copy(shareable(href.doc(item.id)), "Link") },
            { kind: "act", label: "History", icon: History, onPick: () => go(href.docHistory(item.id)) },
          ] satisfies MenuItem[])
        : []),
      { kind: "act", label: "Move to…", icon: Move, onPick: () => setMoving(one) },
      ...(extra.steps ?? []),
      ...(item.visibility === "private" && item.may.publish ? [{ kind: "act", label: "Share with workspace", icon: Users, onPick: () => move(one, { parentId: null, visibility: "workspace" }, true) } as const] : []),
      ...(item.visibility === "workspace" && item.may.take ? [{ kind: "act", label: "Make private", icon: Lock, onPick: () => move(one, { parentId: null, visibility: "private" }, true) } as const] : []),
      ...(item.may.delete ? [{ kind: "line" } as const, { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => remove(one) } as const] : []),
    ];
  };

  const dialogs = (
    <>
      {tab.link}
      {moving !== null && (
        <Modal title={`Move “${nameOf(moving)}”`} onClose={() => setMoving(null)}>
          <Stack gap="xs">
            {(["workspace", "private"] as const)
              .filter((visibility) => allowed(moving, visibility))
              .map((visibility) => (
                <FormGroup key={visibility} title={SIDE_NAME[visibility]}>
                  {[null, ...docs.folders.filter((one) => one.visibility === visibility && one.id !== moving.item.id && !parents(docs.folders, one.parentId).includes(moving.item.id))].map((folder) => (
                    <FormRow
                      key={folder?.id ?? "root"}
                      marker={false}
                      lead={<Icon as={Folder} size={16} />}
                      label={folder?.name ?? "Top level"}
                      onPress={() => {
                        setMoving(null);
                        move(moving, { parentId: folder?.id ?? null, visibility }, visibility !== moving.item.visibility);
                      }}
                    />
                  ))}
                </FormGroup>
              ))}
          </Stack>
        </Modal>
      )}
      {asked !== null && (
        <Confirm title={asked.title} confirm={asked.act} danger={asked.danger} onClose={() => setAsked(null)} onConfirm={() => (setAsked(null), asked.run())}>
          <Text as="p">{asked.words}</Text>
        </Confirm>
      )}
    </>
  );

  return { items, move, allowed, dialogs };
}

