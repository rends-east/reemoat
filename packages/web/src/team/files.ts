/** Files of tasks and comments: parsing, limits, tickets and uploads; no React, so the checks can run it. */
import { pastedName, uploadRetryable } from "../attach";
import { ApiError, errorText } from "../http";
import { formatBytes } from "../paths";
import { PREVIEWABLE_TYPES } from "../preview";
import type { Role, TeamFile } from "./types";
import { STORAGE_FULL } from "./usage/model.js";

export const MAX_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_COMMENT_FILES = 20;
export const MAX_ATTACH_FILES = 100;

/** The server sweeps a draft a day old, so one restored from storage is dropped a little before that. */
const DRAFT_KEPT_MS = 23 * 3_600_000;

export function readFile(value: unknown): TeamFile | null {
  const one = value as Partial<TeamFile> | null;
  if (typeof one !== "object" || one === null) return null;
  const by = one.by as { type?: unknown; id?: unknown } | undefined;
  if (typeof one.id !== "string" || !/^f_[\w-]+$/.test(one.id) || typeof one.name !== "string" || typeof one.type !== "string") return null;
  if (typeof one.size !== "number" || typeof one.createdAt !== "number") return null;
  if ((by?.type !== "person" && by?.type !== "agent") || typeof by.id !== "string") return null;
  const side = (n: unknown): number | null => (typeof n === "number" && n > 0 ? n : null);
  const owner = (id: unknown): string | null => (typeof id === "string" ? id : null);
  return {
    id: one.id, name: one.name, size: one.size, type: one.type, width: side(one.width), height: side(one.height),
    taskId: owner(one.taskId), commentId: owner(one.commentId), by: { type: by.type, id: by.id }, createdAt: one.createdAt,
  };
}

export const readFiles = (value: unknown): TeamFile[] => (Array.isArray(value) ? value.map(readFile).filter((one) => one !== null) : []);

/** Only raster pictures are drawn in the page; SVG, HTML and everything else comes down as a file. */
export const isPicture = (file: Pick<TeamFile, "type">): boolean => PREVIEWABLE_TYPES.includes(file.type);

export function mayDelete(file: Pick<TeamFile, "by">, role: Role | undefined, me: string | undefined): boolean {
  if (role === "owner" || role === "admin") return true;
  return role === "member" && file.by.type === "person" && file.by.id === me;
}

export function admit(held: number, incoming: readonly File[], limit: number, at: number): { accepted: { file: File; name: string }[]; refused: string[] } {
  const accepted: { file: File; name: string }[] = [];
  const refused: string[] = [];
  let over = false;
  for (const file of incoming) {
    const name = pastedName(file.name, file.type, at);
    if (file.size > MAX_FILE_BYTES) refused.push(`${name} is larger than ${formatBytes(MAX_FILE_BYTES)} and was not added.`);
    else if (file.size === 0) refused.push(`${name} is empty and was not added.`);
    else if (held + accepted.length >= limit) over = true;
    else accepted.push({ file, name });
  }
  if (over) refused.push(`At most ${limit} files can be attached here.`);
  return { accepted, refused };
}

const WORDS: Record<string, string> = {
  file_too_large: `The file is larger than ${formatBytes(MAX_FILE_BYTES)}.`,
  files_not_configured: "This server keeps no files.",
  storage_full: STORAGE_FULL,
  file_taken: "One of the files cannot be attached any more. Remove it and add it again.",
};

export const fileRefusal = (cause: unknown): string => (ApiError.isApiError(cause) ? WORDS[cause.code] : undefined) ?? errorText(cause);

/** A ticket opens one file for a minute; one is asked when it is first needed and again once it has run out. */
export class Tickets {
  private readonly held = new Map<string, { ticket: string; until: number }>();

  private constructor(
    private readonly ask: (w: string, fileId: string) => Promise<{ ticket: string; expiresAt: number }>,
    private readonly now: () => number,
  ) {}

  static create(ask: (w: string, fileId: string) => Promise<{ ticket: string; expiresAt: number }>, now: () => number = Date.now): Tickets {
    return new Tickets(ask, now);
  }

