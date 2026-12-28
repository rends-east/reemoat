import { isTypingInto } from "../../keys";
import { actionFor, chorded, hinted } from "../shortcuts";
import { MoreMenu } from "../MoreMenu";
import type { MenuItem } from "@reemoat/ui";
import { Button as KitButton, Card, FormGroup, FormRow, List, ListRow, Section, Text, UnreadCount, GrowArea, Reserve } from "@reemoat/ui";
import { BookOpen, Copy, History as HistoryIcon, ListPlus, Lock, MessageSquare, MessageSquarePlus, PencilLine, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Empty, Icon, IconButton, Skeleton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { toast } from "../../ui/Toast";
import { currentLayers, keysFree } from "../../ui/overlay";
import { useApp } from "../context";
import { AttachButton, useFileTarget } from "../fileUi";
import { fileRefusal } from "../files";
import { useMedia } from "../hooks";
import { ago, copy, PageBody } from "../parts";
import { rightsOf } from "../roles";
import { go, href } from "../route";
import { PageHeader, useShell } from "../shell/PageHeader";
import type { Opened } from "./box";
import { DocTree } from "./DocTree";
import type { Doc } from "./types";
import { History } from "./History";
import { useDocs } from "./hooks";
import { MakeTask, type TaskFrom } from "./MakeTask";
import { anchor, linkLabel, outline, titled, toggled } from "./model";
import { Rendered } from "./Rendered";
import type { DocSession } from "./save";
import { offeredIn, triggerAt } from "./suggest";
import { SuggestArea } from "./SuggestArea";
import { Talk, type Quote } from "./Talk";

export function DocsPage({ id }: { id: string | null }): ReactNode {
  return id === null ? <Landing /> : <DocPage key={id} id={id} />;
}

function who(actor: Doc["updatedBy"], members: readonly { userId: string; name: string }[], agents: readonly { id: string; name: string }[]): string {
  if (actor.type === "agent") return agents.find((one) => one.id === actor.id)?.name ?? "An agent";
  return members.find((one) => one.userId === actor.id)?.name || "Somebody";
}

function Landing(): ReactNode {
  const { store, state } = useApp();
  const shell = useShell();
  const docs = useDocs();
  const listed = shell.phone || shell.collapsed;
  const writes = rightsOf(state.workspace?.role).write;
  const recent = [...docs.docs].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8);
  const make = (): void =>
    void store.docs.act(async (workspace) => {
      const made = await store.client.docs.create(workspace, { folderId: null, visibility: "workspace" });
      store.docs.noted(made);
      go(href.doc(made.id));
    });
  return (
    <>
      <PageHeader title="Documents" />
      <PageBody>
        <div className="flex flex-col items-start gap-3">
          {recent.length === 0 && docs.loaded && <p className="text-sm text-muted">Write things down once, for people and agents to read, comment on and turn into tasks.</p>}
          {writes && <Button size="sm" tone="primary" onClick={make}>New document</Button>}
        </div>
        {recent.length > 0 && (
          <Section title="Recently changed">
            <List>
              {recent.map((doc) => (
                <ListRow
                  key={doc.id}
                  title={<a href={href.doc(doc.id)} className={`after:absolute after:inset-0 ${doc.title === "" ? "text-faint" : ""}`}>{titled(doc.title)}</a>}
                  aside={`${who(doc.updatedBy, state.members, state.agents)} · ${ago(doc.updatedAt)}`}
                />
              ))}
            </List>
          </Section>
        )}
        {recent.length === 0 && docs.loaded && (
          <Section title="Recently changed">
            <FormGroup><FormRow label={<Text tone="muted">Nothing is written yet.</Text>} /></FormGroup>
          </Section>
        )}
        {listed && (
          <Section title="All documents">
            <Card><DocTree openId={null} /></Card>
          </Section>
        )}
      </PageBody>
    </>
  );
}

