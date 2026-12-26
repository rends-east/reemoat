import type pg from "pg";
import { sightOf, taskCondition } from "./sight.js";

/** The first message of a run, from what the claiming transaction reads. */

async function planLines(db: pg.PoolClient, plan: string[]): Promise<string[]> {
  if (plan.length === 0) return [];
  const { rows } = await db.query(
    "SELECT c.id, c.text, c.author_type, COALESCE(p.name, a.name, '') AS name FROM comments c " +
      "LEFT JOIN people p ON c.author_type = 'person' AND p.id = c.author_id LEFT JOIN agents a ON c.author_type = 'agent' AND a.id = c.author_id " +
      "WHERE c.id = ANY($1) AND NOT c.deleted ORDER BY c.ord",
    [plan],
  );
  return rows.map((row) => `[${row.id}] ${row.author_type === "system" ? "System" : row.name || row.author_type}:\n${row.text}`);
}

/** The files of the task and of its comments, the newest if there are very many. */
async function fileLines(db: pg.PoolClient, taskId: string): Promise<string[]> {
  const { rows } = await db.query("SELECT id, name, size FROM files WHERE task_id = $1 ORDER BY ord DESC LIMIT 100", [taskId]);
  return rows.reverse().map((row) => `- ${row.name} (${row.size} bytes, id ${row.id})`);
}

const WHY: Record<string, string> = {
  assign: "You were started because this task is assigned to you.",
  status: "You were started because this task was taken out of the backlog.",
  comment: "You were started because a comment on this task called for you.",
  retry: "You were started to try an earlier run again.",
  blockers_done: "You were started because everything this task waited for is closed.",
  child_done: "You were started because subtasks of this task were closed.",
  autopilot: "You were started by an autopilot.",
  wakeup: "You were started by a wake-up on this task.",
};

/** The subtasks the machine's owner sees: nothing else is named to their agent. */
async function childLines(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string[]> {
  const sight = await sightOf(db, row.workspace_id, row.owner_id);
  if (sight === null) return [];
  const params: unknown[] = [row.task_id];
  const { rows } = await db.query(`SELECT t.number, t.title, t.status FROM tasks t WHERE t.parent_id = $1 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.stage, t.number`, params);
  return rows.map((one) => `- ${sight.prefix}-${one.number} ${one.title} (${one.status})`);
}

export async function promptFor(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const comments = await planLines(db, row.plan);
  const task = [row.instructions, `Task #${row.number}: ${row.title}`, row.description];
  if (comments.length > 0) task.push("Comments to answer, oldest first:", ...comments);
  const files = await fileLines(db, row.task_id);
  if (files.length > 0) task.push(["Files on this task (team_file_get fetches one by its id):", ...files].join("\n"));
  task.push(WHY[row.cause] ?? "");
  if (row.cause === "child_done") {
    const children = await childLines(db, row);
    if (children.length > 0) task.push(["Its subtasks:", ...children].join("\n"));
  }
  const guide = [
    "You work on a shared task board. Tools: team_read (the task and its comments), team_people (who can be mentioned), team_comment, team_task_update and team_task_create.",
    row.trigger_id === null || comments.length === 0
      ? "Set the status with team_task_update: in_progress when you start the work, in_review when a person should look at it."
      : `Reply with team_comment and replyTo ${row.trigger_id}. If you change the work, set in_progress when you start and in_review when it is ready, with team_task_update.`,
    "Your final message is posted on the task if you have not commented yourself. Mention an agent only when you want it to start working.",
  ];
  return [...task, guide.join("\n")].filter((part) => part !== "").join("\n\n");
}
