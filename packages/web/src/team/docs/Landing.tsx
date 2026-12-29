/** The first page of documents, and the page of one folder: the tree's documents in a table. */
import { Button, Empty, Icon, IconButton, Inline, Skeleton, Stack, Tabs, Text, Trail } from "@reemoat/ui";
import { FileText, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ActionMenu } from "../../ui/kit/ActionMenu";
import { Table, type Column } from "../../ui/kit/Table";
import { Empty as Failed } from "../../ui/bits";
import { AgentAvatar } from "../agents/Avatar";
import { menuClick } from "../board/TaskMenu";
import { useApp } from "../context";
import { ago, PageBody, PersonAvatar } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader } from "../shell/PageHeader";
import { DisplayButton } from "../views/ListHead";
import { useDocActions } from "./docActions";
import { useDocs } from "./hooks";
import {
  DOC_COLUMN_NAME, DOC_COLUMNS, DOC_FIRST_DIR, DOC_ORDER_NAME, DOC_ORDERS, folderPath, orderedDocs, readDocDisplay, SIDE_NAME, writeDocDisplay,
  type DocColumn, type DocDisplay,
} from "./list";
import { titled } from "./model";
import type { Doc, Visibility } from "./types";

export function Landing({ folderId = null }: { folderId?: string | null }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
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
  const which: Visibility = folder?.visibility ?? display.which;
  const above = folderPath(docs.folders, folder?.parentId ?? null);
  const within = (doc: Doc): boolean => folderId === null || folderPath(docs.folders, doc.folderId).some((one) => one.id === folderId);
  const held = docs.docs.filter((one) => one.visibility === which && within(one));

  const actor = (doc: Doc): { name: string; face: ReactNode } => {
    const { type, id } = doc.updatedBy;
    if (type === "agent") {
      const agent = state.agents.find((one) => one.id === id);
      return { name: agent?.name ?? "An agent", face: <AgentAvatar agent={agent} size={20} /> };
    }
    const name = state.members.find((one) => one.userId === id)?.name || "Somebody";
    return { name, face: <PersonAvatar id={id} name={name} size={20} /> };
  };
  const rows = orderedDocs(docs.folders.filter((one) => one.visibility === which), held, display.order, display.dir, (doc) => actor(doc).name);

  const make = (): void =>
    void store.docs.act(async (workspace) => {
      const made = await store.client.docs.create(workspace, { folderId: folder?.id ?? null, visibility: which });
      store.docs.noted(made);
      go(href.doc(made.id));
    });

  const cells: Record<DocColumn, Omit<Column<Doc>, "id" | "name">> = {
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
      cell: (doc) => {
        const all = folderPath(docs.folders, doc.folderId);
        // On a folder's page only what lies below it is worth saying.
        const path = all.slice(all.findIndex((one) => one.id === folderId) + 1).map((one) => one.name).join(" / ");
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
    ...display.columns.map((id) => ({ id, name: DOC_COLUMN_NAME[id], ...cells[id] })),
  ];

  const newOne = <Button size="sm" kind="primary" onClick={make}>New document</Button>;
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
            "Documents"
          ) : (
            <Trail parent="Documents" to={href.section("docs")} through={above.map((one) => ({ name: one.name, to: href.docFolder(one.id) }))}>
              {folder.name}
            </Trail>
          )
        }
      >
        {rows.length > 0 && (
          <DisplayButton
            order={display.order}
            dir={display.dir}
            columns={display.columns}
            orders={DOC_ORDERS}
            orderName={DOC_ORDER_NAME}
            allColumns={DOC_COLUMNS}
            columnName={DOC_COLUMN_NAME}
            firstDir={DOC_FIRST_DIR}
            onChange={change}
          />
        )}
        {writes && !nothing && <IconButton icon={Plus} label="New document" size="compact" onClick={make} />}
      </PageHeader>
      <PageBody wide>
        {!docs.loaded ? (
          <Skeleton rows={5} />
        ) : docs.failed && docs.docs.length === 0 ? (
          <Failed failed action={<Button size="sm" onClick={() => void store.docs.load()}>Retry</Button>}>The documents did not load.</Failed>
        ) : folderId !== null && folder === null ? (
          <Empty action={<Button size="sm" onClick={() => go(href.section("docs"))}>All documents</Button>}>This folder does not exist, or you may not see it.</Empty>
        ) : docs.docs.length === 0 ? (
          <Empty {...(writes && { action: newOne })}>Nothing is written yet.</Empty>
        ) : (
          <Stack gap="s">
            {folder === null && (
              <Tabs<Visibility>
                label="Which documents"
                items={(["workspace", "private"] as const).map((one) => ({ value: one, label: SIDE_NAME[one], count: docs.docs.filter((doc) => doc.visibility === one).length }))}
                value={which}
                onChange={(next) => change({ which: next })}
              />
            )}
            {rows.length === 0 ? (
              <Empty {...(writes && { action: newOne })}>{folder !== null ? "This folder is empty." : which === "private" ? "Private documents are yours alone." : "Nothing is shared yet."}</Empty>
            ) : (
              table
            )}
          </Stack>
        )}
      </PageBody>
      {at !== null && <ActionMenu at={at} label={`Actions for ${titled(at.one.title)}`} items={actions.items({ kind: "doc", item: at.one })} onClose={() => setAt(null)} />}
      {actions.dialogs}
    </>
  );
}
