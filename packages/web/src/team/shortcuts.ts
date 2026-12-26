/** The page's keys, as they are heard and as the help lists them; no React, so the checks can run it. */
import { isBareKey, type KeyLike } from "../keys";

export type TaskKey = "status" | "assignee" | "priority" | "labels" | "due" | "reply" | "quote";
export type InboxKey = "archive" | "done" | "unfollow" | "snooze" | "unread" | "down" | "up" | "undo";

const TASK_KEYS: Record<string, TaskKey> = { s: "status", a: "assignee", p: "priority", l: "labels", r: "reply", q: "quote" };
const INBOX_KEYS: Record<string, InboxKey> = { e: "archive", d: "done", h: "snooze", u: "unread", j: "down", k: "up", z: "undo" };

/** By the letter alone: Shift makes its own two, and nothing else. */
export function taskKeyOf(event: KeyLike): TaskKey | null {
  if (!isBareKey(event)) return null;
  const key = event.key.toLowerCase();
  if (event.shiftKey === true) return key === "d" ? "due" : null;
  return TASK_KEYS[key] ?? null;
}

export function inboxKeyOf(event: KeyLike): InboxKey | null {
  if (!isBareKey(event)) return null;
  const key = event.key.toLowerCase();
  if (event.shiftKey === true) return key === "e" ? "unfollow" : null;
  return INBOX_KEYS[key] ?? null;
}

export const quoted = (text: string): string => text.trim().split("\n").map((line) => `> ${line}`).join("\n");

export const SHORTCUTS: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
  [
    "Anywhere",
    [
      ["⌘/Ctrl K", "Search and commands"], ["C", "New task"], ["⌘/Ctrl B", "Side panel"], ["G then I", "Inbox"], ["G then C", "Chat"],
      ["G then M", "My tasks"], ["G then T", "All tasks"], ["G then P", "Projects"], ["G then A", "Team"], ["G then D", "Documents"], ["?", "Keyboard shortcuts"],
    ],
  ],
  ["Boards and lists", [["J / K", "Next, previous task"], ["X", "Select"], ["M", "Pick up and move"]]],
  [
    "In a task",
    [
      ["S", "Status"], ["A", "Assignee"], ["P", "Priority"], ["L", "Labels"], ["Shift D", "Due date"], ["R", "Reply"], ["Q", "Quote the selection"],
      ["⌘/Ctrl F", "Find in the task"], ["⌘/Ctrl /", "Properties"],
    ],
  ],
  [
    "In the inbox",
    [["J / K", "Next, previous"], ["E", "Archive"], ["D", "Done and archive"], ["Shift E", "Unfollow and archive"], ["H", "Snooze"], ["U", "Read or unread"], ["Z", "Undo"]],
  ],
];
