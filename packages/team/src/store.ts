import { chmod, mkdir, open, readdir, rename, stat, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";

/** Where files' bytes are, each under its id and nothing a person sent. */
export interface Store {
  /** Keeps everything `from` gives, or nothing: a throw from it leaves no trace. Answers the size. */
  put(id: string, from: AsyncIterable<Uint8Array>): Promise<number>;
  /** Both ends inclusive; null if the bytes are not there. */
  read(id: string, range?: { start: number; end: number }): Promise<Readable | null>;
  remove(id: string): Promise<void>;
  /** Everything kept, unfinished writes included, with when it was last written. */
  list(): Promise<{ id: string; at: number }[]>;
}

const OURS = /^f_[0-9a-f]{16}(\.part)?$/;

const missing = (error: unknown): boolean => (error as { code?: unknown }).code === "ENOENT";

async function gone(path: string): Promise<void> {
  await unlink(path).catch((error: unknown) => {
    if (!missing(error)) throw error;
  });
}

export async function folderStore(folder: string): Promise<Store> {
  const root = resolve(folder);
  await mkdir(root, { recursive: true, mode: 0o700 });
  await chmod(root, 0o700);
  const at = (name: string): string => {
    if (!OURS.test(name)) throw new Error(`not a file's id: ${name}`);
    return join(root, name);
  };
  return {
    async put(id, from) {
      const temporary = at(`${id}.part`);
      const handle = await open(temporary, "wx", 0o600);
      let size = 0;
      try {
        try {
          for await (const chunk of from) {
            // A write may take only part of what it is given.
            for (let done = 0; done < chunk.length; ) done += (await handle.write(chunk, done)).bytesWritten;
            size += chunk.length;
          }
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, at(id));
      } catch (error) {
        await gone(temporary);
        throw error;
      }
      return size;
    },
    async read(id, range) {
      try {
        const handle = await open(at(id), "r");
        return handle.createReadStream(range ?? {});
      } catch (error) {
        if (missing(error)) return null;
        throw error;
      }
    },
    async remove(id) {
      await gone(at(id));
    },
    async list() {
      const found: { id: string; at: number }[] = [];
      for (const name of await readdir(root)) {
        if (!OURS.test(name)) continue;
        const info = await stat(join(root, name)).catch(() => null);
        if (info !== null) found.push({ id: name, at: info.mtimeMs });
      }
      return found;
    },
  };
}
