import { lstat, mkdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PathError } from "./browse.js";
import type { SessionWorkspace } from "./events.js";

/** Where a chat with no folder runs: Claude Code's own `/tmp/claude-<uid>` shape, one directory per session (Q2.283). */
export const SCRATCH_BASE = "/tmp";

function uid(): number | null {
  return typeof process.getuid === "function" ? process.getuid() : null;
}

/** `/tmp` is shared, so a parent somebody else made, or a link, would hand them the chat's files: only this uid's own 0700 directory is used. */
async function ownParent(parent: string): Promise<boolean> {
  await mkdir(parent, { mode: 0o700 }).catch((error: unknown) => {
    if ((error as { code?: string }).code !== "EEXIST") throw error;
  });
  const info = await lstat(parent);
  const me = uid();
  return info.isDirectory() && (me === null || info.uid === me) && (info.mode & 0o077) === 0;
}

/** A fresh, empty directory for one session's chat, under `<base>/reemoat-<uid>`. */
export async function makeScratch(sessionId: string, base: string = SCRATCH_BASE): Promise<string> {
  try {
    const parent = join(await realpath(base), `reemoat-${uid() ?? "user"}`);
    if (!(await ownParent(parent))) {
      throw new PathError("invalid_path", `${parent} is not this user's own folder, so no chat can run in it`);
    }
    const root = join(parent, sessionId);
    // No EEXIST arm: the id is new, so a directory already there is not this chat's.
    await mkdir(root, { mode: 0o700 });
    return root;
  } catch (error) {
    if (error instanceof PathError) throw error;
    throw new PathError("invalid_path", `could not make a folder for the chat: ${String(error)}`);
  }
}

/** Puts back, empty, a chat's directory the system's tmp cleaning took, so its conversation goes on; the probe after it decides. */
export async function reviveScratch(workspace: SessionWorkspace): Promise<void> {
  if (workspace.scratch !== true) return;
  try {
    if (!(await ownParent(dirname(workspace.root)))) return;
    await mkdir(workspace.root, { mode: 0o700 });
  } catch {
    // EEXIST is the usual answer; any other failure leaves the folder missing, which the caller's probe reports.
  }
}
