import { strings } from "./values.js";
import { withoutTail } from "@reemoat/protocol";

export interface ManifestPreview {
  id: string;
  name: string;
  version: string;
  description: string | null;
  scopes: string[];
  net: string[];
  screen: string | null;
  settings: boolean;
  actions: { id: string; title: string; on: string }[];
  hooks: string[];
  adds: string[];
}

const TWO_MANIFESTS = "that archive holds more than one plugin.json and nothing can say which one would be installed";

export type ArchivePeek =
  | { kind: "ok"; manifest: ManifestPreview }
  | { kind: "unreadable"; reason: string };

export const MAX_PEEK_BYTES = 8 * 1024 * 1024;

const TAR_BLOCK = 512;

const MAX_MANIFEST_DEPTH = 1;

export async function peekPluginArchive(blob: Blob): Promise<ArchivePeek> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  } catch {
    return { kind: "unreadable", reason: "that file could not be read" };
  }

  try {
    if (head[0] === 0x1f && head[1] === 0x8b) return await peekTarGz(blob);
    if (head[0] === 0x50 && head[1] === 0x4b) return await peekZip(blob);
  } catch (error) {
    return { kind: "unreadable", reason: describe(error) };
  }
  return { kind: "unreadable", reason: "that is not a .tar.gz or a .zip" };
}

async function peekTarGz(blob: Blob): Promise<ArchivePeek> {
  if (blob.size > MAX_PEEK_BYTES) return { kind: "unreadable", reason: "that archive is larger than a plugin may be" };
  const stream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();

  let held = new Uint8Array(0);
  let start = 0;
  let end = 0;
  let seen = 0;
  let best: { depth: number; name: string; body: Uint8Array; rival: boolean } | null = null;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value !== undefined) {
        seen += value.byteLength;
        if (seen > MAX_PEEK_BYTES) return { kind: "unreadable", reason: "that archive is larger than a plugin may be" };
        if (end + value.byteLength > held.byteLength) {
          const live = end - start;
          if (start >= live && live + value.byteLength <= held.byteLength) {
            held.copyWithin(0, start, end);
          } else {
            let capacity = held.byteLength === 0 ? TAR_BLOCK : held.byteLength * 2;
            while (capacity < live + value.byteLength) capacity *= 2;
            const grown = new Uint8Array(capacity);
            grown.set(held.subarray(start, end), 0);
            held = grown;
          }
          end = live;
          start = 0;
        }
        held.set(value, end);
        end += value.byteLength;
      }

      for (;;) {
        if (end - start < TAR_BLOCK) break;
        if (held.subarray(start, start + TAR_BLOCK).every((byte) => byte === 0)) return finish(best);
        const stem = tarString(held.subarray(start, start + 100));
        const size = tarOctal(held.subarray(start + 124, start + 136));
        if (size === null) {
          return {
            kind: "unreadable",
            reason: "that archive uses a binary size field this screen cannot follow",
          };
        }
        if (!Number.isSafeInteger(size) || size < 0) {
          return {
            kind: "unreadable",
            reason: "that archive has a member size this screen cannot follow",
          };
        }
        const typeflag = String.fromCharCode(held[start + 156] ?? 0);
        const padded = TAR_BLOCK + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
        if (end - start < padded) break;

        if (typeflag === "x" || typeflag === "L" || typeflag === "K" || typeflag === "g") {
          return {
            kind: "unreadable",
            reason: "that archive uses extended tar headers this screen cannot follow",
          };
        }
        const prefix = tarString(held.subarray(start + 345, start + 500));
        const name = prefix.length > 0 ? `${prefix}/${stem}` : stem;

        const spelled = canonical(name) ?? name;
        if ((typeflag === "0" || typeflag === "\0" || typeflag === "7") && isManifestPath(name)) {
          const depth = depthOf(spelled);
          if (best === null || depth < best.depth) {
            best = { depth, name: spelled, body: held.slice(start + TAR_BLOCK, start + TAR_BLOCK + size), rival: false };
          } else if (depth === best.depth) {
            best.rival = true;
          }
        }
        start += padded;
      }

      if (done) return finish(best);
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
}