  async get(w: string, fileId: string): Promise<string> {
    const known = this.held.get(fileId);
    if (known !== undefined && known.until > this.now()) return known.ticket;
    const made = await this.ask(w, fileId);
    this.held.set(fileId, { ticket: made.ticket, until: Math.min(made.expiresAt, this.now() + 60_000) - 5_000 });
    return made.ticket;
  }

  /** For a ticket the server would not take. */
  drop(fileId: string): void {
    this.held.delete(fileId);
  }
}

export interface Upload {
  localId: string;
  name: string;
  size: number;
  state: "uploading" | "ready" | "failed";
  /** 0..1 */
  progress: number;
  /** Set once the server has it. */
  stored: TeamFile | null;
  error: string | null;
  retryable: boolean;
}

export interface UploadDeps {
  send(w: string, file: File, name: string, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<TeamFile>;
  /** Removes a draft given up. */
  discard(w: string, fileId: string): Promise<void>;
  /** Null for a file the server no longer has. */
  stillThere(w: string, fileId: string): Promise<TeamFile | null>;
  refused(text: string): void;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  now(): number;
}

interface Item extends Upload {
  w: string;
  file: File | null;
  abort: AbortController | null;
}

/** What to do with a finished upload where it goes straight to its place and keeps no draft. */
export type Place = (w: string, file: TeamFile) => Promise<void>;

const NONE: readonly Upload[] = [];

/** Uploads by the slot they were added to; held here so they outlive the box that began them. */
export class Uploads {
  private readonly slots = new Map<string, Item[]>();
  private readonly places = new Map<string, Place>();
  private readonly restored = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private serial = 0;

  private constructor(private readonly deps: UploadDeps) {}

