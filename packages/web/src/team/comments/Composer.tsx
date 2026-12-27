import { useIsAsking } from "../questions/asking";
import { BookOpen, Send, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Icon, IconButton, MENU_BOX, menuRow } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { mayStart } from "../agents/model";
import { SquadMark } from "../board/Assign";
import { AgentAvatar, PersonAvatar } from "../parts";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { rightsOf } from "../roles";
import { composed, debounced, decomposed, insertMention, keyed, mentionAt, MENTION_TYPE_NAME, offered, outcomeWords, readDraft, reasonWords, EMPTY_DRAFT, type Draft, type Mention } from "../talk";
import type { TeamStore } from "../store";
import type { Comment, Task } from "../types";
import type { CommentPreview } from "../api";
import { quoted } from "../shortcuts";
import { takeQuotes } from "./quote";
import { refusalText } from "./refusal";

const PREVIEW_AFTER_MS = 400;

const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function stored(key: string): Draft {
  try {
    return readDraft(window.localStorage.getItem(key));
  } catch {
    return EMPTY_DRAFT;
  }
}

const slotOf = (taskId: string, at: string): string => `reemoat.team.comment.${taskId}.${at}`;

/** Closing an editor by hand gives up what was in it; leaving the page does not. */
export function dropEdit(store: TeamStore, w: string, taskId: string, commentId: string): void {
  store.uploads.discard(slotOf(taskId, commentId), w);
  try {
    window.localStorage.removeItem(slotOf(taskId, commentId));
  } catch {
    // Nothing was kept.
  }
}