async function peekZip(blob: Blob): Promise<ArchivePeek> {
  if (blob.size > MAX_PEEK_BYTES) return { kind: "unreadable", reason: "that archive is larger than a plugin may be" };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const floor = Math.max(0, bytes.byteLength - (0xffff + 22));
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= floor; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { kind: "unreadable", reason: "that zip has no central directory" };

  const declared = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdStart = view.getUint32(eocd + 16, true);
  const cdEnd = Math.min(bytes.byteLength, cdStart + cdSize);
  let at = cdStart;
  let seen = 0;
  let best: { depth: number; name: string; at: number; rival: boolean } | null = null;

  while (at + 46 <= cdEnd && view.getUint32(at, true) === 0x02014b50) {
    seen += 1;
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    if (at + 46 + nameLen + extraLen + commentLen > cdEnd) {
      return {
        kind: "unreadable",
        reason: "that zip has a directory entry that runs past the directory",
      };
    }
    const raw = utf8(bytes.subarray(at + 46, at + 46 + nameLen));
    const name = canonical(raw) ?? raw;
    if (isManifestPath(raw)) {
      const depth = depthOf(name);
      if (best === null || depth < best.depth) best = { depth, name, at, rival: false };
      else if (depth === best.depth) best.rival = true;
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  if (seen !== declared) {
    return {
      kind: "unreadable",
      reason: "that zip's directory does not hold the number of entries it declares",
    };
  }
  if (best === null) return finish(null);
  if (best.rival) {
    return { kind: "unreadable", reason: TWO_MANIFESTS };
  }

  const method = view.getUint16(best.at + 10, true);
  const compressed = view.getUint32(best.at + 20, true);
  const uncompressed = view.getUint32(best.at + 24, true);
  const local = view.getUint32(best.at + 42, true);
  if (compressed === 0xffffffff || local === 0xffffffff) {
    return { kind: "unreadable", reason: "that zip uses zip64 fields this screen cannot follow" };
  }
  if (uncompressed > MAX_PEEK_BYTES) return { kind: "unreadable", reason: "that plugin.json is implausibly large" };
  if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== 0x04034b50) {
    return { kind: "unreadable", reason: "that zip's entry does not point at a file" };
  }
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  const raw = bytes.slice(start, start + compressed);

  if (method === 0) return read(raw);
  if (method !== 8) return { kind: "unreadable", reason: "that zip uses a compression this browser cannot read" };
  const inflating = new Blob([raw as unknown as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = inflating.getReader();
  let held = new Uint8Array(0);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value !== undefined) {
        if (held.byteLength + value.byteLength > MAX_PEEK_BYTES) {
          return { kind: "unreadable", reason: "that plugin.json is implausibly large" };
        }
        held = concat(held, value);
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
  return read(held);
}

function finish(best: { body: Uint8Array; rival: boolean } | null): ArchivePeek {
  if (best === null) return { kind: "unreadable", reason: "that archive has no plugin.json at its top level" };
  if (best.rival) {
    return { kind: "unreadable", reason: TWO_MANIFESTS };
  }
  return read(best.body);
}

function read(body: Uint8Array): ArchivePeek {
  return readManifestText(utf8(body));
}

export function readManifestText(json: string): ArchivePeek {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { kind: "unreadable", reason: "that plugin.json is not valid JSON" };
  }
  if (parsed === null || typeof parsed !== "object") {
    return { kind: "unreadable", reason: "that plugin.json is not an object" };
  }
  const source = parsed as Record<string, unknown>;
  const contributes = (source["contributes"] ?? {}) as Record<string, unknown>;
  const screen = (contributes["screen"] ?? null) as Record<string, unknown> | null;

  return {
    kind: "ok",
    manifest: {
      id: text(source["id"]),
      name: text(source["name"]),
      version: text(source["version"]),
      description: typeof source["description"] === "string" ? source["description"] : null,
      scopes: strings(source["scopes"]),
      net: strings(source["net"]),
      screen: screen !== null && typeof screen === "object" ? text(screen["title"]) || null : null,
      settings: contributes["settings"] === true,
      actions: Array.isArray(contributes["actions"])
        ? (contributes["actions"] as unknown[]).flatMap((one) => {
            if (one === null || typeof one !== "object") return [];
            const action = one as Record<string, unknown>;
            return [{ id: text(action["id"]), title: text(action["title"]), on: text(action["on"]) }];
          })
        : [],
      hooks: strings(contributes["hooks"]),
      adds: [
        ...readContributedRows(contributes["harnesses"], (one) => {
          const argv = [text(one["command"]), ...strings(one["args"])].filter((word) => word.length > 0);
          return `harness ${text(one["id"])} runs ${argv.join(" ")}`;
        }),
        ...readContributedRows(contributes["systems"], (one) => {
          return `system ${text(one["id"])} sends keys to ${normalUrl(one["baseUrl"])}`;
        }),
        ...readContributedRows(contributes["classifiers"], (one) => classifierLine(text(one["name"]) || text(one["id"]))),
      ],
    },
  };
}

export function classifierLine(name: string): string {
  return `a judge for the task board: ${name}`;
}

function normalUrl(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "nowhere";
  try {
    const url = new URL(raw);
    return url.origin + withoutTail(url.pathname, "/");
  } catch {
    return raw;
  }
}

function readContributedRows(raw: unknown, line: (one: Record<string, unknown>) => string): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((one) => (one === null || typeof one !== "object" ? [] : [line(one as Record<string, unknown>)]));
}

function canonical(name: string): string | null {
  const out: string[] = [];
  for (const segment of name.split("/")) {
    if (segment.length === 0 || segment === ".") continue;
    if (segment === "..") return null;
    out.push(segment);
  }
  return out.length === 0 ? null : out.join("/");
}

function isManifestPath(name: string): boolean {
  const clean = canonical(name);
  if (clean === null || isNoise(clean)) return false;
  return clean === "plugin.json" || (clean.endsWith("/plugin.json") && depthOf(clean) <= MAX_MANIFEST_DEPTH);
}

function isNoise(path: string): boolean {
  const segments = path.split("/");
  if (segments[0] === "__MACOSX") return true;
  const leaf = segments.at(-1) ?? "";
  return leaf === ".DS_Store" || leaf === "Thumbs.db" || leaf.startsWith("._");
}

function depthOf(name: string): number {
  return withoutTail(name, "/").split("/").length - 1;
}

function tarString(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return utf8(end < 0 ? bytes : bytes.subarray(0, end));
}

function tarOctal(bytes: Uint8Array): number | null {
  if (((bytes[0] ?? 0) & 0x80) !== 0) return null;
  let latin1 = "";
  for (const byte of bytes) latin1 += String.fromCharCode(byte);
  const text = latin1.replace(/\0.*$/, "").trim();
  if (text.length === 0) return 0;
  const value = Number.parseInt(text, 8);
  return Number.isFinite(value) ? value : 0;
}

function concat(left: Uint8Array<ArrayBuffer>, right: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(left.byteLength + right.byteLength);
  out.set(left, 0);
  out.set(right, left.byteLength);
  return out;
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
