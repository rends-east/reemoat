import { useIsAsking } from "../questions/asking";
import { Send } from "lucide-react";
import { COARSE, ReplyRow } from "@reemoat/ui";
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
import { NO_START, type RunWay, type Start } from "./start";
import { WaitControl } from "./WaitControl";

const PREVIEW_AFTER_MS = 400;

function stored(key: string): Draft {
  try {
    return readDraft(window.localStorage.getItem(key));
  } catch {
    return EMPTY_DRAFT;
  }
}

const slotOf = (taskId: string, at: string): string => `reemoat.team.comment.${taskId}.${at}`;

export function heldReply(taskId: string, commentId: string): boolean {
  const held = stored(slotOf(taskId, commentId));
  return held.text.trim() !== "" && held.revision === undefined;
}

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

function inSight(id: string): void {
  const post = document.getElementById(id);
  let scroller = post?.parentElement ?? null;
  while (scroller !== null && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (post === null || scroller === null) return;
  const held = post.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const foot = scroller.querySelector("[data-float]:has([data-composer])")?.getBoundingClientRect();
  const floor = Math.min(view.bottom, foot?.top ?? view.bottom) - 16;
  const by = held.bottom > floor ? Math.min(held.bottom - floor, held.top - view.top) : Math.min(0, held.top - view.top);
  if (by !== 0) scroller.scrollBy({ top: by, behavior: "smooth" });
}

export function dropEdit(store: TeamStore, w: string, taskId: string, commentId: string): void {
  store.uploads.discard(slotOf(taskId, commentId), w);
  try {
    window.localStorage.removeItem(slotOf(taskId, commentId));
  } catch {}
}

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
  seed?: string;
  lead?: ReactNode;
  row?: { face: ReactNode; back?: () => void; focusAt?: number };
}): ReactNode {
  const asking = useIsAsking();
  const { store, state } = useApp();
  const rights = rightsOf(state.workspace?.role);
  const w = state.workspace?.id ?? "";
  const slot = slotOf(task.id, editing?.id ?? parentId ?? "");
  const [draft, setDraft] = useState<Draft>(() => {
    const kept = stored(slot);
    const held = { ...kept, text: composed(kept), picked: [] };
    if (editing === undefined) return seed === "" ? held : { ...held, text: `${held.text.trim() === "" ? "" : `${held.text.trimEnd()}\n\n`}${quoted(seed)}\n\n` };
    return held.text === "" ? { ...EMPTY_DRAFT, text: editing.text, revision: editing.revision } : { ...held, revision: held.revision ?? editing.revision };
  });
  const [preview, setPreview] = useState<CommentPreview | null>(null);
  const [taken, setTaken] = useState(false);
  const [choosing, setChoosing] = useState(false);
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
    } catch {}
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

  useEffect(() => {
    if (!quotedIn.current) return;
    quotedIn.current = false;
    box.current?.focus("line");
  }, [draft.text]);

  const wait = useRef(PREVIEW_AFTER_MS);
  const asker = useMemo(
    () =>
      debounced(
        (question: { text: string; parentId?: string; commentId?: string }) => store.client.previewComment(w, task.id, question),
        setPreview,
        (run) => {
          const timer = window.setTimeout(run, wait.current);
          return () => window.clearTimeout(timer);
        },
      ),
    [store, w, task.id],
  );
  const text = draft.text;
  const waits = (state.talk.get(task.id) ?? []).flatMap((one) => (one.type === "comment" && one.comment.waiting ? [one.comment.id] : [])).join();
  useEffect(() => {
    const blank = text.trim() === "";
    const asked = blank ? (taken && editing === undefined ? "." : null) : text === editing?.text ? null : text;
    wait.current = blank ? 0 : PREVIEW_AFTER_MS;
    asker.set(asked === null || !rights.write ? null : { text: asked, ...(parentId !== null && { parentId }), ...(editing !== undefined && { commentId: editing.id }) });
  }, [asker, text, parentId, editing, rights.write, taken, waits]);
  useEffect(() => () => asker.set(null), [asker]);

  const empty = draft.text.trim() === "" && files.ids.length + kept.length === 0;
  const held = empty || busy || files.waiting || files.failed;

  const liveRuns = (agentId: string) => (state.runs.get(task.id) ?? []).filter((one) => one.agentId === agentId && isActive(one) && one.status !== "queued");
  const starting = preview?.agents ?? [];
  const reply = usePrefs().reply;
  const start = draft.start ?? NO_START;
  const usual: RunWay = reply === "now" && editing === undefined ? "now" : "after";
  const way: RunWay = start.run ?? usual;
  const people = editing === undefined ? start.people : [];
  const agents = starting.map((one) => ({ id: one.id, name: state.agents.find((agent) => agent.id === one.id)?.name ?? "An agent" }));
  const running = starting.some((one) => liveRuns(one.id).length > 0);
  const choose = (next: Start): void => write({ ...latest.current, start: next });

  const stopFirst = async (): Promise<boolean> => {
    const over = way === "over" && people.length === 0 ? starting.filter((one) => !start.skip.includes(one.id)) : [];
    for (const run of over.flatMap((one) => liveRuns(one.id))) {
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
    const struck = start.skip;
    const suppressed = struck.length > 0 ? { suppressAgentIds: struck } : {};
    const passing = editing !== undefined || way !== "now" || people.length > 0 ? [] : [...new Set((state.runs.get(task.id) ?? []).map((one) => one.agentId))].filter((id) => liveRuns(id).length > 0 && !struck.includes(id));
    const now = passing.length > 0 ? { now: passing } : {};
    const awaited = people.length > 0 && (preview === null || starting.length > 0) ? { waitFor: people } : {};
    const next = keyed(draft, JSON.stringify([text, struck, fileIds, people]), newKey);
    write(next);
    setBusy(true);
    setError(null);
    if (!(await stopFirst())) return setBusy(false);
    try {
      const answer =
        editing === undefined
          ? await store.client.comment(w, task.id, { text, ...(parentId !== null && { parentId }), ...suppressed, ...attached, ...now, ...awaited }, next.key!)
          : await store.client.editComment(w, editing.id, { text, expectedRevision: next.revision ?? editing.revision, ...suppressed, ...replaced });
      store.said(answer.comment, answer.outcomes);
      if (editing === undefined) requestAnimationFrame(() => requestAnimationFrame(() => inSight(answer.comment.id)));
      store.uploads.sent(slot, fileIds);
      setTakenOut([]);
      write(EMPTY_DRAFT);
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
      if (empty && row.back !== undefined) row.back();
      else (document.activeElement as HTMLElement | null)?.blur();
      return true;
    }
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
  const sign = rights.write && (agents.length > 0 || (preview === null && people.length > 0)) && (
    <WaitControl task={task} agents={agents} start={start} running={running} usual={usual} editing={editing !== undefined} onChange={choose} onOpen={setChoosing} />
  );
  const attachment = <AttachButton onPick={attach} disabled={busy} />;
  const submit = <IconButton icon={Send} label={editing === undefined ? "Send" : "Save"} shortcut="send" size="chip" tone={asking || row !== undefined ? "plain" : "primary"} disabled={held} onClick={() => void send()} />;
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
      {refused.some((one) => !starting.some((other) => other.id === one.id)) && (
        <div role="status" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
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
            {sign}
            {attachment}
            {submit}
          </>
        }
        filled={!empty || uploads.length > 0 || choosing || people.length > 0}
        over={target.over}
        handlers={{ ...target.handlers, onFocus: () => setTaken(true) }}
        onPress={() => box.current?.focus("line")}
        {...(carried !== false && { above: carried })}
        below={said}
      />
    );
  return (
    <div {...target.handlers} onFocus={() => setTaken(true)} data-composer={main ? "" : undefined}>
      {carried}
      <div className={`${target.over ? "wash-chosen " : ""}bg-plate typed-box relative flex items-end gap-2 rounded-sheet p-1.5`}>
        {lead}
        {sign}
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
