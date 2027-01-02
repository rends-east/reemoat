import { actionFor } from "../shortcuts";
import { MoreMenu } from "../MoreMenu";
import { ControlLine, Docked, Empty, Text, Trail, UnreadCount, GrowArea, Reserve } from "@reemoat/ui";
import { Copy, Lock, MessageSquare, Trash2, ArrowLeft, RotateCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Icon, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { currentLayers, keysFree } from "../../ui/overlay";
import { useApp } from "../context";
import { useMedia } from "../hooks";
import { ago, copy, PageBody } from "../parts";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import type { Opened } from "./box";
import { HistoryPage } from "./History";
import { useDocActions } from "./docActions";
import { folderPath } from "./list";
import { Landing } from "./Landing";
import { trailHead, useDocs, useDocSide } from "./hooks";
import { MakeTask, type TaskFrom } from "./MakeTask";
import { TextEditor, type EditorHandle, type Marked, type Passage } from "../editor/TextEditor";
import { titled } from "./model";
import type { DocSession } from "./save";
import { Talk, type Quote } from "./Talk";

export function DocsPage({ id, folderId, sub }: { id: string | null; folderId: string | null; sub?: string }): ReactNode {
  return id === null ? <Landing key={folderId ?? ""} folderId={folderId} /> : <DocPage key={id} id={id} {...(sub !== undefined && { sub })} />;
}

function DocPage({ id, sub }: { id: string; sub?: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  useDocs();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const asked = store.docs.open(id);
    void asked.then((found) => live && setOpened(found));
    return () => {
      live = false;
      void asked.then(() => store.docs.leave(id, w));
    };
  }, [store, id, attempt]);

  const session = store.docs.session(id);
  if (session !== undefined) {
    const history = /^history(?:\/(\d+))?$/.exec(sub ?? "");
    if (history === null || session.gone) return <Editing id={id} session={session} heading={history === null ? sub : undefined} />;
    return <HistoryPage docId={id} session={session} number={history[1] === undefined ? null : Number(history[1])} />;
  }
  return (
    <>
      <PageHeader title="Documents" />
      <PageBody>
        {opened === null ? (
          <Skeleton rows={6} />
        ) : typeof opened === "object" && "failed" in opened ? (
          <Empty page act={{ icon: RotateCw, label: "Try again", onPress: () => (setOpened(null), setAttempt(attempt + 1)), fill: true }}>{opened.failed}</Empty>
        ) : (
          <Empty page act={{ icon: ArrowLeft, label: "Go to documents", onPress: () => go(href.section("docs")), fill: true }}>This document does not exist, or you may not see it</Empty>
        )}
      </PageBody>
    </>
  );
}

function stateWords(session: DocSession): string {
  if (session.state === "saving") return "Saving…";
  if (session.state === "error") return "Not saved";
  if (session.state === "conflict") return "Saving stopped";
  if (session.state === "too_long") return "Too long to save";
  return session.dirty ? "Not saved yet" : "Saved";
}

