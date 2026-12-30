import { useIsAsking } from "../questions/asking";
import { Send } from "lucide-react";
import { COARSE, Pick, ReplyRow } from "@reemoat/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { IconButton } from "../../ui/bits";
import { useApp } from "../context";
import { MAX_COMMENT_FILES, sendable } from "../files";
import { AttachButton, FileList, UploadChips, useFileTarget, useUploads } from "../fileUi";
import { rightsOf } from "../roles";
import { TextEditor, type EditorHandle } from "../editor/TextEditor";
import { newKey, sends } from "../sends";
import { composed, debounced, keyed, readDraft, reasonWords, EMPTY_DRAFT, type Draft } from "../talk";
import type { TeamStore } from "../store";
import { isActive, type Comment, type Task } from "../types";
import type { CommentPreview } from "../api";
import { quoted } from "../shortcuts";
import { takeQuotes } from "./quote";
import { usePrefs } from "../prefs";
import { refusalText } from "./refusal";

const PREVIEW_AFTER_MS = 400;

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

/** Puts words into an empty reply box; false where something is already written there. */
export function keepReply(taskId: string, commentId: string, text: string): boolean {
  const slot = slotOf(taskId, commentId);
  if (stored(slot).text.trim() !== "") return false;
  try {
    window.localStorage.setItem(slot, JSON.stringify({ ...EMPTY_DRAFT, text }));
  } catch {
    return false;
  }
  return true;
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
  row,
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
  /** A thread's last row: it has no box of its own. `back` leads to the head's field, and `focusAt` asks for the caret again. */
  row?: { face: ReactNode; back?: () => void; focusAt?: number };
}): ReactNode {
  const asking = useIsAsking();
  const { store, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const slot = slotOf(task.id, editing?.id ?? parentId ?? "");
  const [draft, setDraft] = useState<Draft>(() => {
    // A draft kept before the box was the editor held its mentions apart from its words.
    const kept = stored(slot);
    const held = { ...kept, text: composed(kept), picked: [] };
    if (editing === undefined) return seed === "" ? held : { ...held, text: `${held.text.trim() === "" ? "" : `${held.text.trimEnd()}\n\n`}${quoted(seed)}\n\n` };
    // The revision is the one first seen: the feed updates `editing` underneath.
    return held.text === "" ? { ...EMPTY_DRAFT, text: editing.text, revision: editing.revision } : { ...held, revision: held.revision ?? editing.revision };
  });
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
  const box = useRef<EditorHandle | null>(null);
  const quotedIn = useRef(false);

  const write = (next: Draft): void => {
    setDraft(next);
    try {
      if (next.text === "" || next.text === editing?.text) window.localStorage.removeItem(slot);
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
      write({ ...latest.current, text: `${before === "" ? "" : `${before}\n\n`}${quoted(words)}\n\n` });
      quotedIn.current = true;
    });
  }, [main, slot]);

  const focusAt = row?.focusAt;
  useEffect(() => {
    if (focusAt !== undefined) box.current?.focus("line");
  }, [focusAt]);

  // After the editor has the quote: child effects run first.
  useEffect(() => {
    if (!quotedIn.current) return;
    quotedIn.current = false;
    box.current?.focus("line");
  }, [draft.text]);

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
  const text = draft.text;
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
      if (row !== undefined) {
        if (window.matchMedia(COARSE).matches) (document.activeElement as HTMLElement | null)?.blur();
        else box.current?.focus("line");
      }
      onDone?.();
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(refusalText(cause));
    } finally {
      setBusy(false);
    }
  };

  const keys = (event: KeyboardEvent): boolean => {
    if (sends(event)) {
      void send();
      return true;
    }
    if (event.key === "Escape" && row !== undefined) {
      // The words stay; an empty field that answers a reply goes back to the head.
      if (empty && row.back !== undefined) row.back();
      else (document.activeElement as HTMLElement | null)?.blur();
      return true;
    }
    // A reply keeps its words; an edit is left only where it would lose nothing.
    const unchanged = editing !== undefined && text === editing.text && takenOut.length === 0 && uploads.length === 0;
    if (event.key !== "Escape" || onDone === undefined || (editing !== undefined ? !unchanged : parentId === null)) return false;
    if (editing !== undefined) dropEdit(store, w, task.id, editing.id);
    onDone();
    return true;
  };

  const refused = preview?.outcomes.filter((one) => one.status === "blocked") ?? [];
  const editor = (
    <TextEditor
      box
      handle={box}
      autoFocus={autoFocus}
      value={draft.text}
      onChange={(next) => write({ ...latest.current, text: next })}
      onKeys={keys}
      label={placeholder}
      placeholder={placeholder}
    />
  );
  const attachment = <AttachButton onPick={attach} disabled={busy} />;
  const submit = <IconButton icon={Send} label={editing === undefined ? "Send" : "Save"} size="chip" tone={asking || row !== undefined ? "plain" : "primary"} disabled={held} onClick={() => void send()} />;
  const carried = (kept.length > 0 || uploads.length > 0) && (
    <div className="mb-1.5 flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto">
      <FileList files={kept} onTakeOut={(file) => setTakenOut([...takenOut, file.id])} />
      <UploadChips slot={slot} items={uploads} />
    </div>
  );
  const said = (
    <>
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
    </>
  );
  if (row !== undefined)
    return (
      <ReplyRow
        face={row.face}
        field={editor}
        acts={
          <>
            {attachment}
            {submit}
          </>
        }
        filled={!empty || uploads.length > 0}
        over={target.over}
        handlers={target.handlers}
        onPress={() => box.current?.focus("line")}
        {...(carried !== false && { above: carried })}
        below={said}
      />
    );
  return (
    <div {...target.handlers} data-composer={main ? "" : undefined}>
      {carried}
      <div className={`${target.over ? "bg-raised" : "bg-surface"} relative flex items-end gap-2 rounded-sheet p-1.5 [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-2 [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-offset-2 [&:has(textarea:focus-visible,[contenteditable=true]:focus-visible)]:outline-focus`}>
        {lead}
        {attachment}
        <div className="flex min-h-8 min-w-0 flex-1 items-center">
          <div className="min-w-0 flex-1">
            {editor}
          </div>
        </div>
        {submit}
      </div>
      {said}
    </div>
  );
}