/** A new comment, a reply, or the edit of one; what is written outlives leaving the page. */
export function Composer({
  task,
  parentId = null,
  editing,
  placeholder = "Leave a comment…",
  onDone,
  autoFocus = false,
  seed = "",
  lead,
}: {
  task: Task;
  parentId?: string | null;
  editing?: Comment;
  placeholder?: string;
  onDone?: () => void;
  autoFocus?: boolean;
  /** Words to quote at the start of the reply. */
  seed?: string;
  /** What stands inside the box at its left, before the attach button. */
  lead?: ReactNode;
}): ReactNode {
  const asking = useIsAsking();
  const { store, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const slot = slotOf(task.id, editing?.id ?? parentId ?? "");
  const [draft, setDraft] = useState<Draft>(() => {
    const held = stored(slot);
    if (editing === undefined) return seed === "" ? held : { ...held, text: `${held.text.trim() === "" ? "" : `${held.text.trimEnd()}\n\n`}${quoted(seed)}\n\n` };
    // The revision is the one first seen: the feed updates `editing` underneath.
    return held.text === "" ? { ...decomposed(editing.text), revision: editing.revision } : { ...held, revision: held.revision ?? editing.revision };
  });
  const [caret, setCaret] = useState(draft.text.length);
  const [active, setActive] = useState(0);
  const [shut, setShut] = useState(false);
  const [preview, setPreview] = useState<CommentPreview | null>(null);
  const [struck, setStruck] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const uploads = useUploads(slot);
  const [takenOut, setTakenOut] = useState<string[]>([]);
  const kept = (editing?.files ?? []).filter((one) => !takenOut.includes(one.id));
  const files = sendable(uploads);
  const attach = (chosen: File[]): void => store.uploads.add(slot, w, chosen, { limit: MAX_COMMENT_FILES, taken: kept.length });
  const target = useFileTarget(attach);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const moveTo = useRef<number | null>(null);

  const write = (next: Draft): void => {
    setDraft(next);
    try {
      if (next.text === "" || (editing !== undefined && composed(next) === editing.text)) window.localStorage.removeItem(slot);
      else window.localStorage.setItem(slot, JSON.stringify(next));
    } catch {
      // The draft lasts as long as the page does.
    }
  };

  const latest = useRef(draft);
  latest.current = draft;
  const main = parentId === null && editing === undefined;
  useEffect(() => {
    if (!main) return;
    return takeQuotes((words) => {
      const before = latest.current.text.trimEnd();
      const text = `${before === "" ? "" : `${before}\n\n`}${quoted(words)}\n\n`;
      write({ ...latest.current, text });
      moveTo.current = text.length;
      setCaret(text.length);
    });
  }, [main, slot]);

  // A guest calls no agent and not everybody.
  const people = useMemo<Mention[]>(
    () => [
      ...(rights.write ? state.agents.filter((one) => !one.archived).map((one): Mention => ({ type: "agent", id: one.id, name: one.name, ...(!mayStart(one) && { note: "may not start" }) })) : []),
      ...(rights.write ? state.squads.map((one): Mention => {
        const leader = state.agents.find((agent) => agent.id === one.leaderId);
        return { type: "squad", id: one.id, name: one.name, ...((leader === undefined || !mayStart(leader)) && { note: "may not start" }) };
      }) : []),
      ...state.members.filter((one) => one.userId !== state.me?.id).map((one): Mention => ({ type: "member", id: one.userId, name: one.name || one.email || "Somebody" })),
      ...(state.skills ?? []).map((one): Mention => ({ type: "skill", id: one.id, name: one.name })),
      ...(rights.write ? [{ type: "all", id: "all", name: "all" } satisfies Mention] : []),
    ],
    [rights.write, state.agents, state.squads, state.members, state.me, state.skills],
  );
  const at = shut ? null : mentionAt(draft.text, caret);
  const found = at === null ? [] : offered(people, at.query);
  const chosen = Math.min(active, found.length - 1);

  const pick = (one: Mention): void => {
    if (at === null) return;
    const next = insertMention(draft, at, one);
    write(next.draft);
    moveTo.current = next.caret;
    setCaret(next.caret);
  };
  useLayoutEffect(() => {
    if (moveTo.current === null) return;
    box.current?.focus();
    box.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  }, [draft]);

  const asker = useMemo(
    () =>
      debounced(
        (question: { text: string; parentId?: string; commentId?: string }) => store.client.previewComment(w, task.id, question),
        setPreview,
        (run) => {
          const timer = window.setTimeout(run, PREVIEW_AFTER_MS);
          return () => window.clearTimeout(timer);
        },
      ),
    [store, w, task.id],
  );
  const text = composed(draft);
  useEffect(() => {
    const unchanged = text.trim() === "" || text === editing?.text || !rights.write;
    asker.set(unchanged ? null : { text, ...(parentId !== null && { parentId }), ...(editing !== undefined && { commentId: editing.id }) });
  }, [asker, text, parentId, editing, rights.write]);
  useEffect(() => () => asker.set(null), [asker]);

  const empty = draft.text.trim() === "" && files.ids.length + kept.length === 0;
  const held = empty || busy || files.waiting || files.failed;

  const send = async (): Promise<void> => {
    if (held) return;
    const fileIds = [...kept.map((one) => one.id), ...files.ids];
    const attached = fileIds.length > 0 ? { fileIds } : {};
    const replaced = files.ids.length > 0 || takenOut.length > 0 ? { fileIds } : {};
    const suppressed = struck.length > 0 ? { suppressAgentIds: struck } : {};
    const next = keyed(draft, JSON.stringify([text, struck, fileIds]), newKey);
    write(next);
    setBusy(true);
    setError(null);
    try {
      const answer =
        editing === undefined
          ? await store.client.comment(w, task.id, { text, ...(parentId !== null && { parentId }), ...suppressed, ...attached }, next.key!)
          : await store.client.editComment(w, editing.id, { text, expectedRevision: next.revision ?? editing.revision, ...suppressed, ...replaced });
      store.said(answer.comment, answer.outcomes);
      store.uploads.sent(slot, fileIds);
      setTakenOut([]);
      write(EMPTY_DRAFT);
      setStruck([]);
      onDone?.();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalText(cause));
    } finally {
      setBusy(false);
    }
  };

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) return void send();
    if (found.length === 0) return;
    if (event.key === "ArrowDown") setActive((chosen + 1) % found.length);
    else if (event.key === "ArrowUp") setActive((chosen - 1 + found.length) % found.length);
    else if (event.key === "Enter" || event.key === "Tab") pick(found[chosen]!);
    else if (event.key === "Escape") setShut(true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const listId = `${slot}-mentions`;
  const refused = preview?.outcomes.filter((one) => one.status === "blocked") ?? [];
  const starting = preview?.agents ?? [];

  return (
    <div {...target.handlers} data-composer={main ? "" : undefined}>
      {(kept.length > 0 || uploads.length > 0) && (
        <div className="mb-1.5 flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto">
          <FileList files={kept} onTakeOut={(file) => setTakenOut([...takenOut, file.id])} />
          <UploadChips slot={slot} items={uploads} />
        </div>
      )}
      <div className={`${target.over ? "bg-raised" : "bg-surface"} relative flex items-end gap-2 rounded-sheet p-1.5 [&:has(textarea:focus-visible)]:outline-2 [&:has(textarea:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible)]:outline-focus`}>
        {found.length > 0 && (
          <div id={listId} role="listbox" aria-label="Mention" className={`absolute inset-x-0 bottom-full mb-1 ${MENU_BOX} max-h-[min(16rem,40dvh)]`}>
            {found.map((one, index) => (
              <button
                key={`${one.type}:${one.id}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === chosen}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(one)}
                onMouseEnter={() => setActive(index)}
                className={`${menuRow("center")} ${index === chosen ? "bg-raised" : ""}`}
              >
                {one.type === "agent" ? <AgentAvatar agent={state.agents.find((agent) => agent.id === one.id)} size={20} /> : one.type === "squad" ? <SquadMark size={20} /> : one.type === "skill" ? <Icon as={BookOpen} size={16} className="mx-0.5 text-muted" /> : <PersonAvatar name={one.name} size={20} />}
                <span className="min-w-0 flex-1 truncate">{one.name}</span>
                <span className="text-2xs text-faint">{one.note ?? MENTION_TYPE_NAME[one.type]}</span>
              </button>
            ))}
          </div>
        )}
        {lead}
        <AttachButton onPick={attach} disabled={busy} />
        <textarea
          {...VERBATIM_FIELD}
          ref={box}
          autoFocus={autoFocus}
          rows={1}
          value={draft.text}
          onChange={(event) => {
            write({ ...draft, text: event.target.value });
            setCaret(event.target.selectionStart);
            setShut(false);
            setActive(0);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={keys}
          aria-label={placeholder}
          aria-expanded={found.length > 0}
          aria-controls={found.length > 0 ? listId : undefined}
          placeholder={placeholder}
          className="no-focus-ring max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none [field-sizing:content]"
        />
        <IconButton icon={Send} label={editing === undefined ? "Send" : "Save"} size="chip" tone={asking ? "plain" : "primary"} disabled={held} onClick={() => void send()} />
      </div>
      {(files.waiting || files.failed) && (
        <p role="status" className="mt-1 text-xs text-muted">
          {files.waiting ? "Sending waits for the files to upload." : "Retry or remove the file that failed before sending."}
        </p>
      )}
      {(starting.length > 0 || refused.length > 0) && (
        <div role="status" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
          {starting.map((one) => {
            const name = state.agents.find((agent) => agent.id === one.id)?.name ?? "An agent";
            const off = struck.includes(one.id);
            const outcome = preview?.outcomes.find((other) => other.id === one.id);
            return (
              <button
                key={one.id}
                type="button"
                aria-pressed={off}
                onClick={() => setStruck(off ? struck.filter((id) => id !== one.id) : [...struck, one.id])}
                className={`tap press inline-flex min-h-7 items-center gap-1.5 rounded-full bg-raised px-2.5 ${off ? "text-faint line-through" : ""}`}
              >
                {off ? `${name} will not start` : outcomeWords(outcome ?? { status: "queued", reason: null }, name, true)}
                {!off && <Icon as={X} size={12} className="text-muted" />}
              </button>
            );
          })}
          {refused
            .filter((one) => !starting.some((other) => other.id === one.id))
            .map((one) => (
              <span key={one.id} className="text-muted">
                {state.agents.find((agent) => agent.id === one.id)?.name ?? "An agent"} will not start: {reasonWords(one.reason)}
              </span>
            ))}
        </div>
      )}
      {error !== null && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
