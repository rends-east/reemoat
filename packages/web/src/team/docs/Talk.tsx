import { COARSE, ReplyRow, Segments, Text } from "@reemoat/ui";
import { Check, RotateCcw, Send, Square, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode, useLayoutEffect, useRef } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Icon, IconButton, TwoStep } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { mayStop, rightsOf } from "../roles";
import { ago, AgentAvatar, PersonAvatar } from "../parts";
import { startBar } from "../agents/model";
import { cutWords, droppedWords } from "../reasons";
import { machineName, TryNow, useTrouble } from "../task/trouble";
import { AgentName } from "../agents/AgentLink";
import { actorName, composed, insertMention, mentionAt, MENTION_TYPE_NAME, offered, outcomeWords, readDraft, shownText, EMPTY_DRAFT, type Draft, type Mention } from "../talk";
import { isActive, type Outcome } from "../types";
import { useDocs } from "./hooks";
import { DOC_KEYS } from "./shelf";
import { SuggestArea, type Option } from "./SuggestArea";
import type { DocComment } from "./types";

export interface Quote {
  quote: string;
  prefix: string;
  suffix: string;
}

export function Talk({
  docId,
  found,
  quote,
  onQuote,
  onShow,
  onClose,
}: {
  docId: string;
  /** Which discussions' words are still in the text; null before the text is drawn. */
  found: ReadonlySet<string> | null;
  quote: Quote | null;
  onQuote: (next: Quote | null) => void;
  onShow: (commentId: string) => void;
  onClose: () => void;
}): ReactNode {
  const { store, state } = useApp();
  const docs = useDocs();
  const names = useNames();
  const [done, setDone] = useState(false);
  const all = docs.comments.get(docId);
  const roots = all?.filter((one) => one.parentId === null) ?? [];
  const shown = roots.filter((one) => (one.resolved !== null) === done);
  const runs = docs.runs.get(docId) ?? [];
  const latest = [...new Map([...runs].sort((a, b) => a.queuedAt - b.queuedAt).map((run) => [run.agentId, run])).values()].filter((run) => isActive(run) || run.status === "failed" || droppedWords(run.error?.code, "") !== null);
  const troubled = useTrouble();
  const [told, setTold] = useState<ReadonlyMap<string, Outcome[]>>(new Map());
  const heard = (id: string, outcomes: Outcome[] | undefined): void => {
    if (outcomes !== undefined && outcomes.length > 0) setTold((held) => new Map(held).set(id, outcomes));
  };

  // A new passage asks for a comment: its field is under Open.
  useLayoutEffect(() => {
    if (quote !== null) setDone(false);
  }, [quote]);

  const focus = state.focus?.taskId === docId ? state.focus : null;
  useEffect(() => {
    if (focus === null || all === undefined) return;
    const found = all.find((one) => one.id === focus.commentId);
    if (found !== undefined) setDone(all.find((one) => one.id === (found.parentId ?? found.id))?.resolved != null);
    window.setTimeout(() => document.getElementById(focus.commentId ?? "")?.scrollIntoView({ block: "center" }));
    store.box.focused();
  }, [focus, all, store]);

  return (
    <aside aria-label="Discussions" className="absolute inset-0 z-10 flex min-h-0 flex-col bg-page lg:static lg:w-80 lg:shrink-0 lg:border-l lg:border-edge">
      <div className="flex shrink-0 items-center gap-1 border-b border-edge px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <Segments label="Discussions" items={[{ value: "open", label: `Open ${roots.filter((one) => one.resolved === null).length}` }, { value: "done", label: `Resolved ${roots.filter((one) => one.resolved !== null).length}` }]} value={done ? "done" : "open"} onChange={(next) => setDone(next === "done")} />
        </div>
        <IconButton icon={X} label="Close discussions" size="sm" onClick={onClose} />
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto p-bar-2">
        {latest.map((run) => {
          const trouble = troubled(run);
          const dropped = droppedWords(run.error?.code, names.agent(run.agentId));
          return (
          <div key={run.id} className="mb-2 flex items-center gap-2 rounded-md bg-surface px-2 py-1 text-xs">
            <AgentAvatar agent={state.agents.find((one) => one.id === run.agentId)} size={20} />
            <span className={`min-w-0 flex-1 wrap-anywhere ${run.status === "failed" ? "text-danger" : "text-muted"}`}>
              {trouble !== null ? (
                `${names.agent(run.agentId)}: ${trouble.then === null ? trouble.words : `${trouble.words}. ${trouble.then}`}`
              ) : dropped !== null ? (
                dropped
              ) : (
                <>
                  {names.agent(run.agentId)}{" "}
                  {run.status === "failed"
                    ? `failed: ${cutWords(run.error?.code, machineName(state.machines, run.machineId)) ?? run.error?.message ?? "the run did not finish"}. Reply to ask again.`
                    : run.cancelling
                      ? "is stopping"
                      : run.status === "queued"
                        ? "is waiting to start"
                        : "is working"}
                </>
              )}
            </span>
            {trouble?.kind === "held" && <TryNow agent={state.agents.find((one) => one.id === run.agentId)} />}
            {isActive(run) && !run.cancelling && mayStop(state.workspace?.role, state.me?.id, run, state.agents.find((one) => one.id === run.agentId)) && (
              <IconButton icon={Square} label={`Stop ${names.agent(run.agentId)}`} size="sm" onClick={() => void store.docs.act((w) => store.client.cancelRun(w, run.id)).then(() => store.docs.loadTalk(docId))} />
            )}
          </div>
          );
        })}
        {all === undefined && <p className="px-1 text-xs text-faint">Loading…</p>}
        {all !== undefined && shown.length === 0 && <p className="px-1 py-2 text-xs text-faint">{done ? "Nothing resolved." : "No open discussions."}</p>}
        {shown.map((root) => (
          <ThreadBox key={root.id} docId={docId} there={found === null || found.has(root.id)} root={root} replies={all!.filter((one) => one.parentId === root.id)} onShow={onShow} told={told} heard={heard} />
        ))}
      </div>
      {!done && (
        <div className="shrink-0 border-t border-edge p-2">
          {quote !== null && (
            <div className="mb-1 flex items-start gap-1 text-xs text-muted">
              <p className="line-clamp-3 min-w-0 flex-1 border-l-2 border-edge-strong pl-2 wrap-anywhere">{quote.quote}</p>
              <IconButton icon={X} label="Comment on the whole document instead" size="sm" onClick={() => onQuote(null)} />
            </div>
          )}
          <Write docId={docId} at="new" extra={quote ?? {}} about={quote} placeholder={quote === null ? "Comment on the document…" : "Comment on the selection…"} onSent={(id, outcomes) => (heard(id, outcomes), onQuote(null))} />
        </div>
      )}
    </aside>
  );
}