function DocPage({ id }: { id: string }): ReactNode {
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
      // Named, since by now the page may be in another workspace.
      void asked.then(() => store.docs.leave(id, w));
    };
  }, [store, id, attempt]);

  const session = store.docs.session(id);
  if (session !== undefined) return <Editing id={id} session={session} />;
  return (
    <>
      <PageHeader title="Documents" />
      <PageBody>
        {opened === null ? (
          <Skeleton rows={6} />
        ) : typeof opened === "object" && "failed" in opened ? (
          <Empty failed action={<Button size="sm" onClick={() => (setOpened(null), setAttempt(attempt + 1))}>Retry</Button>}>{opened.failed}</Empty>
        ) : (
          <Empty action={<Button size="sm" onClick={() => go(href.section("docs"))}>All documents</Button>}>This document does not exist, or you may not see it.</Empty>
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

function Editing({ id, session }: { id: string; session: DocSession }): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const shell = useShell();
  const wide = useMedia("(min-width: 1280px)");
  const meta = docs.docs.find((one) => one.id === id);
  const [writing, setWriting] = useState(session.content === "");
  const [panel, setPanel] = useState(state.focus?.taskId === id);
  const [history, setHistory] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const [from, setFrom] = useState<TaskFrom | null>(null);
  const [uploading, setUploading] = useState(0);
  const area = useRef<HTMLTextAreaElement | null>(null);
  const read = useRef<HTMLDivElement | null>(null);
  const goTo = useRef<{ start: number; end: number } | null>(null);
  const fresh = useRef(session.title === "" && session.content === "");
  const { gone, content } = session;
  const waiting = docs.comments.get(id)?.filter((one) => one.parentId === null && one.resolved === null).length ?? 0;

  useEffect(() => {
    if (!gone) void store.docs.loadTalk(id);
  }, [store, id, gone]);
  useEffect(() => {
    if (state.focus?.taskId === id) setPanel(true);
  }, [state.focus, id]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const what = actionFor(event, ["docWrite", "docSave"]);
      if (what === null || (isTypingInto(event.target) && !chorded(what))) return;
      event.preventDefault();
      if (!keysFree(currentLayers())) return;
      if (what === "docWrite") setWriting((now) => !now);
      else void store.docs.session(id)?.retry();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store, id]);

  const select = (start: number, end: number): void => {
    goTo.current = { start, end };
    setWriting(true);
    if (!wide) setPanel(false);
  };
  useEffect(() => {
    const to = goTo.current;
    const box = area.current;
    if (to === null || box === null) return;
    goTo.current = null;
    box.focus();
    box.setSelectionRange(to.start, to.end);
    // The box grows with its text, so the page is what scrolls.
    const line = box.value.slice(0, to.start).split("\n").length;
    box.closest("[data-scroll]")?.scrollTo({ top: box.offsetTop + line * 22 - 160 });
  });

  /** What is selected, in the box or in the text as read. */
  const picked = (): { start: number; end: number; text: string } | null => {
    if (writing) return selection;
    const chosen = window.getSelection();
    const text = chosen?.toString().trim() ?? "";
    if (text === "" || read.current?.contains(chosen!.anchorNode) !== true) return null;
    // The words around it say which of a repeated phrase was meant.
    const range = chosen!.getRangeAt(0);
    const before = document.createRange();
    before.selectNodeContents(read.current);
    before.setEnd(range.startContainer, range.startOffset);
    const after = document.createRange();
    after.selectNodeContents(read.current);
    after.setStart(range.endContainer, range.endOffset);
    const found = anchor(content, text, before.toString().slice(-64), after.toString().slice(0, 64));
    return { start: found?.start ?? 0, end: found?.end ?? 0, text };
  };

  const comment = (): void => {
    const one = picked();
    if (one !== null && one.text.length > 4000) return void toast("error", "Select 4000 characters at most to comment on.");
    setQuote(one === null ? null : { quote: one.text, prefix: content.slice(Math.max(0, one.start - 64), one.start), suffix: content.slice(one.end, one.end + 64) });
    setPanel(true);
  };

  const task = (): void => {
    const one = picked();
    if (one === null) return void toast("error", "Select the words the task is to be made from.");
    setFrom({ kind: "selection", text: one.text });
  };

  const toggle = useCallback((line: number) => session.edit({ content: toggled(session.content, line) }), [session]);
  const fromItem = useCallback((line: number, text: string) => setFrom({ kind: "item", line, text }), []);

  const put = (words: string): void => {
    const box = area.current;
    const now = session.content;
    const at = box === null ? now.length : box.selectionStart;
    session.edit({ content: `${now.slice(0, at)}${words}${now.slice(at)}` });
  };
  const attach = (files: File[]): void => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    for (const file of files) {
      setUploading((n) => n + 1);
      store.client.docs.keep(w, file, file.name).then(
        (kept) => {
          setUploading((n) => n - 1);
          put(`${kept.type.startsWith("image/") ? "!" : "!file"}[${linkLabel(kept.name)}](attachment://${kept.id})\n`);
        },
        (cause) => {
          setUploading((n) => n - 1);
          toast("error", `${file.name}: ${fileRefusal(cause)}`);
        },
      );
    }
  };
  const target = useFileTarget(gone ? null : attach);
  const headings = outline(content);

  return (
    <>
      <PageHeader
        title={
          <>
            {meta?.visibility === "private" && <Icon as={Lock} size={13} className="text-muted" />}
            <a href={href.section("docs")} className="hidden text-muted hover:text-fg sm:inline">Documents</a>
            <span className="hidden text-faint sm:inline">/</span>
            <span className="min-w-0 truncate">{titled(session.title)}</span>
          </>
        }
      >
        {!gone && (
          <Reserve widest={[<Text role="caption">Not saved yet</Text>]}>
            <span role="status" className={`text-2xs whitespace-nowrap ${session.state === "saved" || session.state === "saving" ? "text-faint" : "font-semibold text-danger"}`}>
              {stateWords(session)}
            </span>
          </Reserve>
        )}
        {session.state === "error" && <Button size="sm" onClick={() => void session.retry()}>Retry</Button>}
        {!gone && (
          <>
            <IconButton icon={writing ? BookOpen : PencilLine} label={writing ? "Read" : "Write"} title={hinted(writing ? "Read" : "Write", "docWrite")} size="nav" onClick={() => setWriting(!writing)} />
            <span className="relative flex">
              <IconButton icon={MessageSquare} label={`Discussions, ${waiting} open`} size="nav" active={panel} onClick={() => setPanel(!panel)} />
              {waiting > 0 && <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0"><UnreadCount>{waiting}</UnreadCount></span>}
            </span>
            <MoreMenu
              label="Document actions"
              items={[
                ...(shell.phone ? [] : ([{ kind: "act", icon: ListPlus, label: "Create a task from the selection", onPick: task }] satisfies MenuItem[])),
                { kind: "act", icon: MessageSquarePlus, label: "Comment on the selection or the document", onPick: comment },
                { kind: "act", icon: HistoryIcon, label: "History", onPick: () => setHistory(true) },
              ]}
            />
          </>
        )}
      </PageHeader>
      <div className="relative flex min-h-0 flex-1">
        <div data-scroll className="relative min-h-0 min-w-0 flex-1 overflow-y-auto" {...target.handlers}>
          <div className={`mx-auto w-full max-w-3xl px-bar-4 py-5 sm:px-bar-8 ${target.over ? "bg-raised" : ""}`}>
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
                  setWriting(true);
                  window.setTimeout(() => area.current?.focus());
                }}
              />
            </div>
            {writing && !gone ? (
              <>
                <div className="-ml-2">
                  <SuggestArea
                    areaRef={area}
                    value={content}
                    list="below"
                    aria-label="Text"
                    placeholder="Write in Markdown. @ names people, agents and documents, # names tasks."
                    trigger={triggerAt}
                    options={(at) => offeredIn(state, docs.docs, at)}
                    onText={(text) => session.edit({ content: text })}
                    onPick={(one, at) => {
                      const head = `${content.slice(0, at.start)}${one.insert} `;
                      session.edit({ content: head + content.slice(at.start + 1 + at.query.length).replace(/^ /, "") });
                      return head.length;
                    }}
                    onSelect={(event) => {
                      const { selectionStart: start, selectionEnd: end, value } = event.currentTarget;
                      setSelection(start === end ? null : { start, end, text: value.slice(start, end).trim() });
                    }}
                    look="mono"
                    least="half"
                    most="none"
                  />
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                  <AttachButton onPick={attach} />
                  {uploading > 0 && <span role="status">Uploading {uploading === 1 ? "a file" : `${uploading} files`}…</span>}
                  {shell.phone && selection !== null && <KitButton size="sm" kind="quiet" onClick={task}>Task from selection</KitButton>}
                </div>
              </>
            ) : (
              <div ref={read} className="min-h-[30dvh]">
                {content === "" ? (
                  <p className="text-sm text-faint">This document is empty.</p>
                ) : (
                  <Rendered content={content} onToggle={gone ? undefined : toggle} onTask={gone ? undefined : fromItem} />
                )}
                {shell.phone && !gone && <KitButton size="sm" kind="quiet" onClick={task}>Task from selection</KitButton>}
              </div>
            )}
          </div>
        </div>
        {wide && !panel && headings.length >= 3 && (
          <nav aria-label="Outline" className="w-52 shrink-0 overflow-y-auto border-l border-edge p-bar-3">
            {headings.map((one) => (
              <button
                key={one.line}
                type="button"
                onClick={() => {
                  if (!writing) return void document.getElementById(`h-${one.line}`)?.scrollIntoView({ block: "start" });
                  const start = content.split("\n").slice(0, one.line - 1).join("\n").length + (one.line > 1 ? 1 : 0);
                  select(start, start);
                }}
                style={{ paddingLeft: (one.level - 1) * 10 + 8 }}
                className="tap block w-full truncate rounded-md py-1 text-left text-xs text-muted hover:bg-raised hover:text-fg"
              >
                {one.text}
              </button>
            ))}
          </nav>
        )}
        {panel && !gone && (
          <Talk docId={id} content={content} quote={quote} onQuote={setQuote} onShow={select} onClose={() => setPanel(false)} />
        )}
      </div>
      {history && <History docId={id} session={session} onClose={() => setHistory(false)} />}
      {from !== null && <MakeTask docId={id} session={session} from={from} onClose={() => setFrom(null)} />}
    </>
  );
}

/** Words of the person's that found no place, to be carried over by hand. */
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
