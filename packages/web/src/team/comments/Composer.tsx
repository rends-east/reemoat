import { useIsAsking } from "../questions/asking";
import { BookOpen, Send } from "lucide-react";
import { GrowArea, holdBar, Pick } from "@reemoat/ui";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Icon, IconButton, MENU_BOX, menuRow } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { useApp } from "../context";
import { mayStart } from "../agents/model";
import { SquadMark } from "../board/Assign";
import { AgentAvatar, PersonAvatar, StatusMark } from "../parts";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { rightsOf } from "../roles";
import { composed, debounced, decomposed, insertKey, insertMention, keyed, mentionAt, MENTION_TYPE_NAME, offered, offeredTasks, readDraft, reasonWords, EMPTY_DRAFT, type Draft, type Mention } from "../talk";
import type { TeamStore } from "../store";
import { isActive, type Comment, type Task } from "../types";
import type { CommentPreview } from "../api";
import { quoted } from "../shortcuts";
import { takeQuotes } from "./quote";
import { usePrefs } from "../prefs";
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

/** Whether words of a reply to this comment wait on this device; an edit of it keeps its revision with them. */
export function heldReply(taskId: string, commentId: string): boolean {
  const held = stored(slotOf(taskId, commentId));
  return held.text.trim() !== "" && held.revision === undefined;
}

