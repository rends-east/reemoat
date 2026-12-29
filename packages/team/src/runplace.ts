import type pg from "pg";
import { TEAM_CLAIM_REPOSITORIES_MAX, type TeamAgentMode, type TeamClaimedRepository } from "@reemoat/protocol";
import { claimRepositories, repoUrls } from "./gitrepos.js";
import { toldProject } from "./projects.js";

export interface RunPlace {
  /** Null for the task's own folder, which the machine makes. */
  cwd: string | null;
  mode: TeamAgentMode;
  /** Only for a machine that says `places`. */
  repositories: TeamClaimedRepository[];
}

/** Where a claimed run works: the project's folder on the machine, else the agent's own where no repository is named, else the task's. */
export async function runPlace(db: pg.PoolClient, row: pg.QueryResultRow): Promise<RunPlace> {
  const agent = { cwd: row.cwd as string | null, mode: row.mode as TeamAgentMode };
  if (row.chat_builder === true) return { cwd: null, mode: "in_place", repositories: [] };
  // A group's chat is spoken to by people outside the workspace.
  if (row.chat_group === true) return { ...agent, repositories: [] };
  const projectOf = row.project_id ?? row.lead_project ?? row.chat_project;
  const project = await toldProject(db, row.workspace_id, projectOf, [row.owner_id, row.started_by]);
  const repositories = row.takes_places === true ? (await claimRepositories(db, row.workspace_id, project?.id ?? null)).slice(0, TEAM_CLAIM_REPOSITORIES_MAX) : [];
  if (project !== null && row.squad_role !== "leader") {
    const found = (await db.query("SELECT path, mode FROM project_places WHERE project_id = $1 AND machine_id = $2", [project.id, row.machine_id])).rows[0];
    if (found !== undefined) return { cwd: found.path, mode: found.mode, repositories };
  }
  if (agent.cwd === null) return { ...agent, repositories };
  // An old machine does an agent's folder as it always did.
  const named = row.takes_places === true && (await repoUrls(db, row.workspace_id, project?.id ?? null, project !== null)).length > 0;
  return { ...agent, cwd: named ? null : agent.cwd, repositories };
}