type Heard = (commentId: string, outcomes: Outcome[] | undefined) => void;

function ThreadBox({ docId, there, root, replies, onShow, told, heard }: { docId: string; there: boolean; root: DocComment; replies: DocComment[]; onShow: (commentId: string) => void; told: ReadonlyMap<string, Outcome[]>; heard: Heard }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const writes = rightsOf(state.workspace?.role).write;
  // Words kept for a reply are found again; else the field answers the head.
  const [replying, setReplying] = useState<{ id: string; tick: number } | null>(() => {
    const held = replies.find((one) => kept(slotOf(state.me?.id, state.workspace?.id, docId, one.id)).text.trim() !== "");
    return held === undefined ? null : { id: held.id, tick: 0 };
  });
  const resolve = (on: boolean): void => void store.docs.act((w) => store.client.docs.resolve(w, docId, root.id, on)).then(() => store.docs.loadTalk(docId));
  const target = replies.find((one) => one.id === replying?.id) ?? root;
  const toHead = (focus: boolean): void => setReplying({ id: root.id, tick: focus ? Date.now() : 0 });
  return (
    <article className="mb-2 rounded-lg bg-surface">
      <div className="p-2">
        {root.quote !== null &&
          (!there ? (
            <p className="mb-2 border-l-2 border-edge pl-2 text-xs text-faint wrap-anywhere">
              <span className="line-clamp-2">{root.quote}</span>
              The text has changed.
            </p>
          ) : (
            <button type="button" onClick={() => onShow(root.id)} title="Show in the text" className="tap mb-2 block w-full border-l-2 border-edge-strong pl-2 text-left text-xs text-muted hover:text-fg">
              <span className="line-clamp-3 wrap-anywhere">{root.quote}</span>
            </button>
          ))}
        <div className="flex flex-col gap-2">
          {[root, ...replies].map((comment) => (
            <Said key={comment.id} docId={docId} comment={comment} outcomes={told.get(comment.id)} {...(writes && root.resolved === null && comment.id !== root.id && { onReply: () => setReplying({ id: comment.id, tick: Date.now() }) })} />
          ))}
        </div>
        <div className="mt-1">
          <Button size="sm" tone="ghost" onClick={() => resolve(root.resolved === null)}>
            <Icon as={root.resolved === null ? Check : RotateCcw} size={13} />
            {root.resolved === null ? "Resolve" : "Reopen"}
          </Button>
        </div>
      </div>
      {writes && root.resolved === null && (
        <Write
          key={target.id}
          docId={docId}
          at={target.id}
          extra={{ parentId: target.id }}
          placeholder={target.id === root.id ? "Leave a reply…" : `Reply to ${actorName(target.by, names)}…`}
          onSent={(id, outcomes) => (heard(id, outcomes), target.id !== root.id && toHead(!window.matchMedia(COARSE).matches))}
          row={{ tick: replying?.tick ?? 0, ...(target.id !== root.id && { back: () => toHead(true) }) }}
        />
      )}
    </article>
  );
}

