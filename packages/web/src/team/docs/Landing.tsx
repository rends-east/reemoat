import { Empty, Icon, IconButton, Inline, Skeleton, Text, Trail } from "@reemoat/ui";
import { FileText, Plus, ArrowLeft, RotateCw, Lock } from "lucide-react";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { AgentAvatar } from "../agents/Avatar";
import { menuClick } from "../board/TaskMenu";
import { useApp } from "../context";
import { ago, PageBody, PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { Scene } from "../scene/Scene";
import { PageHeader, ShellContext } from "../shell/PageHeader";
import { DisplayButton } from "../views/ListHead";
import { useDocActions } from "./docActions";
import { SIDE_ICON } from "./DocTree";
import { SIDE_KIND, trailHead, useDocs, useDocSide } from "./hooks";
import {
  DOC_COLUMN_NAME, DOC_COLUMNS, DOC_FIRST_DIR, DOC_ORDER_NAME, DOC_ORDERS, folderPath, orderedDocs, readDocDisplay, SIDE_NAME, writeDocDisplay,
  type DocColumn, type DocDisplay,
} from "./list";
import { titled } from "./model";
import type { Doc } from "./types";

const OnlyMe = (): ReactNode => (
  <span title="Only me" className="inline-flex shrink-0 self-center">
    <Icon as={Lock} size={14} />
    <span className="sr-only">Only me</span>
  </span>
);

export function Landing({ folderId = null }: { folderId?: string | null }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const { phone } = useContext(ShellContext);
  const actions = useDocActions(null);
  const w = state.workspace?.id ?? "";
  const writes = rightsOf(state.workspace?.role).write;
  const [display, setDisplay] = useState<DocDisplay>(() => readDocDisplay(window.localStorage, w));
  useEffect(() => setDisplay(readDocDisplay(window.localStorage, w)), [w]);
  const change = (patch: Partial<DocDisplay>): void => {
    const next = { ...display, ...patch };
    setDisplay(next);
    writeDocDisplay(window.localStorage, w, next);
  };
  const [at, setAt] = useState<{ one: Doc; x: number; y: number } | null>(null);

  const folder = folderId === null ? null : (docs.folders.find((one) => one.id === folderId) ?? null);
  const above = folderPath(docs.folders, folder?.parentId ?? null);
  const within = (doc: Doc): boolean => folderId === null || folderPath(docs.folders, doc.folderId).some((one) => one.id === folderId);
  const [side, setSide] = useDocSide();
  useEffect(() => {
    if (folder !== null && side !== "all" && side !== folder.visibility) setSide(folder.visibility);
  }, [folder?.id]);
  const place = folder?.visibility ?? (side === "all" ? "workspace" : side);
  const write = place === "private" ? "Write documents only you see" : "Write documents with your team";
  const held = docs.docs.filter((doc) => within(doc) && (folder !== null || side === "all" || doc.visibility === side));

  const actor = (doc: Doc): { name: string; face: ReactNode } => {
    const { type, id } = doc.updatedBy;
    if (type === "agent") {
      const agent = state.agents.find((one) => one.id === id);
      return { name: agent?.name ?? "An agent", face: <AgentAvatar agent={agent} size={20} /> };
    }
    const name = state.members.find((one) => one.userId === id)?.name || "Somebody";
    return { name, face: <PersonAvatar id={id} name={name} size={20} /> };
  };
  const rows = orderedDocs(docs.folders, held, display.order, display.dir, (doc) => actor(doc).name);

  const make = (): void =>
    void store.docs.act(async (workspace) => {
      const made = await store.client.docs.create(workspace, { folderId: folder?.id ?? null, visibility: place });
      store.docs.noted(made);
      go(href.doc(made.id));
    });

  const everywhere = side === "all" && folder === null;
  const folders = (doc: Doc): string => {
    const all = folderPath(docs.folders, doc.folderId);
    return all.slice(all.findIndex((one) => one.id === folderId) + 1).map((one) => one.name).join(" / ");
  };
  const offered = DOC_COLUMNS.filter((one) => everywhere || one !== "where");
  const chosen = display.columns.filter((one) => offered.includes(one));

  const cells: Record<DocColumn, Omit<Column<Doc>, "id" | "name">> = {
    where: {
      width: "11rem",
      ...(!phone && { hideBelow: "sm" as const }),
      cell: (doc) => {
        const path = folders(doc);
        const words = path === "" ? SIDE_NAME[doc.visibility] : `${SIDE_NAME[doc.visibility]} / ${path}`;
        return (
          <span title={words} className="block min-w-0">
            <Inline gap="xs" wrap={false}>
              <Icon as={SIDE_ICON[doc.visibility]} size={16} />
              <span className="min-w-0 truncate">{words}</span>
            </Inline>
          </span>
        );
      },
    },
    editedBy: {
      width: "11rem",
      cell: (doc) => {
        const { name, face } = actor(doc);
        return (
          <Inline gap="xs" wrap={false}>
            {face}
            <span className="min-w-0 truncate">{name}</span>
          </Inline>
        );
      },
    },
    edited: { width: "8rem", cell: (doc) => ago(doc.updatedAt) },
  };
  const columns: Column<Doc>[] = [
    {
      id: "name",
      name: "Name",
      cell: (doc, dropped) => {
        const path = chosen.includes("where") && !dropped.includes("where") ? "" : folders(doc);
        return (
          <span className="block min-w-0" title={path === "" ? titled(doc.title) : `${titled(doc.title)} · ${path}`}>
            <Inline gap="xs" wrap={false} align="baseline">
              <span className="max-w-full shrink-0 truncate">
                <Text weight={500} {...(doc.title === "" && { tone: "faint" })}>{titled(doc.title)}</Text>
              </span>
              {path !== "" && (
                <span className="min-w-0 truncate">
                  <Text tone="muted">{path}</Text>
                </span>
              )}
            </Inline>
          </span>
        );
      },
    },
    ...chosen.map((id) => ({ id, name: DOC_COLUMN_NAME[id], ...cells[id] })),
  ];

  const nothing = docs.loaded && held.length === 0;
  const table = (
    <Table
      label="Documents"
      columns={columns}
      rows={rows}
      rowKey={(doc) => doc.id}
      lead={() => <Icon as={FileText} size={16} />}
      href={(doc) => href.doc(doc.id)}
      rowName={(doc) => titled(doc.title)}
      actions={(doc) => actions.items({ kind: "doc", item: doc })}
      onRowMenu={(doc, event) => menuClick(event, (point) => setAt({ one: doc, ...point }))}
    />
  );

  return (
    <>
      <PageHeader
        title={
          folder === null ? (
            side === "all" ? "All documents" : SIDE_NAME[side]
          ) : (
            <>
              <Trail parent={trailHead(side, folder.visibility)} to={href.section("docs")} through={above.map((one) => ({ name: one.name, to: href.docFolder(one.id) }))}>
                {folder.name}
              </Trail>
              {side === "all" && folder.visibility === "private" && <OnlyMe />}
            </>
          )
        }
      >
        {rows.length > 0 && (
          <DisplayButton
            order={display.order}
            dir={display.dir}
            columns={chosen}
            orders={DOC_ORDERS.filter((one) => everywhere || one !== "where")}
            orderName={DOC_ORDER_NAME}
            allColumns={offered}
            columnName={DOC_COLUMN_NAME}
            firstDir={DOC_FIRST_DIR}
            onChange={(patch) => change({ ...patch, ...(patch.columns !== undefined && { columns: DOC_COLUMNS.filter((one) => (offered.includes(one) ? patch.columns!.includes(one) : display.columns.includes(one))) }) })}
          />
        )}
        {writes && !nothing && <IconButton icon={Plus} label={`New ${SIDE_KIND[place]} document`} size="compact" onClick={make} />}
      </PageHeader>
      <PageBody wide pulls>
        {!docs.loaded ? (
          <Skeleton rows={5} />
        ) : docs.failed && docs.docs.length === 0 ? (
          <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => void store.docs.load(), fill: true }}>The documents did not load</Empty>
        ) : folderId !== null && folder === null ? (
          <Empty page act={{ icon: ArrowLeft, label: "Go to documents", onPress: () => go(href.section("docs")), fill: true }}>This folder does not exist, or you may not see it</Empty>
        ) : folder === null && held.length === 0 ? (
          <Empty page act={writes ? { icon: FileText, label: "Write your first document", onPress: make } : undefined} scene={writes && <Scene name="docs" onPress={make} />}>
            {writes ? write : "There are no documents yet"}
          </Empty>
        ) : folder !== null && rows.length === 0 ? (
          writes ? (
            <Empty page act={{ icon: FileText, label: "Write your first document", onPress: make }} scene={<Scene name="docs" onPress={make} />}>{write}</Empty>
          ) : (
            <Empty page>This folder is empty</Empty>
          )
        ) : (
          table
        )}
      </PageBody>
      {at !== null && <ActionMenu at={at} label={`Actions for ${titled(at.one.title)}`} items={actions.items({ kind: "doc", item: at.one })} onClose={() => setAt(null)} />}
      {actions.dialogs}
    </>
  );
}