type StartChoice = "now" | "after" | "over" | "no";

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
  const [choices, setChoices] = useState<Readonly<Record<string, StartChoice>>>({});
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
  const found = at === null ? [] : [
    ...offered(people, at.query).map((one) => ({ id: `${one.type}:${one.id}`, mention: one, task: undefined })),
    ...offeredTasks(state.tasks, at.query).map((one) => ({ id: `task:${one.id}`, mention: undefined, task: one })),
  ];
  const chosen = Math.min(active, found.length - 1);

  const pick = (one: (typeof found)[number]): void => {
    if (at === null) return;
    const next = one.mention === undefined ? insertKey(draft, at, one.task.key) : insertMention(draft, at, one.mention);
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

  const liveRuns = (agentId: string) => (state.runs.get(task.id) ?? []).filter((one) => one.agentId === agentId && isActive(one) && one.status !== "queued");
  const starting = preview?.agents ?? [];
  const reply = usePrefs().reply;
  /** What Send does about one agent: what was picked, else the person's way of replying to a running one. */
  const choiceOf = (agentId: string): StartChoice => {
    const running = liveRuns(agentId).length > 0;
    const picked = choices[agentId];
    if (picked === undefined) return running && reply === "now" ? "now" : "after";
    return !running && (picked === "now" || picked === "over") ? "after" : picked;
  };

  /** Stops what is to be started over, before the comment is posted; false where one would not stop. */
  const stopFirst = async (): Promise<boolean> => {
    for (const run of starting.filter((one) => choices[one.id] === "over").flatMap((one) => liveRuns(one.id))) {
      try {
        await store.client.cancelRun(w, run.id);
      } catch (cause) {
        if (ApiError.isApiError(cause) && cause.code === "run_finished") continue;
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else setError(refusalText(cause));
        return false;
      }
    }
    return true;
  };

  const send = async (): Promise<void> => {
    if (held) return;
    const fileIds = [...kept.map((one) => one.id), ...files.ids];
    const attached = fileIds.length > 0 ? { fileIds } : {};
    const replaced = files.ids.length > 0 || takenOut.length > 0 ? { fileIds } : {};
    const struck = Object.keys(choices).filter((id) => choices[id] === "no");
    const suppressed = struck.length > 0 ? { suppressAgentIds: struck } : {};
    // The server passes the words only to those this comment would have queued, so a stale preview costs nothing.
    const passing = editing !== undefined ? [] : [...new Set((state.runs.get(task.id) ?? []).map((one) => one.agentId))].filter((id) => choiceOf(id) === "now");
    const now = passing.length > 0 ? { now: passing } : {};
    const next = keyed(draft, JSON.stringify([text, struck, fileIds]), newKey);
    write(next);
    setBusy(true);
    setError(null);
    if (!(await stopFirst())) return setBusy(false);
    try {
      const answer =
        editing === undefined
          ? await store.client.comment(w, task.id, { text, ...(parentId !== null && { parentId }), ...suppressed, ...attached, ...now }, next.key!)
          : await store.client.editComment(w, editing.id, { text, expectedRevision: next.revision ?? editing.revision, ...suppressed, ...replaced });
      store.said(answer.comment, answer.outcomes);
      store.uploads.sent(slot, fileIds);
      setTakenOut([]);
      write(EMPTY_DRAFT);
      setChoices({});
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
    if (found.length === 0) {
      // A reply keeps its words; an edit is left only where it would lose nothing.
      const unchanged = editing !== undefined && text === editing.text && takenOut.length === 0 && uploads.length === 0;
      if (event.key !== "Escape" || onDone === undefined || (editing !== undefined ? !unchanged : parentId === null)) return;
      event.preventDefault();
      event.stopPropagation();
      if (editing !== undefined) dropEdit(store, w, task.id, editing.id);
      return onDone();
    }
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
  // Words are picked up where they end: after what was written, or under a quote.
  useLayoutEffect(() => {
    if (autoFocus) box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
  }, []);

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
          <div ref={holdBar} id={listId} role="listbox" aria-label="Mention" className={`absolute inset-x-0 bottom-full mb-1 ${MENU_BOX} max-h-[min(16rem,40dvh)]`}>
            {found.map((row, index) => (
              <button
                key={row.id}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === chosen}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(row)}
                onMouseEnter={() => setActive(index)}
                className={`${menuRow("center")} ${index === chosen ? "bg-raised" : ""}`}
              >
                {row.task !== undefined ? (
                  <>
                    <StatusMark status={row.task.status} />
                    <span className="shrink-0 text-muted tabular-nums">{row.task.key}</span>
                    <span className="min-w-0 flex-1 truncate" title={row.task.title}>{row.task.title}</span>
                  </>
                ) : (
                  <>
                    {row.mention.type === "agent" ? <AgentAvatar agent={state.agents.find((agent) => agent.id === row.mention.id)} size={20} /> : row.mention.type === "squad" ? <SquadMark size={20} /> : row.mention.type === "skill" ? <Icon as={BookOpen} size={16} className="mx-0.5 text-muted" /> : <PersonAvatar name={row.mention.name} size={20} />}
                    <span className="min-w-0 flex-1 truncate">{row.mention.name}</span>
                    <span className="text-2xs text-faint">{row.mention.note ?? MENTION_TYPE_NAME[row.mention.type]}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        )}
        {lead}
        <AttachButton onPick={attach} disabled={busy} />
        <div className="flex min-h-8 min-w-0 flex-1 items-center">
          <GrowArea
            {...VERBATIM_FIELD}
            ref={box}
            autoFocus={autoFocus}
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
          />
        </div>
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
            const running = liveRuns(one.id).length > 0;
            const joins = preview?.outcomes.find((other) => other.id === one.id)?.status === "coalesced";
            const items: { value: StartChoice; label: string; description?: string }[] = [
              ...(running && editing === undefined ? [{ value: "now" as const, label: "Add to current run", description: "The agent gets it now" }] : []),
              running ? { value: "after", label: "Start after this run", description: "When the current one ends" } : { value: "after", label: joins ? "Joins the waiting run" : "Will start" },
              ...(running ? [{ value: "over" as const, label: "Stop and start over", description: "Stops the current run now" }] : []),
              { value: "no", label: "Do not start" },
            ];
            const value = editing !== undefined && choiceOf(one.id) === "now" ? "after" : choiceOf(one.id);
            return (
              <Pick<StartChoice>
                key={one.id}
                variant="chip"
                label={`Start ${name}`}
                items={items}
                value={value}
                onChange={(next) => setChoices({ ...choices, [one.id]: next })}
                trigger={<span className="truncate">{`${name} · ${items.find((item) => item.value === value)!.label}`}</span>}
              />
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
