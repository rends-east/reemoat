import type { SessionKey } from "./ids";
import { controlPlaneOrigin, nativeBoot } from "./native";
import type { Gap } from "./store";
import { isTerminal, type MachineRecord, type SessionSnapshot, type StoredEvent } from "./wire";

// What an account last saw here, drawn at launch before anything answers (Q3.767). Deleted with that account's sign-in, whoever ended it.

export const REMEMBER_FOR_MS = 30 * 24 * 60 * 60_000;
export const MAX_KEPT_CONVERSATIONS = 12;
/** The newest of a conversation, in characters of its events: enough to fill a screen many times over, and to resume the stream from. */
export const KEPT_CHARS = 512 * 1024;
const KEPT_EVENTS = 4_000;

const LIST_VERSION = 1;
const LIST_KEY = "reemoat.list.";
const DB_NAME = "reemoat.kept.";
const DB_VERSION = 1;
const STORE = "conversations";

export interface RememberedRow {
  snapshot: SessionSnapshot;
  daemonNow: number;
  fetchedAt: number;
}

export interface RememberedMachine {
  record: MachineRecord;
  /** Its folders' roots, which every path drawn is shortened by. */
  roots: string[];
  rows: RememberedRow[];
}

export interface KeptConversation {
  key: SessionKey;
  savedAt: number;
  events: StoredEvent[];
  gaps: Gap[];
  heldBytes: number;
  loadedFrom: number;
  daemonFirstSeq: number;
  clearedAt: number | null;
}

/** The host's name for the account, which is the server and the user; a browser holds one account per origin. Null until it is proved. */
export function rememberedAccount(): string | null {
  const boot = nativeBoot();
  return boot === null ? controlPlaneOrigin() : boot.account;
}

/** The parts of a row that are still true later: never what it was doing, which is only known once its machine answers. */
export function lastingRow(snapshot: SessionSnapshot): SessionSnapshot {
  const { agentConfig: _config, commandsRevision: _revision, backgroundTasks: _tasks, reduced: _reduced, resume: _resume, ...rest } = snapshot;
  return {
    ...rest,
    status: isTerminal(snapshot.status) ? snapshot.status : "idle",
    agentHandle: null,
    turn: null,
    turnStartedAt: null,
    unpromptedSince: null,
    cancelRequestedAt: null,
    queuedPrompts: [],
    pendingPermissions: [],
    pendingElicitations: [],
  };
}

/** Without the key the server named: the one this device holds is the only one it dials by (Q1.657). */
export function lastingMachine(record: MachineRecord): MachineRecord {
  const { key: _key, ...rest } = record;
  return rest;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRow(value: unknown): value is RememberedRow {
  if (!isObject(value) || typeof value["daemonNow"] !== "number" || typeof value["fetchedAt"] !== "number") return false;
  const snapshot = value["snapshot"];
  return (
    isObject(snapshot) &&
    ["id", "agent", "cwd", "status"].every((name) => typeof snapshot[name] === "string") &&
    ["createdAt", "firstSeq", "lastSeq"].every((name) => typeof snapshot[name] === "number") &&
    isObject(snapshot["workspace"]) &&
    Array.isArray(snapshot["pendingPermissions"])
  );
}

function isMachine(value: unknown): value is RememberedMachine {
  if (!isObject(value) || !Array.isArray(value["rows"])) return false;
  const record = value["record"];
  return isObject(record) && typeof record["id"] === "string" && typeof record["name"] === "string" && Array.isArray(record["scopes"]);
}

function fresh(savedAt: unknown, now: number): boolean {
  return typeof savedAt === "number" && savedAt <= now && now - savedAt < REMEMBER_FOR_MS;
}

/** Null for nothing kept, and for anything this build cannot read, which it also deletes. */
export function readList(account: string, now = Date.now()): RememberedMachine[] | null {
  try {
    const raw = window.localStorage.getItem(LIST_KEY + account);
    if (raw === null) return null;
    const stored: unknown = JSON.parse(raw);
    if (isObject(stored) && stored["v"] === LIST_VERSION && fresh(stored["savedAt"], now) && Array.isArray(stored["machines"])) {
      return stored["machines"].filter(isMachine).map((machine) => ({
        record: machine.record,
        roots: Array.isArray(machine.roots) ? machine.roots.filter((root) => typeof root === "string") : [],
        rows: machine.rows.filter(isRow),
      }));
    }
  } catch {
    // Unreadable is the same answer as absent, below.
  }
  dropList(account);
  return null;
}

export function writeList(account: string, machines: readonly RememberedMachine[], now = Date.now()): void {
  try {
    window.localStorage.setItem(LIST_KEY + account, JSON.stringify({ v: LIST_VERSION, savedAt: now, machines }));
  } catch {
    // Full or refused: the next launch waits for its first answer, as it always did.
  }
}

function dropList(account: string): void {
  try {
    window.localStorage.removeItem(LIST_KEY + account);
  } catch {
    // Storage that cannot be reached holds nothing to forget.
  }
}

/** The newest events under the bound, from no earlier than the last `/clear`, with a window that says where they begin. */
export function keptPart(
  held: Omit<KeptConversation, "key" | "savedAt">,
  sizeOf: (event: StoredEvent) => number,
): Omit<KeptConversation, "key" | "savedAt"> | null {
  const { events, clearedAt } = held;
  let from = events.length;
  let size = 0;
  while (from > 0 && events.length - from < KEPT_EVENTS) {
    const event = events[from - 1]!;
    const more = sizeOf(event);
    if (clearedAt !== null && event.seq < clearedAt) break;
    if (size > 0 && size + more > KEPT_CHARS) break;
    size += more;
    from -= 1;
  }
  const first = events[from];
  if (first === undefined) return null;
  const loadedFrom = from === 0 ? held.loadedFrom : first.seq;
  return {
    events: events.slice(from),
    gaps: held.gaps.filter((gap) => gap.to >= loadedFrom),
    heldBytes: size,
    loadedFrom,
    daemonFirstSeq: held.daemonFirstSeq,
    clearedAt,
  };
}

function isKept(value: unknown): value is KeptConversation {
  return (
    isObject(value) &&
    typeof value["key"] === "string" &&
    ["heldBytes", "loadedFrom", "daemonFirstSeq"].every((name) => typeof value[name] === "number") &&
    (value["clearedAt"] === null || typeof value["clearedAt"] === "number") &&
    Array.isArray(value["gaps"]) &&
    Array.isArray(value["events"]) &&
    value["events"].length > 0 &&
    value["events"].every((event) => isObject(event) && typeof event["seq"] === "number" && isObject(event["event"]))
  );
}

function answer<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void => reject(request.error ?? new Error("storage refused"));
  });
}

