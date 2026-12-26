/** What a tool of an app does, told from its name and arguments; what cannot be told is taken for sending. */

export const APP_CLASSES = ["read", "write", "send", "delete", "share"] as const;
export type AppClass = (typeof APP_CLASSES)[number];

const VERBS: Record<AppClass, string> = {
  read: "get list search read find fetch query view lookup describe count check show download export summarize retrieve browse preview",
  write: "create update add edit write set insert modify move rename upload put patch save mark append copy label comment draft assign",
  send: "send reply forward email mail post notify dispatch",
  delete: "delete remove trash archive destroy purge erase drop clear cancel",
  share: "share invite grant publish permission permissions collaborator collaborators",
};
const OF = new Map(APP_CLASSES.flatMap((one) => VERBS[one].split(" ").map((verb) => [verb, one] as const)));
/** The stricter of two verbs in one name wins. */
const WEIGHT: AppClass[] = ["read", "write", "send", "share", "delete"];
const RECIPIENTS = ["to", "cc", "bcc", "recipients", "attendees", "invitees"];
const DEPTH = 3;

function said(value: unknown, depth: number, found: (key: string, value: unknown) => boolean): boolean {
  if (depth > DEPTH || typeof value !== "object" || value === null) return false;
  return Object.entries(value).some(([key, held]) => found(key.toLowerCase().replace(/[^a-z]/g, ""), held) || said(held, depth + 1, found));
}

const full = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim() !== "" : typeof value === "object" && value !== null);

const archives = (key: string, value: unknown): boolean =>
  (/^(archive|archived|trash|trashed|intrash|isarchived|delete|deleted)$/.test(key) && value === true) ||
  (/^(action|status|state|operation)$/.test(key) && typeof value === "string" && /^(archive|archived|trash|trashed|delete|deleted|remove|removed)$/i.test(value)) ||
  (key === "addlabelids" && Array.isArray(value) && value.includes("TRASH"));

export function classOf(name: string, args?: unknown): AppClass {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/);
  const verbs = words.flatMap((word) => OF.get(word) ?? []);
  const first = verbs[0];
  if (first === undefined) return "send";
  const joined = words.some((word) => word === "and" || word === "then" || word === "or");
  const found = first === "read" && !joined ? "read" : verbs.reduce((a, b) => (WEIGHT.indexOf(b) > WEIGHT.indexOf(a) ? b : a), first);
  if (found !== "write") return found;
  if (said(args, 0, archives)) return "delete";
  const creates = words.some((word) => word === "create" || word === "add" || word === "insert" || word === "draft" || word === "save");
  return creates && !words.includes("draft") && said(args, 0, (key, value) => RECIPIENTS.includes(key) && full(value)) ? "send" : "write";
}
