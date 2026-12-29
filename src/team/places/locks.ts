import { lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

/** The lock files of one git dir: a git that was killed leaves them, and every later one fails on them. */
export async function locksIn(gitDir: string): Promise<string[]> {
  const out: string[] = [];
  const look = async (dir: string, below: boolean): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (entry.isFile() && entry.name.endsWith(".lock")) out.push(join(dir, entry.name));
      else if (entry.isDirectory() && below) await look(join(dir, entry.name), true);
    }
  };
  await look(gitDir, false);
  await look(join(gitDir, "refs"), true);
  await look(join(gitDir, "objects", "info"), true);
  return out;
}

/** Removes those last written before `before`, and answers those that stay. */
export async function clearLocks(gitDir: string, before: number): Promise<string[]> {
  const young: string[] = [];
  for (const path of await locksIn(gitDir)) {
    const written = (await lstat(path).catch(() => null))?.mtimeMs;
    if (written === undefined) continue;
    if (written < before) await rm(path, { force: true });
    else young.push(path);
  }
  return young;
}
