import { inNativeShell, openSavedNative, saveNative } from "../native";

/** Saves without rendering: the octet-stream re-type stops an agent-written html/svg from running as this origin, which holds the credential. */
export async function saveBlob(blob: Blob, filename: string): Promise<string | null> {
  // A webview under a custom scheme need not honour anchor download, so the shell shows the save panel; its refusal is the caller's to show (Q3.690).
  if (inNativeShell()) {
    return (await saveNative(blob, filename)).opens ?? null;
  }
  const url = URL.createObjectURL(new Blob([blob], { type: "application/octet-stream" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.click();
  // Revoked on the next tick: Safari cancels the save if the URL is revoked in the same task as the click.
  setTimeout(() => URL.revokeObjectURL(url), 0);
  return null;
}

// What the shell saved this run, by the caller's key: a file that cannot change, or the open would show a stale copy (Q3.758).
const saved = new Map<string, string>();

export function savedCopy(key: string): boolean {
  return saved.has(key);
}

/** Opens the copy saved earlier this run, else saves; a copy moved or deleted since is saved again. */
export async function saveOrOpen(key: string, fetch: () => Promise<Blob>, filename: string): Promise<void> {
  const held = saved.get(key);
  if (held !== undefined) {
    try {
      await openSavedNative(held);
      return;
    } catch (error) {
      // The shell rejects with its sentence as a bare string.
      if (!String(error instanceof Error ? error.message : error).startsWith("gone:")) throw error;
      saved.delete(key);
    }
  }
  const opens = await saveBlob(await fetch(), filename);
  if (opens !== null) saved.set(key, opens);
}
