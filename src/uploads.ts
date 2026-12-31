import { randomBytes } from "node:crypto";
import { constants, lstatSync } from "node:fs";
import { chmod, copyFile, mkdir, open, readdir, readFile, rename, rm, stat, type FileHandle } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

import type * as acp from "@agentclientprotocol/sdk";

import { containedIn, expandHome, resolveStateRoot } from "./paths.js";
import { describeError } from "./http.js";
import {
  DESCRIBE_TIMEOUT_MS,
  noteStalled,
  probeContext,
  probeFile,
  probeRealpath,
  stallKeyFor,
  type ProbeOptions,
  type StallTarget,
} from "./stall.js";

export interface UploadRow {
  sessionId: string;
  uploadId: string;
  name: string;
  origName: string;
  mime: string | null;
  bytes: number;
  createdAt: number;
  consumedAt: number | null;
}

export interface UploadIndex {
  insert(row: UploadRow): void;
  get(sessionId: string, uploadId: string): UploadRow | null;
  markConsumed(sessionId: string, uploadIds: readonly string[], at: number): void;
  listFor(sessionId: string): UploadRow[];
  listSessions(): string[];
  expired(createdBefore: number): UploadRow[];
  remove(sessionId: string, uploadId: string): void;
  removeSession(sessionId: string): void;
}

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

export const MAX_SESSION_UPLOAD_BYTES = 1024 * 1024 * 1024;

export const MAX_UPLOADS_PER_SESSION = 100;

export const MAX_AGENT_IMAGES_PER_SESSION = 200;

export const MAX_SESSION_AGENT_IMAGE_BYTES = 256 * 1024 * 1024;

const USER_BUDGET = { count: MAX_UPLOADS_PER_SESSION, bytes: MAX_SESSION_UPLOAD_BYTES } as const;

const AGENT_BUDGET = { count: MAX_AGENT_IMAGES_PER_SESSION, bytes: MAX_SESSION_AGENT_IMAGE_BYTES } as const;

export const MAX_SENT_FILE_BYTES = 100 * 1024 * 1024;

export const MAX_SENT_FILES_PER_SESSION = 100;

export const MAX_SESSION_SENT_FILE_BYTES = 1024 * 1024 * 1024;

const SENT_BUDGET = { count: MAX_SENT_FILES_PER_SESSION, bytes: MAX_SESSION_SENT_FILE_BYTES } as const;

export const SENT_FILE_DEADLINE_MS = 45_000;

const AGENT_IMAGE_PREFIX = "a_";

const SENT_FILE_PREFIX = "f_";

export function isAgentImage(row: UploadRow): boolean {
  return row.uploadId.startsWith(AGENT_IMAGE_PREFIX);
}

export function isSentFile(row: UploadRow): boolean {
  return row.uploadId.startsWith(SENT_FILE_PREFIX);
}

function isPersonFile(row: UploadRow): boolean {
  return !isAgentImage(row) && !isSentFile(row);
}

export type Room = { ok: true; evict: UploadRow[] } | { ok: false; full: "count" | "bytes" };

export function roomFor(rows: readonly UploadRow[], bytes: number, budget: { count: number; bytes: number }): Room {
  let count = rows.length;
  let total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const fits = (): boolean => count + 1 <= budget.count && total + bytes <= budget.bytes;
  const sent = rows
    .filter((row) => row.consumedAt !== null)
    .sort((a, b) => a.createdAt - b.createdAt || (a.uploadId < b.uploadId ? -1 : a.uploadId > b.uploadId ? 1 : 0));
  const evict: UploadRow[] = [];
  for (const row of sent) {
    if (fits()) break;
    evict.push(row);
    count -= 1;
    total -= row.bytes;
  }
  if (fits()) return { ok: true, evict };
  return { ok: false, full: count + 1 > budget.count ? "count" : "bytes" };
}

const SNIFF_BYTES = 12;

export function sniffImageMime(head: Uint8Array): string | null {
  const at = (offset: number, signature: readonly number[]): boolean =>
    signature.every((byte, i) => head[offset + i] === byte);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp";
  return null;
}

export const MAX_PROMPT_ATTACHMENTS = 10;

export const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;

export const MAX_AGENT_IMAGE_BYTES = 25 * 1024 * 1024;

export const UPLOAD_RATE_BYTES = 300 * 1024 * 1024;

export const UPLOAD_RATE_WINDOW_MS = 5 * 60 * 1000;

export interface UploadCharge {
  at: number;
  bytes: number;
}

