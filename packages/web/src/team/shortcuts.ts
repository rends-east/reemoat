import { isBareKey, keyLetter, setShortcutKeys, type KeyLike } from "@reemoat/ui";

export type TaskKey = "status" | "assignee" | "priority" | "labels" | "due" | "project" | "copyLink" | "copyKey" | "reply" | "quote";
export type InboxKey = "archive" | "done" | "unfollow" | "snooze" | "unread" | "down" | "up" | "undo";
export type ActionId =
  | "search" | "newTask" | "panel" | "help" | "find" | "properties" | "back" | "forward" | "docSave"
  | "addSubtask" | "askAgent" | "newChat" | "goInbox" | "goChat" | "goMine" | "goTasks" | "goProjects" | "goTeam" | "goDocs"
  | "next" | "prev" | "select" | "move" | "left" | "right" | "open" | "selectAll" | "send" | "cancel"
  | TaskKey
  | Exclude<InboxKey, "down" | "up">;

export interface Action {
  id: ActionId;
  group: string;
  words: string;
  keys: string;
  also?: string;
}

const PAGE = "Anywhere";
const LISTS = "Boards and lists";
const TASK = "In a task";
const INBOX = "In the inbox";

const act = (group: string) => (id: ActionId, words: string, keys: string, also?: string): Action => ({ id, group, words, keys, ...(also !== undefined && { also }) });
const page = act(PAGE);
const list = act(LISTS);
const task = act(TASK);
const inbox = act(INBOX);

export const ACTIONS: readonly Action[] = [
  page("search", "Search and commands", "mod+k"),
  page("newTask", "New task", "c"),
  page("panel", "Side panel", "mod+b"),
  page("askAgent", "Ask an agent", "mod+j"),
  page("newChat", "New chat", "mod+shift+j"),
  page("goInbox", "Inbox", "g i"),
  page("goChat", "Chat", "g c"),
  page("goMine", "My tasks", "g m"),
  page("goTasks", "All tasks", "g t"),
  page("goProjects", "Projects", "g p"),
  page("goTeam", "Team", "g a"),
  page("goDocs", "Documents", "g d"),
  page("back", "Back", "mod+["),
  page("forward", "Forward", "mod+]"),
  page("send", "Send", "mod+enter"),
  page("cancel", "Close or cancel", "escape"),
  page("help", "Keyboard shortcuts", "?"),
  list("next", "Next task", "j", INBOX),
  list("prev", "Previous task", "k", INBOX),
  list("select", "Select", "x"),
  list("selectAll", "Select all", "mod+a"),
  list("move", "Pick up and move", "m"),
  list("left", "Column to the left", "arrowleft"),
  list("right", "Column to the right", "arrowright"),
  list("open", "Open the task", "enter"),
  task("status", "Status", "s", LISTS),
  task("assignee", "Assignee", "a", LISTS),
  task("priority", "Priority", "p", LISTS),
  task("labels", "Labels", "l", LISTS),
  task("due", "Due date", "shift+d", LISTS),
  task("project", "Move to project", "shift+p", LISTS),
  task("copyLink", "Copy link", "shift+l", LISTS),
  task("copyKey", "Copy number", "mod+.", LISTS),
  task("reply", "Reply", "r"),
  task("quote", "Quote the selection", "q"),
  act(TASK)("addSubtask", "Add the subtask", "enter"),
  task("find", "Find in the task", "mod+f"),
  task("properties", "Properties", "mod+/"),
  inbox("archive", "Archive", "e"),
  inbox("done", "Done and archive", "d"),
  inbox("unfollow", "Unfollow and archive", "shift+e"),
  inbox("snooze", "Snooze", "h"),
  inbox("unread", "Read or unread", "u"),
  inbox("undo", "Undo", "z"),
  act("Documents")("docSave", "Save now", "mod+s"),
];

export const keysOf = (id: ActionId): string => ACTIONS.find((one) => one.id === id)!.keys;

const MODIFIERS = new Set(["shift", "meta", "control", "alt", "altgraph", "capslock", "os", "fn"]);