function Editing({ id, session, heading }: { id: string; session: DocSession; heading: string | undefined }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const shell = useShell();
  const wide = useMedia("(min-width: 1280px)");
  const meta = docs.docs.find((one) => one.id === id);
  const [side] = useDocSide();
  const actions = useDocActions(id);
  const [panel, setPanel] = useState(state.focus?.taskId === id);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [from, setFrom] = useState<TaskFrom | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const [found, setFound] = useState<ReadonlySet<string> | null>(null);
  const [headings, setHeadings] = useState<{ pos: number; level: number; text: string; slug: string }[]>([]);
  const editor = useRef<EditorHandle | null>(null);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const fresh = useRef(session.title === "" && session.content === "");
  const { gone, content } = session;
  const threads = docs.comments.get(id);
  const waiting = threads?.filter((one) => one.parentId === null && one.resolved === null).length ?? 0;
  const passages = useMemo<Marked[]>(
    () => (threads ?? []).flatMap((one) => (one.parentId === null && one.quote !== null ? [{ id: one.id, quote: one.quote, prefix: one.prefix ?? "", suffix: one.suffix ?? "", open: one.resolved === null }] : [])),
    [threads],
  );

  useEffect(() => {
    if (!gone) void store.docs.loadTalk(id);
  }, [store, id, gone]);
  useEffect(() => {
    if (state.focus?.taskId === id) setPanel(true);
  }, [state.focus, id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (actionFor(event, ["docSave"]) === null) return;
      event.preventDefault();
      if (keysFree(currentLayers())) void store.docs.session(id)?.retry();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, id]);
  useEffect(() => {
    if (lit === null) return;
    const over = window.setTimeout(() => setLit(null), 1600);
    return () => window.clearTimeout(over);
  }, [lit]);

  const show = (comment: string): void => {
    if (!wide) setPanel(false);
    setLit(comment);
    window.setTimeout(() => editor.current?.reveal(comment));
  };
  const opened = (comment: string): void => {
    setPanel(true);
    window.setTimeout(() => document.getElementById(comment)?.scrollIntoView({ block: "center" }), 50);
  };
  const comment = useCallback((one: Passage) => {
    if (one.quote.length > 4000) return void toast("error", "Select 4000 characters at most to comment on.");
    setQuote(one);
    setPanel(true);
  }, []);

  const outlined = headings.filter((one) => one.level <= 3);

  return (
    <>
      <PageHeader
        title={
          <>
            {shell.phone ? (
              <span className="min-w-0 truncate">{titled(session.title)}</span>
            ) : (
              <Trail parent={trailHead(side, meta?.visibility ?? "workspace")} to={href.section("docs")} through={folderPath(docs.folders, meta?.folderId ?? null).map((one) => ({ name: one.name, to: href.docFolder(one.id) }))}>
                {titled(session.title)}
              </Trail>
            )}
            {side === "all" && meta?.visibility === "private" && <Icon as={Lock} size={14} />}
          </>
        }
      >
        {!gone && (
          <span className="mr-2">
            <Reserve widest={[<Text role="caption">Not saved yet</Text>]}>
              <span role="status" className={`text-2xs whitespace-nowrap ${session.state === "saved" || session.state === "saving" ? "text-faint" : "font-semibold text-danger"}`}>
                {stateWords(session)}
              </span>
            </Reserve>
          </span>
        )}
        {session.state === "error" && <Button size="sm" onClick={() => void session.retry()}>Retry</Button>}
        {!gone && (
          <>
            <span className="relative flex">
              <IconButton icon={MessageSquare} label={`Discussions, ${waiting} open`} size={shell.phone ? "bar" : "nav"} active={panel} onClick={() => {
                const one = panel ? null : (editor.current?.selection() ?? null);
                if (one === null) setPanel(!panel);
                else comment(one);
              }} />
              {waiting > 0 && <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0"><UnreadCount>{waiting}</UnreadCount></span>}
            </span>
            {meta !== undefined && (
              <ControlLine size={shell.phone ? "md" : "sm"}>
                <MoreMenu label="Document actions" items={() => actions.items({ kind: "doc", item: meta })} />
              </ControlLine>
            )}
          </>
        )}
      </PageHeader>
      <div className="relative flex min-h-0 flex-1">
        <Docked slot={setDock}>
          <div
            data-scroll
            data-pulls=""
            className="relative min-h-0 min-w-0 flex-1 overflow-y-auto"
            onClick={(event) => {
              const at = event.target as HTMLElement;
              if (at !== event.currentTarget && at.dataset["under"] === undefined) return;
              const text = event.currentTarget.querySelector(".te-text")?.lastElementChild;
              editor.current?.focus(text != null && event.clientY > text.getBoundingClientRect().bottom ? "below" : "end");
            }}
          >
            <div data-under className="mx-auto min-h-full w-full max-w-3xl px-bar-4 py-5 sm:px-bar-8">
              {session.problem !== null && <p role="alert" className="mb-2 text-xs text-danger">{session.problem} Your text is kept here.</p>}
              {session.unkept && session.dirty && <p role="alert" className="mb-2 text-xs text-danger">This device could not keep a draft. Keep this tab open until the text is saved.</p>}
              {gone && (
                <div role="alert" className="mb-3 rounded-lg border border-danger/50 p-3 text-sm">
                  <p>This document was deleted, or you may no longer see it.{session.dirty || session.copies.length > 0 ? " Copy what was not saved before you discard it." : ""}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {session.dirty && <Button size="sm" onClick={() => copy(`${session.title}\n\n${content}`, "Text")}>Copy the text</Button>}
                    <Button
                      size="sm"
                      tone="ghost"
                      onClick={() => {
                        store.docs.discard(id);
                        go(href.section("docs"));
                      }}
                    >
                      {session.dirty || session.copies.length > 0 ? "Discard and close" : "Close"}
                    </Button>
                  </div>
                </div>
              )}
              {session.copies.map((one, at) => (
                <Copied key={`${at}:${one.title}:${one.content.length}`} title={one.title} content={one.content} onDrop={() => session.dropCopy(at)} />
              ))}
              {meta !== undefined && !gone && (
                <p className="mb-1 text-2xs text-faint">
                  {meta.visibility === "private" ? "Private" : "Shared"} · changed {ago(meta.updatedAt)}
                </p>
              )}
              <div className="-ml-2 mb-2">
                <GrowArea
                  {...VERBATIM_FIELD}
                  look="title"
                  maxLength={300}
                  autoFocus={fresh.current}
                  readOnly={gone}
                  value={session.title}
                  aria-label="Title"
                  placeholder="Untitled"
                  onChange={(event) => session.edit({ title: event.target.value.replaceAll("\n", " ") })}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    editor.current?.focus("start");
                  }}
                />
              </div>
              <TextEditor
                value={content}
                {...(!gone && { onChange: (text: string) => session.edit({ content: text }), onComment: comment, onTask: setFrom })}
                readOnly={gone}
                placeholder="Write, or press / for blocks"
                label="Text"
                docId={id}
                passages={passages}
                lit={lit}
                onPassage={opened}
                onFound={setFound}
                onHeadings={setHeadings}
                {...(heading !== undefined && { heading })}
                handle={editor}
                dock={dock}
              />
            </div>
          </div>
        </Docked>
        {wide && !panel && outlined.length >= 3 && (
          <nav aria-label="Outline" className="w-52 shrink-0 overflow-y-auto border-l border-edge p-bar-3">
            {outlined.map((one) => (
              <button
                key={one.pos}
                type="button"
                onClick={() => editor.current?.show(one.pos)}
                style={{ paddingLeft: (one.level - 1) * 10 + 8 }}
                className="tap block w-full truncate rounded-md py-1 text-left text-xs text-muted hover:bg-hover hover:text-fg"
              >
                {one.text}
              </button>
            ))}
          </nav>
        )}
        {panel && !gone && (
          <Talk docId={id} found={found} quote={quote} onQuote={setQuote} onShow={show} onClose={() => setPanel(false)} />
        )}
      </div>
      {actions.dialogs}
      {from !== null && <MakeTask docId={id} session={session} from={from} onClose={() => setFrom(null)} />}
    </>
  );
}

function Copied({ title, content, onDrop }: { title: string; content: string; onDrop: () => void }): ReactNode {
  const [armed, setArmed] = useState(false);
  return (
    <section aria-label="Your text" className="mb-3 rounded-lg border border-danger/50 p-3">
      <p className="text-sm font-semibold">Somebody else changed this document.</p>
      <p className="mb-2 text-xs text-muted">The editor now holds their text. Yours is below: carry over what you want, then discard this copy to go on saving.</p>
      <p className="truncate text-xs font-semibold">{titled(title)}</p>
      <div className="rounded-md bg-raised">
        <GrowArea {...VERBATIM_FIELD} look="mono" least={3} most={12} readOnly value={content} aria-label="Your text, not saved" />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => copy(content === "" ? title : content, "Your text")}>
          <Icon as={Copy} size={12} />
          Copy
        </Button>
        <TwoStep
          armed={armed}
          onArm={setArmed}
          question="Discard your copy? It cannot be brought back."
          act={{ label: "Discard", danger: true, icon: Trash2 }}
          onAct={onDrop}
          rest={<Button size="sm" tone="ghost" onClick={() => setArmed(true)}>Discard my copy</Button>}
        />
      </div>
    </section>
  );
}
