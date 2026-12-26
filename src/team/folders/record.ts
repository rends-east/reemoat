import { lstat, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";

import type { Copy } from "./copy.js";

const VERSION = 1;

/** Beside a copy, all that handing it over needs. Where the copy is comes from the record's own name, never from inside it. */
export interface CopyRecord {
  common: string;
  by: string;
  copy: Omit<Copy, "dir" | "cwd">;
  /** Why it was not handed over, and since when. */
  kept?: { why: string; at: number };
  /** Handed over, and left only for what still runs from it. */
  handed?: boolean;
}

/** The directory a copy sits in, and the record beside it. */
export const COPY_NAME = /^[0-9a-f]{16}(?:-\d+)?$/;
export const recordPath = (root: string, name: string): string => join(root, `${name}.json`);

export async function writeRecord(root: string, name: string, record: CopyRecord): Promise<void> {
  const path = recordPath(root, name);
  const temporary = `${path}.tmp`;
  await rm(temporary, { force: true });
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify({ version: VERSION, ...record }));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, path);
}

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Null for anything but a record this version wrote: it names refs that handing over moves and drops. */
export async function readRecord(root: string, name: string): Promise<CopyRecord | null> {
  try {
    const path = recordPath(root, name);
    if (!(await lstat(path)).isFile()) return null;
    const read = JSON.parse(await readFile(path, "utf8")) as { version?: unknown; common?: unknown; by?: unknown; copy?: Record<string, unknown> };
    const copy = read.copy;
    if (read.version !== VERSION || typeof read.common !== "string" || typeof read.by !== "string" || copy === null || typeof copy !== "object") return null;
    const commit = (value: unknown): boolean => typeof value === "string" && COMMIT.test(value);
    const optional = (value: unknown): boolean => value === null || commit(value);
    const fine =
      typeof copy["top"] === "string" &&
      typeof copy["run"] === "string" &&
      typeof copy["branch"] === "string" &&
      /^agent\/[^/\s]+\/[^/\s]+$/.test(copy["branch"]) &&
      typeof copy["conflict"] === "boolean" &&
      commit(copy["start"]) &&
      commit(copy["head"]) &&
      optional(copy["brought"]) &&
      optional(copy["before"]) &&
      optional(copy["beforeBase"]);
    return fine ? (read as unknown as CopyRecord) : null;
  } catch {
    // Unreadable or not JSON.
    return null;
  }
}

export async function removeRecord(root: string, name: string): Promise<void> {
  await rm(recordPath(root, name), { force: true });
}

/** The one directory in a copy's holder; "gone" where there is none, null where what is there is not a copy of ours. */
export async function copyIn(holder: string): Promise<string | "gone" | null> {
  try {
    if (!(await lstat(holder)).isDirectory()) return null;
    const [first, ...more] = await readdir(holder, { withFileTypes: true });
    if (first === undefined) return "gone";
    return more.length === 0 && first.isDirectory() ? join(holder, first.name) : null;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "gone" : null;
  }
}
