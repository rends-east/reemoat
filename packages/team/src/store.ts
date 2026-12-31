import { chmod, mkdir, open, readdir, rename, stat, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";

export interface Store {
  put(id: string, from: AsyncIterable<Uint8Array>): Promise<number>;
  read(id: string, range?: { start: number; end: number }): Promise<Readable | null>;
  remove(id: string): Promise<void>;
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