export function uploadRateVerdict(
  entries: readonly UploadCharge[],
  now: number,
): { kept: UploadCharge[]; waitMs: number } {
  const floor = now - UPLOAD_RATE_WINDOW_MS;
  const kept = entries.filter((entry) => entry.at > floor);
  let total = 0;
  for (const entry of kept) total += entry.bytes;
  if (total < UPLOAD_RATE_BYTES) return { kept, waitMs: 0 };
  return { kept, waitMs: Math.max(1, kept[0]!.at + UPLOAD_RATE_WINDOW_MS - now) };
}

export const MAX_UPLOAD_NAME_BYTES = 200;

const MAX_MIME_CHARS = 128;

const UNCONSUMED_TTL_MS = 24 * 60 * 60 * 1000;

const SWEEP_INTERVAL_MS = 5 * 60_000;

export type UploadNameRejection = "empty" | "nul_byte" | "control_char" | "reserved" | "no_usable_characters";

export type UploadName = { ok: true; name: string } | { ok: false; reason: UploadNameRejection };

const DEVICE_NAMES = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

export function sanitizeUploadName(input: string): UploadName {
  if (input.length === 0) return { ok: false, reason: "empty" };
  if (input.includes("\0")) return { ok: false, reason: "nul_byte" };

  const segments = input.split(/[/\\]/).filter((part) => part.length > 0);
  let name = segments.at(-1) ?? "";
  if (name.length === 0) return { ok: false, reason: "no_usable_characters" };

  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return { ok: false, reason: "control_char" };
  if (name === "." || name === "..") return { ok: false, reason: "reserved" };

  name = name.replace(/[. ]+$/, "");
  if (name.length === 0) return { ok: false, reason: "no_usable_characters" };

  const stem = name.slice(0, name.indexOf(".") === -1 ? name.length : name.indexOf("."));
  if (DEVICE_NAMES.has(stem.toLowerCase())) name = `_${name}`;

  const clipped = clipName(name);
  if (clipped.length === 0 || clipped === "." || clipped === "..") {
    return { ok: false, reason: "reserved" };
  }

  return { ok: true, name: clipped };
}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

export function sentFileName(path: string): string {
  const base = (path.split(/[/\\]/).filter((part) => part.length > 0).at(-1) ?? "").replace(LONE_SURROGATE, "");
  const visible = base.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "");
  const safe = sanitizeUploadName(visible);
  return safe.ok ? safe.name : "file";
}

function clipName(name: string): string {
  if (Buffer.byteLength(name, "utf8") <= MAX_UPLOAD_NAME_BYTES) return name;

  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 17 ? name.slice(dot) : "";
  const budget = MAX_UPLOAD_NAME_BYTES - Buffer.byteLength(ext, "utf8");

  const points = Array.from(name.slice(0, dot > 0 ? dot : name.length));
  let bytes = Buffer.byteLength(points.join(""), "utf8");
  while (points.length > 0 && bytes > budget) bytes -= Buffer.byteLength(points.pop() ?? "", "utf8");
  return `${points.join("")}${ext}`;
}

