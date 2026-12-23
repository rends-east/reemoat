import { open, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import * as acp from "@agentclientprotocol/sdk";

// kimi answers a turn its provider refused, or whose connection died, with a clean `end_turn`: the reason goes to its own session log
// and nowhere on the wire. Read off 0.29.2, and off two turns that ended this way in a real conversation (Q6.133).

const LOG_TAIL_BYTES = 32 * 1024;
/** Its log is written behind the answer, by milliseconds; asked again only where the turn said nothing at all. */
const LOG_WAITS_MS = [40, 120, 400] as const;

export const KIMI_SAID_NOTHING =
  "Kimi ended this turn without an answer and gave no reason. It does that when its provider refuses the request or the connection fails.";

function kimiHome(): string {
  return process.env["KIMI_CODE_HOME"] ?? join(homedir(), ".kimi-code");
}

/** Where kimi keeps this conversation, by its own index; null where it keeps none by that name. */
export function kimiSessionDir(index: string, sessionId: string): string | null {
  let found: string | null = null;
  for (const line of index.split("\n")) {
    if (!line.includes(sessionId)) continue;
    try {
      const row = JSON.parse(line) as { sessionId?: unknown; sessionDir?: unknown };
      if (row.sessionId === sessionId && typeof row.sessionDir === "string") found = row.sessionDir;
    } catch {
      // A line cut by a write in progress names nothing yet.
    }
  }
  return found;
}

/** Why the newest turn that failed at or after `since` did, off the log's tail. */
export function kimiFailureIn(log: string, since: number): string | null {
  let said: string | null = null;
  for (const line of log.split("\n")) {
    if (!line.includes("turn ended with failed reason")) continue;
    const at = Date.parse(line.slice(0, line.indexOf(" ")));
    if (!Number.isFinite(at) || at < since) continue;
    const quoted = /\serror=("(?:[^"\\]|\\.)*")/.exec(line)?.[1];
    if (quoted === undefined) continue;
    try {
      const error = JSON.parse(JSON.parse(quoted) as string) as { message?: unknown };
      if (typeof error.message === "string" && error.message.trim() !== "") said = error.message.trim();
    } catch {
      // Another version's shape: the turn is still reported where it said nothing.
    }
  }
  return said;
}

async function tailOf(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const length = Math.min(size, LOG_TAIL_BYTES);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
}

/** The error behind a turn kimi called finished, or null where it was. `silent`: the turn carried no word of the agent's. */
export async function kimiTurnFailure(sessionId: string, since: number, silent: boolean, home = kimiHome()): Promise<string | null> {
  try {
    const dir = kimiSessionDir(await readFile(join(home, "session_index.jsonl"), "utf8"), sessionId);
    if (dir !== null) {
      for (const wait of silent ? LOG_WAITS_MS : LOG_WAITS_MS.slice(0, 1)) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        const said = kimiFailureIn(await tailOf(join(dir, "logs", "kimi-code.log")), since);
        if (said !== null) return said;
      }
    }
  } catch {
    // No index or no log: it is only where the reason would have been.
  }
  return silent ? KIMI_SAID_NOTHING : null;
}

const BUSY_WAIT_MS = 2_000;
const BUSY_WAIT_MAX_MS = 15_000;

function isBusy(error: unknown): boolean {
  return error instanceof acp.RequestError && (error.data as { code?: unknown } | null)?.code === "turn.agent_busy";
}

/**
 * kimi refuses a prompt while a turn it began itself is running, which is how it takes up its own background work: asked again until
 * that turn ends, so the message waits as it would behind any other. `stopped` ends the waiting as a cancel does.
 */
export async function askPastOwnTurn(
  ask: () => Promise<acp.PromptResponse>,
  stopped: () => boolean,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<acp.PromptResponse> {
  for (let wait = BUSY_WAIT_MS; ; wait = Math.min(wait * 2, BUSY_WAIT_MAX_MS)) {
    try {
      return await ask();
    } catch (error) {
      if (!isBusy(error)) throw error;
    }
    for (let left = wait; left > 0; left -= 250) {
      if (stopped()) return { stopReason: "cancelled" };
      await pause(Math.min(left, 250));
    }
    if (stopped()) return { stopReason: "cancelled" };
  }
}
