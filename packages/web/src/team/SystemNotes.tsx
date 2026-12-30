import { useEffect, useRef, type ReactNode } from "react";
import { useChats } from "./chat/box";
import { useNames } from "./comments/names";
import { useApp } from "./context";
import { destOf, onTask } from "./inbox/InboxList";
import { fromInbox } from "./inbox/trail";
import { noticeWords } from "./inbox";
import { go, href } from "./route";
import { allowed, newRows, NOTE_CHOICE_KEY, readNoteChoice, seenOf, type NoteChoice, type Seen } from "./noteRows";
import type { InboxRow } from "./types";

const FRONT = "reemoat-team-front";
let base: string | null = null;

/** Read as each one is shown, so another tab's switch is obeyed at once. */
function current(): NoteChoice {
  try {
    return readNoteChoice(window.localStorage.getItem(NOTE_CHOICE_KEY));
  } catch {
    return readNoteChoice(null);
  }
}

/** One banner for one thing however many tabs saw it, and none while any of them is in front. */
async function show(title: string, body: string, tag: string, press: () => void): Promise<void> {
  if (document.visibilityState === "visible" || allowed() !== "granted") return;
  const held = await navigator.locks?.query();
  if (held?.held?.some((lock) => lock.name === FRONT) === true) return;
  try {
    const note = new Notification(title, { body, tag });
    note.onclick = () => {
      window.focus();
      note.close();
      press();
    };
  } catch {
    // Some phones take notifications from a worker alone.
  }
}

/** A lock held while the tab is shown, which closing or crashing lets go of. */
function useFront(): void {
  useEffect(() => {
    let release: (() => void) | null = null;
    const look = (): void => {
      release?.();
      release = null;
      if (document.visibilityState !== "visible" || navigator.locks === undefined) return;
      let done = false;
      release = () => void (done = true);
      void navigator.locks.request(FRONT, { mode: "shared" }, () => new Promise<void>((resolve) => (done ? resolve() : void (release = () => resolve()))));
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      release?.();
    };
  }, []);
}

/** The count in the tab's title and the browser's notifications; draws nothing. */
export function SystemNotes(): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const { chats } = useChats(store.chat);
  const workspace = state.workspace?.id ?? "";
  const rows = state.inbox;
  const unread = rows?.filter((row) => row.unread).length ?? 0;
  useFront();

  useEffect(() => {
    base ??= document.title;
    document.title = unread > 0 ? `(${unread}) Inbox` : base;
    return () => void (document.title = base!);
  }, [unread]);

  const press = (row: InboxRow): void => {
    fromInbox(onTask(row) ? row.taskId : null);
    go(row.kind === "app_request" || row.kind === "quick_task_failed" ? href.page("work", "inbox") : destOf(row));
    void store.box.open(row);
  };

  const rowsSeen = useRef<{ of: string; seen: Seen } | null>(null);
  useEffect(() => {
    if (rows === null) return void (rowsSeen.current = null);
    const held = rowsSeen.current;
    rowsSeen.current = { of: workspace, seen: seenOf(rows, (row) => row.taskId, (row) => row.at) };
    const choice = current();
    if (held?.of !== workspace || !choice.on) return;
    for (const row of newRows(rows, held.seen)) {
      const title = state.tasks.find((task) => task.id === row.taskId)?.title ?? row.title;
      void show(title, noticeWords(row, names, state.me?.id, row.kind === "task_failed" ? state.tasks.find((task) => task.id === row.taskId)?.run?.error?.code : null), `${row.taskId}:${row.at}`, () => press(row));
    }
  }, [rows, workspace]);

  const chatsSeen = useRef<{ of: string; seen: Seen } | null>(null);
  useEffect(() => {
    if (chats === null) return void (chatsSeen.current = null);
    const held = chatsSeen.current;
    chatsSeen.current = { of: workspace, seen: seenOf(chats, (chat) => chat.id, (chat) => chat.unread) };
    const choice = current();
    if (held?.of !== workspace || !choice.on || !choice.chat) return;
    for (const chat of chats) {
      if (chat.last?.by !== "agent" || chat.unread <= (held.seen.marks.get(chat.id) ?? 0)) continue;
      const agent = names.agent(chat.agentId);
      void show(chat.title === "" ? agent : chat.title, `${agent} replied`, `${chat.id}:${chat.lastAt}`, () => go(href.chat(chat.id)));
    }
  }, [chats, workspace]);
  return null;
}
