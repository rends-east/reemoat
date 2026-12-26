import type pg from "pg";
import { closedLines } from "./connects.js";
import type { Unit } from "./feed.js";

/** What goes of accounts and requests: rows alone, so whoever removes a person, a server or an agent needs no key. */

/** Who is to hear of an account: its person, or the workspace's owners and admins for the workspace's own. */
export async function accountAudience(db: pg.PoolClient, workspaceId: string, userId: string | null): Promise<string[]> {
  if (userId !== null) return [userId];
  return (await db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND role IN ('owner', 'admin')", [workspaceId])).rows.map((row) => row.user_id as string);
}

export async function accountChanged(unit: Unit, workspaceId: string, serverId: string, userId: string | null): Promise<void> {
  const users = await accountAudience(unit.db, workspaceId, userId);
  if (users.length > 0) await unit.emitTo(workspaceId, "account.changed", { serverId }, users, {});
}

/** Takes a request's notice out of every inbox it is in; a row with nothing else to show goes with it. */
export async function dropRequestNotices(unit: Unit, workspaceId: string, requestIds: string[]): Promise<void> {
  if (requestIds.length === 0) return;
  const gone = await unit.db.query(
    "DELETE FROM notices WHERE workspace_id = $1 AND kind = 'app_request' AND details->>'requestId' = ANY($2) RETURNING task_id, user_id",
    [workspaceId, requestIds],
  );
  const told = new Map<string, Set<string>>();
  for (const row of gone.rows) told.set(row.task_id, (told.get(row.task_id) ?? new Set()).add(row.user_id));
  for (const [agentId, users] of told) {
    await unit.db.query(
      "DELETE FROM inbox i WHERE i.task_id = $1 AND i.user_id = ANY($2) AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id)",
      [agentId, [...users]],
    );
    await unit.emitTo(workspaceId, "inbox.changed", { taskId: null, agentId }, [...users], {});
  }
}

/** `where` speaks of `app_requests`, with `$1` the workspace. */
export async function cancelRequests(unit: Unit, workspaceId: string, where: string, params: unknown[]): Promise<string[]> {
  const { rows } = await unit.db.query(`UPDATE app_requests SET state = 'cancelled' WHERE workspace_id = $1 AND state = 'pending' AND (${where}) RETURNING id`, [workspaceId, ...params]);
  const ids = rows.map((row) => row.id as string);
  await dropRequestNotices(unit, workspaceId, ids);
  return ids;
}

/** Keeps the sealed tokens of these accounts aside until their revocation has been tried; `where` has `$1` the workspace. */
export async function queueRevocations(unit: Unit, workspaceId: string, where: string, params: unknown[]): Promise<void> {
  const queued = await unit.db.query(
    `INSERT INTO app_revocations (workspace_id, account_id, sealed) SELECT workspace_id, id, sealed FROM app_accounts WHERE workspace_id = $1 AND sealed IS NOT NULL AND (${where})`,
    [workspaceId, ...params],
  );
  if (queued.rowCount !== 0) unit.due();
}

/** Of somebody who leaves or is made a guest. */
export async function dropPersonApps(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  await queueRevocations(unit, workspaceId, "user_id = $2", [userId]);
  await unit.db.query("DELETE FROM app_accounts WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  await unit.db.query("DELETE FROM app_account_agents g USING app_accounts c WHERE c.id = g.account_id AND c.workspace_id = $1 AND g.owner_id = $2", [workspaceId, userId]);
  await unit.db.query("DELETE FROM app_signins WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  await closedLines(unit, await cancelRequests(unit, workspaceId, "initiator = $2", [userId]), "cancelled");
}

/** Before a server goes, or comes to another address: nothing held for it may be sent there. */
export async function dropServerApps(unit: Unit, workspaceId: string, serverId: string): Promise<void> {
  await queueRevocations(unit, workspaceId, "server_id = $2", [serverId]);
  await unit.db.query("DELETE FROM app_signins WHERE workspace_id = $1 AND server_id = $2", [workspaceId, serverId]);
  await cancelRequests(unit, workspaceId, "server_id = $2", [serverId]);
}