export function contentDispositionFor(name: string): string {
  const ascii = name.replace(/[\u0000-\u001f\u007f-\u009f"\\]/g, "").replace(/[^\x20-\x7e]+/g, "_");
  const fallback = ascii.length > 0 ? ascii : "download";
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function resolveUploadRoot(spec: string | undefined, root: string = resolveStateRoot(undefined)): string {
  const raw = (spec ?? "").trim();
  if (raw.length === 0) return join(root, "uploads");
  const expanded = expandHome(raw);
  if (!isAbsolute(expanded)) {
    throw new Error(`REEMOAT_UPLOAD_ROOT must be an absolute path, got "${raw}"`);
  }
  return expanded;
}

function safeSegment(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 128 &&
    !value.includes("/") &&
    !value.includes("\\") &&
    !value.includes("\0") &&
    value !== "." &&
    value !== ".."
  );
}

const MODEL_IMAGES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);

const LINKED_TYPES: ReadonlySet<string> = new Set([...MODEL_IMAGES, "application/pdf", "text/plain"]);

export function inlinesImage(mime: string | null, bytes: number, caps: { image: boolean }): boolean {
  if (!caps.image) return false;
  if (mime === null || !MODEL_IMAGES.has(mime)) return false;
  return bytes <= MAX_INLINE_IMAGE_BYTES;
}

export function linksAttachment(mime: string | null): boolean {
  return mime !== null && LINKED_TYPES.has(mime);
}

export function attachedByPath(path: string, mime: string | null, bytes: number): string {
  return `[Attached file: ${path} (${mime ?? "type unknown"}, ${bytes} bytes)]`;
}

export function parseMime(header: string | undefined): string | null | undefined {
  const raw = (header ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (raw.length === 0) return null;
  if (raw.length > MAX_MIME_CHARS) return undefined;
  return /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(raw) ? raw : undefined;
}

export interface ReceiveRequest {
  name: string;
  origName: string;
  mime: string | null;
  body: ReadableStream<Uint8Array>;
}

export type ReceiveResult =
  | { kind: "ok"; row: UploadRow; sessionBytes: number; sessionCount: number }
  | { kind: "too_large" }
  | { kind: "quota"; used: number }
  | { kind: "too_many" }
  | { kind: "rate"; retryAfterMs: number }
  | { kind: "write_failed"; detail: string };

export type ResolveResult = { ok: true; rows: UploadRow[] } | { ok: false; missing: string };

export type KeepFileResult =
  | { kind: "ok"; row: UploadRow }
  | { kind: "missing" }
  | { kind: "denied" }
  | { kind: "not_a_file" }
  | { kind: "process_file" }
  | { kind: "unresponsive" }
  | { kind: "too_large"; limit: number }
  | { kind: "rate"; retryAfterMs: number }
  | { kind: "cancelled" }
  | { kind: "withdrawn" }
  | { kind: "timed_out" }
  | { kind: "failed"; detail: string };

export interface KeepFileOptions extends ProbeOptions {
  signal?: AbortSignal | null;
  deadlineMs?: number;
  kept?: (row: UploadRow) => boolean;
}

const COPY_CHUNK_BYTES = 1024 * 1024;

type CopyStop = "cancelled" | "timed_out";

const STALLED_CALL_MS = DESCRIBE_TIMEOUT_MS;

export interface UploadsOptions {
  root: string;
  index: UploadIndex;
  onWarning: (detail: string) => void;
}

export class Uploads {
  private stopped = false;
  private readonly sweepTimer: ReturnType<typeof setInterval>;
  private readonly recent = new Map<string, UploadCharge[]>();
  private readonly recentSent = new Map<string, UploadCharge[]>();
  private readonly sending = new Map<string, Promise<void>>();

  private constructor(
    private readonly root: string,
    private readonly index: UploadIndex,
    private readonly onWarning: (detail: string) => void,
  ) {
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  private rateWait(sessionId: string, now: number, charges: Map<string, UploadCharge[]> = this.recent): number {
    const entries = charges.get(sessionId);
    if (entries === undefined) return 0;
    const { kept, waitMs } = uploadRateVerdict(entries, now);
    if (kept.length === 0) charges.delete(sessionId);
    else charges.set(sessionId, kept);
    return waitMs;
  }

  private charge(sessionId: string, bytes: number, now: number, charges: Map<string, UploadCharge[]> = this.recent): void {
    const entries = charges.get(sessionId);
    if (entries === undefined) charges.set(sessionId, [{ at: now, bytes }]);
    else entries.push({ at: now, bytes });
  }

  static async open(options: UploadsOptions): Promise<Uploads> {
    await mkdir(options.root, { recursive: true, mode: 0o700 });
    await chmod(options.root, 0o700).catch(() => {
    });

    const uploads = new Uploads(options.root, options.index, options.onWarning);
    await uploads.reconcile();
    return uploads;
  }

  pathFor(row: UploadRow): string {
    return join(this.root, row.sessionId, row.uploadId, row.name);
  }

  find(sessionId: string, uploadId: string): UploadRow | null {
    return this.index.get(sessionId, uploadId);
  }

  async receive(sessionId: string, request: ReceiveRequest): Promise<ReceiveResult> {
    if (!safeSegment(sessionId)) {
      await cancelBody(request.body);
      return { kind: "write_failed", detail: "unusable session id" };
    }

    const before = roomFor(this.sentFiles(sessionId), 0, USER_BUDGET);
    if (!before.ok) {
      await cancelBody(request.body);
      return before.full === "count" ? { kind: "too_many" } : { kind: "quota", used: this.unsentBytes(sessionId) };
    }

    const wait = this.rateWait(sessionId, Date.now());
    if (wait > 0) {
      await cancelBody(request.body);
      return { kind: "rate", retryAfterMs: wait };
    }

    const unsent = this.unsentBytes(sessionId);

    const uploadId = `u_${randomBytes(8).toString("hex")}`;
    const dir = join(this.root, sessionId, uploadId);
    const full = join(dir, request.name);

    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700).catch(() => {
      });
    } catch (error) {
      await cancelBody(request.body);
      return { kind: "write_failed", detail: describeError(error) };
    }

    let written = 0;
    const head = new Uint8Array(SNIFF_BYTES);
    let outcome: ReceiveResult | null = null;
    let handle: Awaited<ReturnType<typeof open>>;
    try {
      handle = await open(full, "wx", 0o600);
    } catch (error) {
      await this.discard(dir);
      await cancelBody(request.body);
      return { kind: "write_failed", detail: describeError(error) };
    }

    try {
      for await (const chunk of request.body) {
        if (written < SNIFF_BYTES) head.set(chunk.subarray(0, SNIFF_BYTES - written), written);
        written += chunk.byteLength;
        if (written > MAX_UPLOAD_BYTES) {
          outcome = { kind: "too_large" };
          break;
        }
        if (unsent + written > MAX_SESSION_UPLOAD_BYTES) {
          outcome = { kind: "quota", used: unsent };
          break;
        }
        await handle.write(chunk);
      }
    } catch (error) {
      outcome = { kind: "write_failed", detail: describeError(error) };
    } finally {
      await handle.close().catch(() => {
      });
    }

    if (written > 0) this.charge(sessionId, written, Date.now());

    if (outcome !== null) {
      await this.discard(dir);
      await cancelBody(request.body);
      return outcome;
    }

    const room = roomFor(this.sentFiles(sessionId), written, USER_BUDGET);
    if (!room.ok) {
      await this.discard(dir);
      return room.full === "count" ? { kind: "too_many" } : { kind: "quota", used: this.unsentBytes(sessionId) };
    }

    const declared = request.mime;
    const mime =
      declared === null || declared === "application/octet-stream"
        ? (sniffImageMime(head.subarray(0, Math.min(written, SNIFF_BYTES))) ?? declared)
        : declared;

    const row: UploadRow = {
      sessionId,
      uploadId,
      name: request.name,
      origName: request.origName,
      mime,
      bytes: written,
      createdAt: Date.now(),
      consumedAt: null,
    };
    try {
      this.index.insert(row);
    } catch (error) {
      await this.discard(dir);
      return { kind: "write_failed", detail: describeError(error) };
    }
    for (const old of room.evict) await this.drop(old);

    const kept = this.sentFiles(sessionId);
    return {
      kind: "ok",
      row,
      sessionBytes: kept.reduce((sum, one) => sum + one.bytes, 0),
      sessionCount: kept.length,
    };
  }

  private sentFiles(sessionId: string): UploadRow[] {
    return this.index.listFor(sessionId).filter(isPersonFile);
  }

  private unsentBytes(sessionId: string): number {
    return this.sentFiles(sessionId)
      .filter((row) => row.consumedAt === null)
      .reduce((sum, row) => sum + row.bytes, 0);
  }

  private forgetRow(row: UploadRow): boolean {
    try {
      this.index.remove(row.sessionId, row.uploadId);
      return true;
    } catch (error) {
      this.onWarning(`could not drop an old upload row: ${describeError(error)}`);
      return false;
    }
  }

  private async drop(row: UploadRow): Promise<void> {
    if (this.forgetRow(row)) await this.discard(join(this.root, row.sessionId, row.uploadId));
  }

  keepAgentImage(sessionId: string, mime: string, data: string): UploadRow | null {
    if (!safeSegment(sessionId)) return null;

    const declared = parseMime(mime);
    if (declared === undefined || declared === null) return null;

    if (data.length > Math.ceil((MAX_AGENT_IMAGE_BYTES * 4) / 3)) return null;

    const bytes = Buffer.from(data, "base64");
    if (bytes.length === 0) return null;
    if (bytes.length > MAX_AGENT_IMAGE_BYTES) return null;
    const room = roomFor(this.index.listFor(sessionId).filter(isAgentImage), bytes.length, AGENT_BUDGET);
    if (!room.ok) return null;

    const uploadId = `${AGENT_IMAGE_PREFIX}${randomBytes(8).toString("hex")}`;
    const name = `image-${uploadId.slice(2, 10)}${extensionForMime(declared)}`;
    const row: UploadRow = {
      sessionId,
      uploadId,
      name,
      origName: name,
      mime: declared,
      bytes: bytes.length,
      createdAt: Date.now(),
      consumedAt: Date.now(),
    };

    try {
      this.index.insert(row);
    } catch (error) {
      this.onWarning(`could not record an agent image: ${describeError(error)}`);
      return null;
    }

    void this.writeAgentImage(row, bytes);
    const gone = room.evict.filter((old) => this.forgetRow(old));
    if (gone.length > 0) {
      setImmediate(() => {
        for (const old of gone) void this.discard(join(this.root, old.sessionId, old.uploadId));
      });
    }
    return row;
  }

  async keepAgentFile(sessionId: string, sourcePath: string, options: KeepFileOptions = {}): Promise<KeepFileResult> {
    if (!safeSegment(sessionId)) return { kind: "failed", detail: "unusable session id" };
    const deadlineAt = Date.now() + (options.deadlineMs ?? SENT_FILE_DEADLINE_MS);
    const previous = this.sending.get(sessionId) ?? Promise.resolve();
    const run = settledOrStopped(previous, options.signal ?? null, deadlineAt).then((stopped) =>
      stopped === null ? this.copyAgentFile(sessionId, sourcePath, options, deadlineAt) : { kind: stopped },
    );
    const tail = Promise.allSettled([previous, run]).then(() => {
      if (this.sending.get(sessionId) === tail) this.sending.delete(sessionId);
    });
    this.sending.set(sessionId, tail);
    try {
      return await run;
    } catch (error) {
      return { kind: "failed", detail: describeError(error) };
    }
  }

  private async copyAgentFile(
    sessionId: string,
    sourcePath: string,
    options: KeepFileOptions,
    deadlineAt: number,
  ): Promise<KeepFileResult> {
    const signal = options.signal ?? null;
    const aborted = (): boolean => signal?.aborted === true;
    if (aborted()) return { kind: "cancelled" };
    if (Date.now() >= deadlineAt) return { kind: "timed_out" };

    const wait = this.rateWait(sessionId, Date.now(), this.recentSent);
    if (wait > 0) return { kind: "rate", retryAfterMs: wait };

    let timer: NodeJS.Timeout | undefined;
    let onAbort: (() => void) | undefined;
    const stop = new Promise<CopyStop>((resolve) => {
      timer = setTimeout(() => resolve("timed_out"), Math.max(1, deadlineAt - Date.now()));
      timer.unref();
      onAbort = () => resolve("cancelled");
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    let outstanding: { call: Promise<unknown>; since: number } | null = null;
    const within = <T>(work: Promise<T>): Promise<{ value: T } | CopyStop> => {
      const call = { call: work, since: Date.now() };
      outstanding = call;
      return Promise.race([
        work.then((value) => {
          if (outstanding === call) outstanding = null;
          return { value };
        }),
        stop,
      ]);
    };

    const uploadId = `${SENT_FILE_PREFIX}${randomBytes(8).toString("hex")}`;
    const dir = join(this.root, sessionId, uploadId);
    const name = sentFileName(sourcePath);
    let source: FileHandle | null = null;
    let target: FileHandle | null = null;
    let made = false;
    let written = 0;
    const head = new Uint8Array(SNIFF_BYTES);
    let stallAt: StallTarget | null = null;

    const outcome = await (async (): Promise<KeepFileResult | null> => {
      const context = await within(probeContext(options));
      if (typeof context === "string") return { kind: context };
      const probing = { ...options, mounts: context.value.mounts };
      const resolved = await within(probeRealpath(sourcePath, probing));
      if (typeof resolved === "string") return { kind: resolved };
      if (resolved.value === null) return { kind: "unresponsive" };
      if (resolved.value.kind === "missing") return realpathRefusal(resolved.value.code);
      const real = resolved.value.value;
      if (procPath(real)) return { kind: "process_file" };
      stallAt = stallKeyFor(real, context.value.mounts);
      const probed = await within(probeFile(real, probing));
      if (typeof probed === "string") return { kind: probed };
      if (probed.value === null) return { kind: "unresponsive" };
      if (probed.value.kind !== "file") return { kind: "not_a_file" };
      if (probed.value.size > MAX_SENT_FILE_BYTES) return { kind: "too_large", limit: MAX_SENT_FILE_BYTES };

      const opening = open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(
        (error: unknown): KeepFileResult => {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT") return { kind: "missing" };
          if (code === "EACCES" || code === "EPERM") return { kind: "denied" };
          if (code === "ELOOP" || code === "EISDIR") return { kind: "not_a_file" };
          return { kind: "failed", detail: describeError(error) };
        },
      );
      const opened = await within(opening);
      if (typeof opened === "string") {
        void opening.then((handle) => {
          if (!("kind" in handle)) void handle.close().catch(() => {});
        });
        return { kind: opened };
      }
      if ("kind" in opened.value) return opened.value;
      const reading = opened.value;
      source = reading;
      const info = await within(reading.stat());
      if (typeof info === "string") return { kind: info };
      if (!info.value.isFile()) return { kind: "not_a_file" };
      if (info.value.dev === (await procDevice())) return { kind: "process_file" };
      if (info.value.size > MAX_SENT_FILE_BYTES) return { kind: "too_large", limit: MAX_SENT_FILE_BYTES };

      await mkdir(dir, { recursive: true, mode: 0o700 });
      made = true;
      await chmod(dir, 0o700).catch(() => {
      });
      target = await open(join(dir, name), "wx", 0o600);

      const buffer = Buffer.allocUnsafe(COPY_CHUNK_BYTES);
      for (;;) {
        const read = await within(reading.read(buffer, 0, buffer.length, null));
        if (typeof read === "string") return { kind: read };
        const count = read.value.bytesRead;
        if (count === 0) return null;
        if (written < SNIFF_BYTES) head.set(buffer.subarray(0, Math.min(count, SNIFF_BYTES - written)), written);
        written += count;
        if (written > MAX_SENT_FILE_BYTES) return { kind: "too_large", limit: MAX_SENT_FILE_BYTES };
        await writeAll(target, buffer.subarray(0, count));
      }
    })().catch((error: unknown): KeepFileResult => ({ kind: "failed", detail: describeError(error) }));

    clearTimeout(timer);
    if (onAbort !== undefined) signal?.removeEventListener("abort", onAbort);
    void (source as FileHandle | null)?.close().catch(() => {
    });
    await (target as FileHandle | null)?.close().catch(() => {
    });
    if (written > 0) this.charge(sessionId, written, Date.now(), this.recentSent);

    let refused: KeepFileResult | null = outcome ?? (aborted() ? { kind: "cancelled" } : null);
    const still = outstanding as { call: Promise<unknown>; since: number } | null;
    const stalledOn = stallAt as StallTarget | null;
    if (refused?.kind === "timed_out" && still !== null && Date.now() - still.since >= STALLED_CALL_MS) {
      if (stalledOn !== null) noteStalled(stalledOn, still.call);
      refused = { kind: "unresponsive" };
    }
    if (refused !== null) {
      if (made) await this.discard(dir);
      return refused;
    }

    const now = Date.now();
    const row: UploadRow = {
      sessionId,
      uploadId,
      name,
      origName: name,
      mime: sniffImageMime(head.subarray(0, Math.min(written, SNIFF_BYTES))),
      bytes: written,
      createdAt: now,
      consumedAt: now,
    };
    let room: Room;
    let inserted = false;
    let wanted = true;
    try {
      room = roomFor(this.index.listFor(sessionId).filter(isSentFile), written, SENT_BUDGET);
      if (room.ok) {
        this.index.insert(row);
        inserted = true;
        wanted = options.kept?.(row) ?? true;
        if (!wanted) {
          this.index.remove(sessionId, uploadId);
          inserted = false;
        }
      }
    } catch (error) {
      if (inserted) this.forgetRow(row);
      await this.discard(dir);
      return { kind: "failed", detail: describeError(error) };
    }
    if (!wanted) {
      await this.discard(dir);
      return { kind: "withdrawn" };
    }
    if (!room.ok) {
      await this.discard(dir);
      return { kind: "failed", detail: "no room left for another sent file" };
    }
    const gone = room.evict.filter((old) => this.forgetRow(old));
    for (const old of gone) await this.discard(join(this.root, old.sessionId, old.uploadId));
    return { kind: "ok", row };
  }

  private async writeAgentImage(row: UploadRow, bytes: Buffer): Promise<void> {
    const dir = join(this.root, row.sessionId, row.uploadId);
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700).catch(() => {
      });
      const handle = await open(join(dir, row.name), "wx", 0o600);
      try {
        await handle.write(bytes);
      } finally {
        await handle.close().catch(() => {
        });
      }
    } catch (error) {
      this.onWarning(`could not store an agent image: ${describeError(error)}`);
      try {
        this.index.remove(row.sessionId, row.uploadId);
      } catch {}
    }
  }

  resolve(sessionId: string, uploadIds: readonly string[]): ResolveResult {
    const rows: UploadRow[] = [];
    for (const id of uploadIds) {
      const row = this.index.get(sessionId, id);
      if (row === null) return { ok: false, missing: id };
      rows.push(row);
    }
    return { ok: true, rows };
  }

  rowsOf(sessionId: string): UploadRow[] {
    return this.index.listFor(sessionId);
  }

  owners(): string[] {
    return this.index.listSessions();
  }

  async claim(from: string, uploadIds: readonly string[], to: string): Promise<ResolveResult | { ok: false; failed: string }> {
    if (!safeSegment(from) || !safeSegment(to)) return { ok: false, failed: "unusable owner id" };
    const found = this.resolve(from, uploadIds);
    if (!found.ok) return found;
    const moved: UploadRow[] = [];
    for (const row of found.rows) {
      const next: UploadRow = { ...row, sessionId: to, consumedAt: Date.now() };
      try {
        await mkdir(join(this.root, to), { recursive: true, mode: 0o700 });
        this.index.insert(next);
        try {
          await rename(join(this.root, from, row.uploadId), join(this.root, to, row.uploadId));
        } catch (error) {
          this.index.remove(to, row.uploadId);
          throw error;
        }
        this.index.remove(from, row.uploadId);
      } catch (error) {
        return { ok: false, failed: describeError(error) };
      }
      moved.push(next);
    }
    return { ok: true, rows: moved };
  }

  async keepCopy(sessionId: string, source: { path: string; name: string; mime: string | null; bytes: number }): Promise<UploadRow | null> {
    if (!safeSegment(sessionId)) return null;
    const room = roomFor(this.sentFiles(sessionId), source.bytes, USER_BUDGET);
    if (!room.ok) {
      this.onWarning(`no room in session ${sessionId} for ${source.name}`);
      return null;
    }
    const uploadId = `u_${randomBytes(8).toString("hex")}`;
    const dir = join(this.root, sessionId, uploadId);
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700).catch(() => {
      });
      await copyFile(source.path, join(dir, source.name), constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
    } catch (error) {
      await this.discard(dir);
      this.onWarning(`could not put ${source.name} into session ${sessionId}: ${describeError(error)}`);
      return null;
    }
    const row: UploadRow = { sessionId, uploadId, name: source.name, origName: source.name, mime: source.mime, bytes: source.bytes, createdAt: Date.now(), consumedAt: null };
    try {
      this.index.insert(row);
    } catch (error) {
      await this.discard(dir);
      this.onWarning(`could not record ${source.name} in session ${sessionId}: ${describeError(error)}`);
      return null;
    }
    for (const old of room.evict) await this.drop(old);
    return row;
  }

  markConsumed(sessionId: string, uploadIds: readonly string[]): void {
    try {
      this.index.markConsumed(sessionId, uploadIds, Date.now());
    } catch (error) {
      this.onWarning(`could not mark uploads consumed: ${describeError(error)}`);
    }
  }

  async blocksFor(rows: readonly UploadRow[], caps: { image: boolean }): Promise<acp.ContentBlock[]> {
    const blocks: acp.ContentBlock[] = [];
    for (const row of rows) {
      const full = this.pathFor(row);
      if (!linksAttachment(row.mime)) {
        blocks.push({ type: "text", text: attachedByPath(full, row.mime, row.bytes) });
        continue;
      }
      const uri = pathToFileURL(full).href;
      blocks.push({
        type: "resource_link",
        uri,
        name: row.name,
        mimeType: row.mime,
        size: row.bytes,
      });

      if (!inlinesImage(row.mime, row.bytes, caps)) continue;
      try {
        const data = await readFile(full);
        blocks.push({ type: "image", data: data.toString("base64"), mimeType: row.mime ?? "image/png", uri });
      } catch (error) {
        this.onWarning(`could not inline ${row.name}: ${describeError(error)}`);
      }
    }
    return blocks;
  }

  async forgetSession(sessionId: string): Promise<void> {
    if (!safeSegment(sessionId)) {
      this.onWarning(`refusing to remove uploads for an unusable session id`);
      return;
    }
    await this.discard(join(this.root, sessionId));
    this.recent.delete(sessionId);
    this.recentSent.delete(sessionId);
    try {
      this.index.removeSession(sessionId);
    } catch (error) {
      this.onWarning(`could not clear upload rows: ${describeError(error)}`);
    }
  }

  async forgetSessions(sessionIds: readonly string[]): Promise<void> {
    for (const id of sessionIds) await this.forgetSession(id);
  }

  async forgetUnconsumed(sessionId: string): Promise<void> {
    if (!safeSegment(sessionId)) {
      this.onWarning(`refusing to remove uploads for an unusable session id`);
      return;
    }
    let rows: UploadRow[];
    try {
      rows = this.index.listFor(sessionId).filter((row) => row.consumedAt === null);
    } catch (error) {
      this.onWarning(`could not list staged uploads: ${describeError(error)}`);
      return;
    }
    for (const row of rows) {
      await this.discard(join(this.root, row.sessionId, row.uploadId));
      try {
        this.index.remove(row.sessionId, row.uploadId);
      } catch (error) {
        this.onWarning(`could not drop a staged upload row: ${describeError(error)}`);
      }
    }
  }

  async shutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.sweepTimer);
  }

  private async discard(dir: string): Promise<void> {
    let real: ReturnType<typeof lstatSync>;
    try {
      real = lstatSync(dir);
    } catch {
      return;
    }
    if (real.isSymbolicLink()) {
      this.onWarning(`refusing to remove ${dir}: it is a symlink`);
      return;
    }
    if (!containedIn(dir, this.root)) {
      this.onWarning(`refusing to remove ${dir}: outside the upload root`);
      return;
    }
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      this.onWarning(`could not remove ${dir}: ${describeError(error)}`);
    }
  }

  private async reconcile(): Promise<void> {
    const unsure = new Set<string>();
    for (const sessionId of this.index.listSessions()) {
      for (const row of this.index.listFor(sessionId)) {
        try {
          lstatSync(this.pathFor(row));
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "ENOENT" || code === "ENOTDIR") {
            this.index.remove(row.sessionId, row.uploadId);
            continue;
          }
          unsure.add(sessionId);
          this.onWarning(`could not check ${this.pathFor(row)}: ${describeError(error)}`);
        }
      }
    }

    let sessions: string[];
    try {
      sessions = await readdir(this.root);
    } catch (error) {
      this.onWarning(`could not read the upload root: ${describeError(error)}`);
      return;
    }
    for (const sessionId of sessions) {
      if (!safeSegment(sessionId)) continue;
      if (unsure.has(sessionId)) continue;
      const known = new Set(this.index.listFor(sessionId).map((row) => row.uploadId));
      let entries: string[];
      try {
        entries = await readdir(join(this.root, sessionId));
      } catch {
        continue;
      }
      for (const uploadId of entries) {
        if (known.has(uploadId)) continue;
        await this.discard(join(this.root, sessionId, uploadId));
      }
      if (entries.length > 0 && known.size === 0) await this.discard(join(this.root, sessionId));
    }
  }

  private async sweep(): Promise<void> {
    if (this.stopped) return;
    const now = Date.now();
    for (const charges of [this.recent, this.recentSent]) {
      for (const sessionId of [...charges.keys()]) this.rateWait(sessionId, now, charges);
    }
    let expired: UploadRow[];
    try {
      expired = this.index.expired(Date.now() - UNCONSUMED_TTL_MS);
    } catch (error) {
      this.onWarning(`upload sweep failed: ${describeError(error)}`);
      return;
    }
    for (const row of expired) {
      if (this.stopped) return;
      await this.discard(join(this.root, row.sessionId, row.uploadId));
      try {
        this.index.remove(row.sessionId, row.uploadId);
      } catch (error) {
        this.onWarning(`could not drop an expired upload row: ${describeError(error)}`);
      }
    }
  }
}

