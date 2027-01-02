import { PREVIEWABLE_TYPES } from "../preview.js";

export type ViewKind = "image" | "pdf" | "video" | "audio" | "markdown" | "table" | "text";

export const TEXT_MOST = 2 * 1024 * 1024;

export function viewKind(file: { name: string; type: string }): ViewKind | null {
  const type = file.type.split(";")[0]!.trim().toLowerCase();
  if (PREVIEWABLE_TYPES.includes(type)) return "image";
  if (type === "application/pdf") return "pdf";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("text/") || type === "application/json" || type === "image/svg+xml") return /\.(md|markdown)$/i.test(file.name) ? "markdown" : /\.(csv|tsv)$/i.test(file.name) ? "table" : "text";
  return null;
}