export function pressOf(event: KeyLike): string | null {
  if (!isBareKey({ key: event.key, ...(event.isComposing !== undefined && { isComposing: event.isComposing }), ...(event.keyCode !== undefined && { keyCode: event.keyCode }) })) return null;
  const raw = keyLetter(event);
  const name = raw === " " ? "space" : raw;
  if (MODIFIERS.has(name)) return null;
  const mod = event.metaKey === true || event.ctrlKey === true;
  const alt = event.altKey === true;
  const shift = event.shiftKey === true && (/^[a-z]$/.test(name) || name.length > 1 || mod || alt);
  return `${mod ? "mod+" : ""}${alt ? "alt+" : ""}${shift ? "shift+" : ""}${name}`;
}

export function matches(id: ActionId, event: KeyLike): boolean {
  const press = pressOf(event);
  return press !== null && press === keysOf(id);
}

export const actionFor = <T extends ActionId>(event: KeyLike, ids: readonly T[]): T | null => {
  const press = pressOf(event);
  return press === null ? null : (ids.find((id) => keysOf(id) === press) ?? null);
};

export const chorded = (id: ActionId): boolean => keysOf(id).startsWith("mod+");

export const TASK_KEYS: readonly TaskKey[] = ["status", "assignee", "priority", "labels", "due", "project", "copyLink", "copyKey", "reply", "quote"];
const INBOX_ACTIONS = ["archive", "done", "unfollow", "snooze", "unread", "next", "prev", "undo"] as const;

export const taskKeyOf = (event: KeyLike): TaskKey | null => actionFor(event, TASK_KEYS);

export function inboxKeyOf(event: KeyLike): InboxKey | null {
  const found = actionFor(event, INBOX_ACTIONS);
  return found === "next" ? "down" : found === "prev" ? "up" : found;
}

export const apple = (): boolean => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const NAMED: Record<string, string> = { enter: "↵", escape: "Esc", space: "Space", backspace: "⌫", arrowleft: "←", arrowright: "→", arrowup: "↑", arrowdown: "↓" };

export function capsOf(keys: string, mac = apple()): string[][] {
  if (keys === "") return [];
  const signs: Record<string, string> = mac ? { mod: "⌘", alt: "⌥", shift: "⇧" } : { mod: "Ctrl", alt: "Alt", shift: "Shift" };
  return keys.split(" ").map((step) => {
    const parts = step.split(/\+(?!$)/);
    return parts.map((part) => signs[part] ?? NAMED[part] ?? (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)));
  });
}

export const wordsOfKeys = (keys: string, mac = apple()): string => capsOf(keys, mac).map((caps) => caps.join(mac ? "" : " ")).join(" then ");

export interface HintRow {
  steps: string[];
  system: "Mac" | "Windows" | null;
}

const WRITTEN: Record<string, string> = { "↵": "Enter", "⌫": "Backspace" };

export function hintRows(id: ActionId, mac = apple()): HintRow[] {
  const steps = (on: boolean): string[] => capsOf(keysOf(id), on).map((caps) => (on ? caps.join("") : caps.map((cap) => WRITTEN[cap] ?? cap).join("+")));
  const own = steps(mac);
  const other = steps(!mac);
  if (own.join(" ") === other.join(" ")) return [{ steps: own, system: null }];
  return [
    { steps: own, system: mac ? "Mac" : "Windows" },
    { steps: other, system: mac ? "Windows" : "Mac" },
  ];
}

export const actionOf = (id: string | null): Action | undefined => ACTIONS.find((one) => one.id === id);

const SPOKEN: Record<string, string> = { shift: "Shift", alt: "Alt", enter: "Enter", escape: "Escape", space: "Space", backspace: "Backspace", arrowleft: "ArrowLeft", arrowright: "ArrowRight", arrowup: "ArrowUp", arrowdown: "ArrowDown" };

export function ariaKeysOf(id: string, mac = apple()): string | undefined {
  const keys = actionOf(id)?.keys;
  if (keys === undefined || keys === "" || keys.includes(" ")) return undefined;
  return keys.split(/\+(?!$)/).map((part) => (part === "mod" ? (mac ? "Meta" : "Control") : (SPOKEN[part] ?? part.toUpperCase()))).join("+");
}

setShortcutKeys(ariaKeysOf);

export const quoted = (text: string): string => text.trim().split("\n").map((line) => `> ${line}`).join("\n");

export const SHORTCUTS: readonly (readonly [string, readonly (readonly [string, string, string])[]])[] = [...new Set(ACTIONS.map((one) => one.group))].map(
  (group) => [group, ACTIONS.filter((one) => one.group === group || one.also === group).map((one) => [wordsOfKeys(one.keys), one.words, one.keys] as const)] as const,
);
