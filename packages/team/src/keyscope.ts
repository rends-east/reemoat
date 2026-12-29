import type pg from "pg";
import type { KeyLimit } from "./identity.js";
import { Refusal } from "./refusal.js";

/** What a key that is held to the tools, or to one workspace, opens outside `/mcp`. */

export function requireWholeKey(key: KeyLimit | undefined): void {
  if (key === undefined) return;
  if (!key.scopes.includes("full")) throw new Refusal(403, "key_scope", "this API key opens the tools only");
}

export const outsideWorkspace = (): Refusal => new Refusal(403, "key_workspace", "this API key is held to another workspace");

/** A bound key has its own workspace's routes and the two listings that are narrowed to it. */
export async function requireKeyMay(pool: pg.Pool, method: string, path: string, key: KeyLimit | undefined): Promise<void> {
  requireWholeKey(key);
  const bound = key?.workspaceId;
  if (bound == null) return;
  if (method === "GET" && (path === "/team/v1/workspaces" || path === "/team/v1/inbox/summary")) return;
  const named = /^\/team\/v1\/workspaces\/([^/]+)(\/|$)/.exec(path)?.[1];
  if (named === bound) return;
  if (named !== undefined && (await pool.query("SELECT 1 FROM workspaces WHERE id = $1 AND slug = $2", [bound, named])).rowCount !== 0) return;
  throw outsideWorkspace();
}

/** A body that names a workspace to take from is held to the same one. */
export async function requireKeyNames(pool: pg.Pool, key: KeyLimit | undefined, named: unknown): Promise<void> {
  const bound = key?.workspaceId;
  if (bound == null || typeof named !== "string" || named === bound) return;
  if ((await pool.query("SELECT 1 FROM workspaces WHERE id = $1 AND slug = $2", [bound, named])).rowCount !== 0) return;
  throw outsideWorkspace();
}

export const within = <T extends { id: string }>(key: KeyLimit | undefined, listed: T[]): T[] => (key?.workspaceId == null ? listed : listed.filter((one) => one.id === key.workspaceId));