  static create(deps: UploadDeps): Uploads {
    return new Uploads(deps);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Stable until the slot changes, as `useSyncExternalStore` needs. */
  list = (slot: string): readonly Upload[] => this.slots.get(slot) ?? NONE;

  private set(slot: string, items: Item[]): void {
    if (items.length === 0) this.slots.delete(slot);
    else this.slots.set(slot, items);
    if (!this.places.has(slot)) this.keep(slot, items);
    for (const listener of this.listeners) listener();
  }

  private keep(slot: string, items: readonly Item[]): void {
    const stored = items.flatMap((one) => (one.stored === null ? [] : [one.stored]));
    try {
      if (stored.length === 0) this.deps.storage?.removeItem(`${slot}.files`);
      else this.deps.storage?.setItem(`${slot}.files`, JSON.stringify(stored));
    } catch {
      // The files last as long as the page does.
    }
  }

  /** Brings back what was uploaded before the page was left. */
  restore(slot: string, w: string): void {
    if (this.restored.has(slot)) return;
    this.restored.add(slot);
    let stored: TeamFile[] = [];
    try {
      stored = readFiles(JSON.parse(this.deps.storage?.getItem(`${slot}.files`) ?? "[]"));
    } catch {
      // Unreadable: nothing is brought back.
    }
    const kept = stored.filter((one) => this.deps.now() - one.createdAt < DRAFT_KEPT_MS);
    if (kept.length === 0) return;
    const items = kept.map((one): Item => ({
      localId: `u_${(this.serial += 1)}`, name: one.name, size: one.size, state: "ready", progress: 1, stored: one, error: null, retryable: false, w, file: null, abort: null,
    }));
    this.set(slot, [...items, ...(this.slots.get(slot) ?? [])]);
    for (const item of items) {
      void this.deps.stillThere(w, item.stored!.id).then(
        (found) => {
          // One sent from another window is no draft any more.
        if (found === null || found.taskId !== null) this.set(slot, (this.slots.get(slot) ?? []).filter((one) => one.localId !== item.localId));
        },
        () => {},
      );
    }
  }

  add(slot: string, w: string, files: readonly File[], options: { limit?: number; taken?: number; place?: Place } = {}): void {
    if (options.place !== undefined) this.places.set(slot, options.place);
    const before = this.slots.get(slot) ?? [];
    const { accepted, refused } = admit((options.taken ?? 0) + before.length, files, options.limit ?? MAX_ATTACH_FILES, this.deps.now());
    for (const text of refused) this.deps.refused(text);
    if (accepted.length === 0) return;
    const items = accepted.map(({ file, name }): Item => ({
      localId: `u_${(this.serial += 1)}`, name, size: file.size, state: "uploading", progress: 0, stored: null, error: null, retryable: false, w, file, abort: null,
    }));
    this.set(slot, [...before, ...items]);
    for (const item of items) void this.run(slot, item.localId);
  }

  /** Deletes it only while it is still a draft: another window may have sent it. */
  private async giveUp(w: string, fileId: string): Promise<void> {
    try {
      const found = await this.deps.stillThere(w, fileId);
      if (found !== null && found.taskId === null) await this.deps.discard(w, fileId);
    } catch {
      // Left to the server's sweep.
    }
  }

  private find(slot: string, localId: string): Item | undefined {
    return this.slots.get(slot)?.find((one) => one.localId === localId);
  }

  private patch(slot: string, localId: string, patch: Partial<Item>): void {
    if (this.find(slot, localId) === undefined) return;
    this.set(slot, this.slots.get(slot)!.map((one) => (one.localId === localId ? { ...one, ...patch } : one)));
  }

  private async run(slot: string, localId: string): Promise<void> {
    const item = this.find(slot, localId);
    if (item === undefined) return;
    const abort = new AbortController();
    this.patch(slot, localId, { state: "uploading", error: null, abort, progress: item.stored === null ? 0 : 1 });
    try {
      let stored = item.stored;
      if (stored === null) {
        stored = await this.deps.send(item.w, item.file!, item.name, (progress) => this.patch(slot, localId, { progress }), abort.signal);
        // Cancelled as the answer arrived.
        if (abort.signal.aborted) return void this.giveUp(item.w, stored.id);
        this.patch(slot, localId, { stored, progress: 1 });
      }
      const place = this.places.get(slot);
      if (place === undefined) return this.patch(slot, localId, { state: "ready", abort: null });
      await place(item.w, stored);
      this.set(slot, (this.slots.get(slot) ?? []).filter((one) => one.localId !== localId));
    } catch (cause) {
      if (abort.signal.aborted) return;
      const retryable = !(ApiError.isApiError(cause) && cause.code === "files_not_configured") && uploadRetryable(cause);
      this.patch(slot, localId, { state: "failed", error: fileRefusal(cause), retryable, abort: null });
    }
  }

  retry(slot: string, localId: string): void {
    if (this.find(slot, localId)?.state === "failed") void this.run(slot, localId);
  }

  /** Cancels or removes one, and gives its draft up. */
  remove(slot: string, localId: string): void {
    const item = this.find(slot, localId);
    if (item === undefined) return;
    item.abort?.abort();
    if (item.stored !== null) void this.giveUp(item.w, item.stored.id);
    this.set(slot, this.slots.get(slot)!.filter((one) => one.localId !== localId));
  }

  discard(slot: string, w: string): void {
    this.restore(slot, w);
    for (const item of [...(this.slots.get(slot) ?? [])]) this.remove(slot, item.localId);
  }

  /** They were sent: the slot is emptied and the server's files stay. */
  sent(slot: string, fileIds: readonly string[]): void {
    this.set(slot, (this.slots.get(slot) ?? []).filter((one) => one.stored === null || !fileIds.includes(one.stored.id)));
  }

  /** Signing out: what is under way stops, and nothing is asked of the server. */
  reset(): void {
    for (const items of this.slots.values()) for (const item of items) item.abort?.abort();
    this.slots.clear();
    this.places.clear();
    this.restored.clear();
    for (const listener of this.listeners) listener();
  }
}

/** The ids to send, in the order the files were added; `waiting` and `failed` both hold a send back. */
export function sendable(list: readonly Upload[]): { ids: string[]; waiting: boolean; failed: boolean } {
  return {
    ids: list.flatMap((one) => (one.state === "ready" && one.stored !== null ? [one.stored.id] : [])),
    waiting: list.some((one) => one.state === "uploading"),
    failed: list.some((one) => one.state === "failed"),
  };
}
