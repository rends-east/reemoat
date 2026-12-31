import { ApiError } from "./http";
import type { SessionKey } from "./ids";
import { MAX_PROMPT_ATTACHMENTS, MAX_UPLOAD_BYTES, type PromptAttachmentRef } from "./wire";

export type AttachmentState = "uploading" | "ready" | "failed";

export interface PendingAttachment {
  localId: string;
  file: File;
  name: string;
  size: number;
  mimeType: string;
  state: AttachmentState;
  progress: number;
  uploadId: string | null;
  error: string | null;
  retryable: boolean;
  cancel: (() => void) | null;
}

export function uploadRetryable(cause: unknown): boolean {
  if (!ApiError.isApiError(cause)) return true;
  return cause.status === 408 || cause.status === 429 || cause.status >= 500;
}

const pending = new Map<SessionKey, PendingAttachment[]>();
const listeners = new Set<() => void>();
let version = 0;

const NONE: readonly PendingAttachment[] = [];

function changed(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

export function attachmentsFor(key: SessionKey): readonly PendingAttachment[] {
  return pending.get(key) ?? NONE;
}

export function subscribeAttachments(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function attachmentsVersion(): number {
  return version;
}

export function addAttachments(key: SessionKey, items: readonly PendingAttachment[]): void {
  if (items.length === 0) return;
  pending.set(key, [...(pending.get(key) ?? []), ...items]);
  changed();
}

export function updateAttachment(key: SessionKey, localId: string, patch: Partial<PendingAttachment>): void {
  const list = pending.get(key);
  if (list === undefined) return;
  const index = list.findIndex((item) => item.localId === localId);
  if (index === -1) return;
  const next = [...list];
  next[index] = { ...next[index]!, ...patch };
  pending.set(key, next);
  changed();
}

export function removeAttachment(key: SessionKey, localId: string): void {
  const list = pending.get(key);
  if (list === undefined) return;
  const target = list.find((item) => item.localId === localId);
  target?.cancel?.();
  const next = list.filter((item) => item.localId !== localId);
  if (next.length === 0) pending.delete(key);
  else pending.set(key, next);
  changed();
}

export function forgetAttachments(key: SessionKey): void {
  const list = pending.get(key);
  if (list === undefined) return;
  for (const item of list) item.cancel?.();
  pending.delete(key);
  changed();
}

export function pasteIsText(files: readonly { type: string }[], text: string, html: string): boolean {
  if (text.trim() === "" || files.some((file) => !file.type.startsWith("image/"))) return false;
  const said = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|script|title|xml)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;|&\x23160;/gi, " ");
  return said.trim() !== "";
}

export function reordered(list: readonly PendingAttachment[], order: readonly string[]): readonly PendingAttachment[] {
  const held = new Map(list.map((item) => [item.localId, item]));
  const named = new Set(order);
  if (named.size !== order.length || order.some((id) => !held.has(id))) return list;
  let next = 0;
  let moved = false;
  const out = list.map((item) => {
    if (!named.has(item.localId)) return item;
    const placed = held.get(order[next++]!)!;
    if (placed !== item) moved = true;
    return placed;
  });
  return moved ? out : list;
}

export function reorderAttachments(key: SessionKey, order: readonly string[]): void {
  const list = pending.get(key);
  if (list === undefined) return;
  const next = reordered(list, order);
  if (next === list) return;
  pending.set(key, [...next]);
  changed();
}

export function restoreAttachments(key: SessionKey, items: readonly PendingAttachment[]): void {
  if (items.length === 0) return;
  const live = pending.get(key) ?? NONE;
  pending.set(key, [
    ...items,
    ...live.filter((item) => !items.some((restored) => restored.localId === item.localId)),
  ]);
  changed();
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/svg+xml": ".svg",
  "text/plain": ".txt",
  "application/octet-stream": ".bin",
};

export function pastedName(name: string, mime: string, at: number): string {
  const given = name.trim();
  if (given.length > 0) return given;

  const type = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  const subtype = type.includes("/") ? (type.split("/")[1] ?? "") : "";
  const extension =
    EXTENSIONS[type] ?? (/^[a-z0-9]{1,8}$/.test(subtype) ? `.${subtype}` : ".bin");

  const stamp = new Date(at).toISOString().slice(0, 19).replace(/[:-]/g, "").replace("T", "-");
  return `pasted-${stamp}${extension}`;
}

export type FileRefusal = "too_many" | "too_large" | "empty";

export interface Admission {
  accepted: File[];
  refused: { file: File; reason: FileRefusal }[];
}

export function admitFiles(existing: readonly PendingAttachment[], incoming: readonly File[]): Admission {
  let slots = MAX_PROMPT_ATTACHMENTS - existing.filter((item) => item.state !== "failed").length;
  const accepted: File[] = [];
  const refused: { file: File; reason: FileRefusal }[] = [];

  for (const file of incoming) {
    if (file.size > MAX_UPLOAD_BYTES) {
      refused.push({ file, reason: "too_large" });
      continue;
    }
    if (file.size === 0) {
      refused.push({ file, reason: "empty" });
      continue;
    }
    if (slots <= 0) {
      refused.push({ file, reason: "too_many" });
      continue;
    }
    slots -= 1;
    accepted.push(file);
  }
  return { accepted, refused };
}

export function canSend(
  text: string,
  list: readonly PendingAttachment[],
  refused = false,
): boolean {
  if (refused) return false;
  const { ids, blocked } = sendableAttachments(list);
  if (blocked) return false;
  return text.trim().length > 0 || ids.length > 0;
}

export function echoAttachments(list: readonly PendingAttachment[]): PromptAttachmentRef[] {
  const out: PromptAttachmentRef[] = [];
  for (const item of list) {
    if (item.state !== "ready" || item.uploadId === null) continue;
    out.push({
      uploadId: item.uploadId,
      name: item.name,
      mime: item.mimeType,
      bytes: item.size,
      inlined: false,
    });
  }
  return out;
}

export function sendableAttachments(list: readonly PendingAttachment[]): { ids: string[]; blocked: boolean } {
  const ids: string[] = [];
  let blocked = false;
  for (const item of list) {
    if (item.state === "uploading") blocked = true;
    if (item.state !== "ready") continue;
    if (item.uploadId === null) continue;
    ids.push(item.uploadId);
  }
  return { ids, blocked };
}
