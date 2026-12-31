import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function sizeOf(path: string, seen: Set<string>): Promise<number> {
  const found = await lstat(path).catch(() => null);
  if (found === null) return 0;
  const key = `${found.dev}:${found.ino}`;
  if (seen.has(key)) return 0;
  if (found.nlink > 1) seen.add(key);
  if (!found.isDirectory()) return found.size;
  let sum = 0;
  for (const one of await readdir(path).catch(() => [])) sum += await sizeOf(join(path, one), seen);
  return sum;
}