let opened: { account: string; db: Promise<IDBDatabase> } | null = null;

function database(account: string): Promise<IDBDatabase> {
  if (opened?.account === account) return opened.db;
  const request = window.indexedDB.open(DB_NAME + account, DB_VERSION);
  request.onupgradeneeded = (): void => void request.result.createObjectStore(STORE, { keyPath: "key" });
  const db = answer(request).then((ready) => {
    // Another window signing this account out deletes it, and may not be kept waiting by this one.
    ready.onversionchange = (): void => {
      ready.close();
      if (opened?.db === db) opened = null;
    };
    return ready;
  });
  opened = { account, db };
  db.catch(() => {
    if (opened?.db === db) opened = null;
  });
  return db;
}

function newestFirst(a: { savedAt: number }, b: { savedAt: number }): number {
  return b.savedAt - a.savedAt;
}

/** What is kept, newest first. Never rejects: storage that will not answer keeps nothing. */
export async function readConversations(account: string, now = Date.now()): Promise<KeptConversation[]> {
  try {
    const db = await database(account);
    const all: unknown[] = await answer(db.transaction(STORE).objectStore(STORE).getAll());
    return all
      .filter(isKept)
      .filter((kept) => fresh(kept.savedAt, now))
      .sort(newestFirst)
      .slice(0, MAX_KEPT_CONVERSATIONS);
  } catch {
    return [];
  }
}

/** Written together, and what that leaves past the bound or the age goes in the same transaction. */
export async function keepConversations(account: string, kept: readonly KeptConversation[], now = Date.now()): Promise<void> {
  if (kept.length === 0) return;
  try {
    const db = await database(account);
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    for (const one of kept) store.put(one);
    const all = (await answer(store.getAll())) as { key: string; savedAt: number }[];
    const over = all.sort(newestFirst).filter((one, at) => at >= MAX_KEPT_CONVERSATIONS || !fresh(one.savedAt, now));
    for (const one of over) store.delete(one.key);
  } catch {
    // Nothing is owed here: the daemon holds the conversation.
  }
}

export async function dropConversation(account: string, key: SessionKey): Promise<void> {
  try {
    const db = await database(account);
    db.transaction(STORE, "readwrite").objectStore(STORE).delete(key);
  } catch {
    // Its row is gone, so nothing would open it, and its age deletes it.
  }
}

/** How long a sign-out waits for its conversations to be gone, since what follows it is a page load. */
const FORGET_PATIENCE_MS = 1_000;

/** Everything of one account's, and never another's. Never rejects. */
export async function forgetRemembered(account: string): Promise<void> {
  dropList(account);
  const held = opened?.account === account ? opened.db : null;
  if (held !== null) opened = null;
  void held?.then((db) => db.close()).catch(() => {});
  try {
    const gone = answer(window.indexedDB.deleteDatabase(DB_NAME + account));
    await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, FORGET_PATIENCE_MS))]);
  } catch {
    // No such storage here, so nothing was kept in it.
  }
}
