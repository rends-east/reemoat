/** The versions of one document on a page of their own: the list, the chosen one's text, and putting it back. */
import { Button, Confirm, Empty, IconButton, Link, Notice, Page, PaneRow, Panes, Skeleton, Trail } from "@reemoat/ui";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../http";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { TextEditor } from "../editor/TextEditor";
import { ago } from "../parts";
import { go, href, redirect } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import { actorName } from "../talk";
import { useDocs } from "./hooks";
import { folderPath } from "./list";
import { titled } from "./model";
import type { DocSession } from "./save";
import type { DocVersion } from "./types";

export function HistoryPage({ docId, session, number }: { docId: string; session: DocSession; number: number | null }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const names = useNames();
  const shell = useShell();
  const w = state.workspace?.id ?? "";
  const [versions, setVersions] = useState<DocVersion[] | null>(null);
  const [chosen, setChosen] = useState<DocVersion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const pushed = useRef(false);
  const revision = session.base.revision;

  useEffect(() => {
    let live = true;
    void session
      .flush()
      .then(() => store.client.docs.versions(w, docId))
      .then(
        (found) => live && setVersions(found),
        (cause) => live && setError(errorText(cause)),
      );
    return () => void (live = false);
  }, [store, w, docId, session, revision]);

  const current = versions?.[0]?.number ?? null;
  const shown = number ?? (shell.phone ? null : current);
  useEffect(() => {
    if (shown === null) return void setChosen(null);
    let live = true;
    store.client.docs.version(w, docId, shown).then(
      (found) => live && (setError(null), setChosen(found)),
      (cause) => live && setError(errorText(cause)),
    );
    return () => void (live = false);
  }, [store, w, docId, shown, revision]);

  // On a phone a version is a step further, so that back returns to the list; on a desktop it is not, so that back leaves to the text.
  const show = (n: number): void => {
    if (!shell.phone) return redirect(href.docHistory(docId, n));
    pushed.current = true;
    go(href.docHistory(docId, n));
  };
  const toList = (): void => (pushed.current ? window.history.back() : redirect(href.docHistory(docId)));

  const restore = async (n: number): Promise<void> => {
    setAsked(false);
    setBusy(true);
    await session.flush();
    if (session.dirty || session.copies.length > 0) {
      setBusy(false);
      return setError("Your last changes are not saved yet. Save or discard them first.");
    }
    const done = await store.docs.act(async () => {
      await store.client.docs.patch(w, docId, { baseRevision: session.base.revision, restore: n });
    });
    await session.refresh();
    setBusy(false);
    if (done) go(href.doc(docId));
  };

  const meta = docs.docs.find((one) => one.id === docId);
  const through = [
    ...folderPath(docs.folders, meta?.folderId ?? null).map((one) => ({ name: one.name, to: href.docFolder(one.id) })),
    { name: titled(session.title), to: href.doc(docId) },
  ];
  const linesOf = (one: DocVersion): string[] => [
    `${actorName(one.by, names)} · ${ago(one.updatedAt)}`,
    ...(one.contributors.length > 0 ? [`with ${one.contributors.map((who) => actorName(who, names)).join(", ")}`] : []),
    ...(one.action === "restore" ? [`Restored from version ${one.from}`] : one.action === "create" ? ["Created"] : []),
    ...(one.message === null ? [] : [one.message]),
  ];
  const version = chosen !== null && chosen.number === shown ? chosen : null;
  const onVersion = shell.phone && shown !== null;

  return (
    <>
      <PageHeader
        {...(onVersion && { back: <IconButton icon={ArrowLeft} label="All versions" onClick={toList} /> })}
        // A phone has room for the document's name and no more.
        title={
          shell.phone ? (
            onVersion ? (
              `Version ${shown}`
            ) : (
              <Trail parent={titled(session.title)} to={href.doc(docId)}>
                History
              </Trail>
            )
          ) : (
            <Trail parent="Documents" to={href.section("docs")} through={through}>
              History
            </Trail>
          )
        }
      >
        {(!shell.phone || onVersion) && (
          <Button size="sm" kind="primary" busy={busy} disabled={version === null || version.number === current} onClick={() => setAsked(true)}>
            {shell.phone ? "Restore" : "Restore this version"}
          </Button>
        )}
      </PageHeader>
      {error !== null && <Notice tone="warn">{error}</Notice>}
      {versions === null ? (
        error === null && (
          <Page scroll>
            <Skeleton rows={4} />
          </Page>
        )
      ) : (
        <Panes
          label="Versions"
          {...(shell.phone && { only: shown === null ? ("list" as const) : ("body" as const) })}
          list={versions.map((one) => (
            <PaneRow
              key={one.number}
              title={`Version ${one.number}`}
              {...(one.number === current && { tag: "Current" })}
              lines={linesOf(one)}
              current={one.number === shown}
              onPress={() => show(one.number)}
            >
              {one.taskId === null ? undefined : <Link href={href.task(one.taskId)}>Its task</Link>}
            </PaneRow>
          ))}
        >
          {version === null ? (
            error === null && (
              <Page scroll>
                <Skeleton rows={6} />
              </Page>
            )
          ) : (
            <Page scroll title={titled(version.title)}>
              {(version.content ?? "") === "" ? <Empty>This version has no text.</Empty> : <TextEditor key={version.number} value={version.content ?? ""} readOnly label={`Version ${version.number}`} />}
            </Page>
          )}
        </Panes>
      )}
      {asked && version !== null && (
        <Confirm title={`Restore version ${version.number}?`} confirm="Restore" onClose={() => setAsked(false)} onConfirm={() => void restore(version.number)}>
          It becomes a new version.
        </Confirm>
      )}
    </>
  );
}