function Said({ docId, comment, outcomes, onReply }: { docId: string; comment: DocComment; outcomes: Outcome[] | undefined; onReply?: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [armed, setArmed] = useState(false);
  const author = actorName(comment.by, names);
  const mine = comment.by.type === "person" && comment.by.id === state.me?.id;
  return (
    <div id={comment.id} className={`flex gap-2 ${comment.parentId === null ? "" : "ml-3 border-l border-edge pl-2"}`}>
      {comment.by.type === "agent" ? <AgentAvatar agent={state.agents.find((one) => one.id === comment.by.id)} size={20} /> : <PersonAvatar name={author} size={20} />}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
          {comment.by.type === "agent" ? <AgentName agent={state.agents.find((one) => one.id === comment.by.id)} fallback={author} className="font-semibold" /> : <span className="font-semibold">{author}</span>}
          <span className="text-2xs text-faint">{ago(comment.createdAt)}</span>
        </p>
        <div className="text-sm wrap-anywhere">
          <Markdown text={shownText(comment.text)} finished breaks />
        </div>
        {outcomes?.map((one) => (
          <div key={one.id} role="status">
            <Text as="p" role="caption" tone={one.status === "blocked" ? "danger" : "muted"}>{outcomeWords(one, names.agent(one.id))}</Text>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-1">
          {onReply !== undefined && <Button size="sm" tone="ghost" onClick={onReply}>Reply</Button>}
          {mine && (
            <TwoStep
              armed={armed}
              onArm={setArmed}
              question={comment.parentId === null ? "Delete this discussion with every reply?" : "Delete this reply?"}
              act={{ label: "Delete", danger: true, icon: Trash2 }}
              onAct={() => void store.docs.act((w) => store.client.docs.deleteComment(w, docId, comment.id)).then(() => store.docs.loadTalk(docId))}
              rest={<IconButton icon={Trash2} label="Delete comment" size="sm" onClick={() => setArmed(true)} />}
            />
          )}
        </div>
      </div>
    </div>
  );
}

type Person = Option & { mention: Mention };

const slotOf = (me: string | undefined, w: string | undefined, docId: string, at: string): string => `${DOC_KEYS}${me}:${w}:~talk:${docId}:${at}`;

function kept(slot: string): Draft {
  try {
    return readDraft(window.localStorage.getItem(slot));
  } catch {
    return EMPTY_DRAFT;
  }
}

/** A new discussion or a reply. What is written stays on the device until the server has it. */
function Write({
  docId,
  at,
  extra,
  placeholder,
  onSent,
  about = null,
  row,
}: {
  docId: string;
  at: string;
  extra: Partial<Quote> & { parentId?: string };
  placeholder: string;
  onSent: (commentId: string, outcomes: Outcome[] | undefined) => void;
  /** A thread's last row: `tick` asks for the caret, `back` leads to the head's field. */
  row?: { tick: number; back?: () => void };
  /** The passage just chosen: each new one brings the focus here, inside the press that chose it. */
  about?: Quote | null;
}): ReactNode {
  const { store, state } = useApp();
  const area = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    if (about !== null) area.current?.focus();
  }, [about]);
  const tick = row?.tick ?? 0;
  useEffect(() => {
    if (tick > 0) area.current?.focus();
  }, [tick]);
  const slot = slotOf(state.me?.id, state.workspace?.id, docId, at);
  const [draft, setDraft] = useState<Draft>(() => kept(slot));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const write = (next: Draft): void => {
    setDraft(next);
    try {
      if (next.text === "") window.localStorage.removeItem(slot);
      else window.localStorage.setItem(slot, JSON.stringify(next));
    } catch {
      // The draft lasts as long as the page does.
    }
  };
  const people = useMemo<Mention[]>(
    () => [
      ...state.agents.filter((one) => !one.archived).map((one): Mention => ({ type: "agent", id: one.id, name: one.name, ...(startBar(one) !== null && { note: startBar(one)! }) })),
      ...state.members.filter((one) => one.userId !== state.me?.id).map((one): Mention => ({ type: "member", id: one.userId, name: one.name || one.email || "Somebody" })),
      { type: "all", id: "all", name: "all" },
    ],
    [state.agents, state.members, state.me],
  );
  const send = async (): Promise<void> => {
    const w = state.workspace?.id;
    const text = composed(draft);
    if (w === undefined || busy || text.trim() === "") return;
    setBusy(true);
    setError(null);
    try {
      const made = await store.client.docs.comment(w, docId, { text, ...extra });
      write(EMPTY_DRAFT);
      if (row !== undefined && window.matchMedia(COARSE).matches) area.current?.blur();
      onSent(made.id, made.outcomes);
      await store.docs.loadTalk(docId);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  const field = (
    <SuggestArea<Person>
      areaRef={area}
      value={draft.text}
      aria-label={placeholder}
      placeholder={placeholder}
      trigger={(text, caret) => {
        const found = mentionAt(text, caret);
        return found === null ? null : { ...found, sign: "@" };
      }}
      options={(found) => offered(people, found.query).map((one) => ({ key: `${one.type}:${one.id}`, name: one.name, hint: one.note ?? MENTION_TYPE_NAME[one.type], mention: one }))}
      onText={(text) => write({ ...draft, text })}
      onPick={(one, found) => {
        const next = insertMention(draft, found, one.mention);
        write(next.draft);
        return next.caret;
      }}
      onKeys={(event) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void send();
        if (event.key !== "Escape" || row === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        if (draft.text.trim() === "" && row.back !== undefined) row.back();
        else event.currentTarget.blur();
      }}
    />
  );
  const submit = <IconButton icon={Send} label="Send" size="chip" tone={row === undefined ? "primary" : "plain"} disabled={busy || draft.text.trim() === ""} onClick={() => void send()} />;
  const said = (
    <>
      {state.agents
        .filter((one) => startBar(one) !== null && draft.picked.some((each) => each.type === "agent" && each.id === one.id && draft.text.includes(`@${each.name}`)))
        .map((one) => (
          <div key={one.id} role="status">
            <Text as="p" role="small" tone="muted">
              {outcomeWords({ status: "blocked", reason: one.whyNot === "machine_removed" ? "machine_removed" : one.whyNot === "archived" ? "agent_archived" : "invocation_not_allowed" }, one.name, true)}
            </Text>
          </div>
        ))}
      {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </>
  );
  if (row !== undefined)
    return <ReplyRow tight face={<PersonAvatar name={state.me?.name ?? "You"} size={20} />} field={field} acts={submit} filled={draft.text !== ""} onPress={() => area.current?.focus()} below={said} />;
  return (
    <>
      <div className="flex items-end gap-1 rounded-lg bg-(--field) p-1 [&:has(textarea:focus-visible)]:outline-2 [&:has(textarea:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible)]:outline-fg">
        {field}
        {submit}
      </div>
      {said}
    </>
  );
}