function settledOrStopped(previous: Promise<unknown>, signal: AbortSignal | null, deadlineAt: number): Promise<CopyStop | null> {
  if (signal?.aborted === true) return Promise.resolve("cancelled");
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined = undefined;
    const finish = (stopped: CopyStop | null): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(stopped);
    };
    const onAbort = (): void => finish("cancelled");
    timer = setTimeout(() => finish("timed_out"), Math.max(1, deadlineAt - Date.now()));
    timer.unref();
    signal?.addEventListener("abort", onAbort, { once: true });
    void previous.then(
      () => finish(null),
      () => finish(null),
    );
  });
}

function realpathRefusal(code: string | undefined): KeepFileResult {
  if (code === undefined || code === "ENOENT" || code === "ENOTDIR") return { kind: "missing" };
  if (code === "EACCES" || code === "EPERM") return { kind: "denied" };
  if (code === "ELOOP") return { kind: "failed", detail: "its symbolic links go round in a loop" };
  if (code === "ENAMETOOLONG") return { kind: "failed", detail: "the path is longer than this system allows" };
  return { kind: "failed", detail: code };
}

function procPath(real: string): boolean {
  return real === "/proc" || real.startsWith("/proc/");
}

let procDev: Promise<number | null> | null = null;

function procDevice(): Promise<number | null> {
  procDev ??= stat("/proc").then(
    (info) => info.dev,
    () => null,
  );
  return procDev;
}

async function writeAll(handle: FileHandle, chunk: Uint8Array): Promise<void> {
  for (let offset = 0; offset < chunk.length; ) {
    const { bytesWritten } = await handle.write(chunk, offset, chunk.length - offset);
    if (bytesWritten === 0) throw new Error("the store took no bytes");
    offset += bytesWritten;
  }
}

function extensionForMime(mime: string): string {
  const type = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  const subtype = type.startsWith("image/") ? type.slice("image/".length) : "";
  if (subtype === "jpeg") return ".jpg";
  if (subtype === "svg+xml") return ".svg";
  return /^[a-z0-9]{1,8}$/.test(subtype) ? `.${subtype}` : ".bin";
}

export async function cancelBody(body: ReadableStream<Uint8Array> | null | undefined): Promise<void> {
  if (!body) return;
  await body.cancel().catch(() => {
  });
}

