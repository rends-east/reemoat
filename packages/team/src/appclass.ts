/** What a tool of an app does, told from its name and arguments; what cannot be told is taken for sending. */

export const APP_CLASSES = ["read", "write", "send", "delete", "share"] as const;
export type AppClass = (typeof APP_CLASSES)[number];

const VERBS: Record<AppClass, string> = {
  read: "get list search read find fetch query view lookup describe count check show download export summarize retrieve browse preview",
  write: "create update add edit write set insert modify move rename upload put patch save mark append copy label comment draft assign replace run execute exec eval invoke",
  send: "send reply forward email mail post notify dispatch",
  delete: "delete remove trash archive destroy purge erase drop clear cancel",
  share: "share invite grant publish permission permissions collaborator collaborators",
};
const OF = new Map(APP_CLASSES.flatMap((one) => VERBS[one].split(" ").map((verb) => [verb, one] as const)));
/** The stricter of two verbs in one name wins. */
const WEIGHT: AppClass[] = ["read", "write", "send", "share", "delete"];
/** After a reading verb any of these still does something; the rest of the verbs are then only names of things. */
const DOING = new Set("add create update edit write insert modify rename upload put patch save append replace delete remove destroy purge erase drop clear cancel send reply forward notify dispatch publish grant invite move execute exec run eval invoke".split(" "));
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

const stronger = (a: AppClass, b: AppClass): AppClass => (WEIGHT.indexOf(b) > WEIGHT.indexOf(a) ? b : a);

/** Comments, quoted text and quoted names taken out, so that what is left are the statement's own words. */
const bare = (text: string): string =>
  text.replace(/--[^\n]*|#[^\n]*|\/\*[\s\S]*?(\*\/|$)|'(?:[^'\\]|\\.|'')*'|"(?:[^"\\]|\\.|"")*"|`[^`]*`/g, (found) => (/^['"`]/.test(found) ? " x " : " ")).trim().toLowerCase();

/** Whether an argument called `query`, which is as often a search as a statement, is written as a statement. */
const STATEMENT =
  /^\(*\s*(select\s|show\s|describe\s|explain\s|mutation\b|with\s+\S+[^]*?\bas\s*\(|insert\s[^]*?\binto\b|update\s+\S+\s+set\s|delete\s+from\s|(drop|alter|create|rename)\s+(or\s+replace\s+)?(table|view|index|database|schema|function|procedure|trigger|user|role|sequence|type|temp|temporary|unique|materialized)\b|truncate\s+\S+\s*;?$|(merge|replace)\s+into\s|grant\s[^]*?\son\s|revoke\s[^]*?\sfrom\s|call\s+\S+\s*\(|exec(ute)?\s+\S+|vacuum\b|pragma\s|copy\s+\S+\s+(from|to)\s|set\s+\S+\s*=)/;

function plainlyReads(statement: string): boolean {
  const text = statement.replace(/^[\s(]+/, "").replace(/[\s;]+$/, "");
  if (text.includes(";")) return false;
  const first = /^\w+/.exec(text)?.[0] ?? "";
  if (first === "show" || first === "describe") return true;
  return (first === "select" || first === "explain") && !/\b(insert|update|delete|into|drop|alter|create|truncate|grant|revoke|merge|call|exec|execute)\b/.test(text);
}

const changes = (key: string, value: unknown): boolean => {
  if ((key !== "sql" && key !== "statement" && key !== "query") || typeof value !== "string") return false;
  const text = bare(value);
  if (text === "" || (key === "query" && !STATEMENT.test(text))) return false;
  return !plainlyReads(text);
};

/** What the tool says of itself only makes it stricter. */
export function hinted(kind: AppClass, annotations: unknown): AppClass {
  const said = typeof annotations === "object" && annotations !== null ? (annotations as Record<string, unknown>) : {};
  return kind === "read" && (said["readOnlyHint"] === false || said["destructiveHint"] === true) ? "write" : kind;
}

export function classOf(name: string, args?: unknown): AppClass {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/);
  const verbs = words.flatMap((word) => OF.get(word) ?? []);
  const first = verbs[0];
  if (first === undefined) return "send";
  const joined = words.some((word) => word === "and" || word === "then" || word === "or");
  const later = words.slice(words.findIndex((word) => OF.has(word)) + 1).filter((word) => DOING.has(word));
  const weighed = first !== "read" || joined ? verbs.reduce(stronger, first) : later.flatMap((word) => OF.get(word) ?? []).reduce(stronger, first);
  const found = weighed === "read" && said(args, 0, changes) ? "write" : weighed;
  if (found !== "write") return found;
  if (said(args, 0, archives)) return "delete";
  const creates = words.some((word) => word === "create" || word === "add" || word === "insert" || word === "draft" || word === "save");
  return creates && !words.includes("draft") && said(args, 0, (key, value) => RECIPIENTS.includes(key) && full(value)) ? "send" : "write";
}
