import { ApiError } from "./http";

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
