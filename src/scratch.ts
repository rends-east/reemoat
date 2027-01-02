import { lstat, mkdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PathError } from "./browse.js";
import type { SessionWorkspace } from "./events.js";

export const SCRATCH_BASE = "/tmp";

function uid(): number | null {
  return typeof process.getuid === "function" ? process.getuid() : null;
}

async function ownParent(parent: string): Promise<boolean> {
  await mkdir(parent, { mode: 0o700 }).catch((error: unknown) => {
    if ((error as { code?: string }).code !== "EEXIST") throw error;
  });
  const info = await lstat(parent);
  const me = uid();
  return info.isDirectory() && (me === null || info.uid === me) && (info.mode & 0o077) === 0;
}

export async function makeScratch(sessionId: string, base: string = SCRATCH_BASE): Promise<string> {
  try {
    const parent = join(await realpath(base), `reemoat-${uid() ?? "user"}`);
    if (!(await ownParent(parent))) {
      throw new PathError("invalid_path", `${parent} is not this user's own folder, so no chat can run in it`);
    }
    const root = join(parent, sessionId);
    await mkdir(root, { mode: 0o700 });
    return root;
  } catch (error) {
    if (error instanceof PathError) throw error;
    throw new PathError("invalid_path", `could not make a folder for the chat: ${String(error)}`);
  }
}

export async function reviveScratch(workspace: SessionWorkspace): Promise<void> {
  if (workspace.scratch !== true) return;
  try {
    if (!(await ownParent(dirname(workspace.root)))) return;
    await mkdir(workspace.root, { mode: 0o700 });
  } catch {}
}
