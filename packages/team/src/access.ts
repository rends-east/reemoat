export interface AccessTarget {
  type: "workspace" | "member";
  id?: string;
}

export type Access = { mode: "private" } | { mode: "public_to"; targets: AccessTarget[] };

export interface AgentReaders {
  ownerId: string;
  mode: string;
  targets: AccessTarget[];
  reach: readonly string[] | null;
}

export function readersColumns(agent: string): string {
  const uses = usesMachine("rw.user_id", `${agent}.machine_id`, `${agent}.workspace_id`);
  return (
    `${agent}.owner_id, ${agent}.access_mode, ${agent}.access_targets, ` +
    `CASE WHEN EXISTS (SELECT 1 FROM machines rm WHERE rm.id = ${agent}.machine_id AND rm.owner_id = ${agent}.owner_id) THEN NULL ELSE ` +
    `(SELECT COALESCE(json_agg(rw.user_id), '[]'::json) FROM members rw WHERE rw.workspace_id = ${agent}.workspace_id AND (rw.user_id = ${agent}.owner_id OR ${uses})) END AS reach`
  );
}

export function readersOf(row: Record<string, any>): AgentReaders {
  return { ownerId: row["owner_id"], mode: row["access_mode"], targets: row["access_targets"], reach: row["reach"] === null ? null : (row["reach"] ?? []) };
}

export function admits(agent: AgentReaders, userId: string): boolean {
  if (agent.reach !== null && !agent.reach.includes(userId)) return false;
  if (agent.ownerId === userId) return true;
  if (agent.mode !== "public_to") return false;
  return agent.targets.length === 0 || agent.targets.some((one) => one.type === "workspace" || one.id === userId);
}

export function usesMachine(user: string, machine: string, workspace: string): string {
  return (
    `EXISTS (SELECT 1 FROM machines um JOIN members uu ON uu.workspace_id = ${workspace} AND uu.user_id = ${user} AND uu.role <> 'guest' WHERE um.id = ${machine} AND (um.owner_id = ${user} OR EXISTS ` +
    `(SELECT 1 FROM machine_shares us JOIN members uo ON uo.workspace_id = us.workspace_id AND uo.user_id = um.owner_id AND uo.role <> 'guest' ` +
    `WHERE us.workspace_id = ${workspace} AND us.machine_id = um.id AND (us.mode = 'everyone' OR ${user} = ANY(us.user_ids)))))`
  );
}
