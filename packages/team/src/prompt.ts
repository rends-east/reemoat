import type pg from "pg";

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

export async function promptFor(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const comments = await planLines(db, row.plan);
  const task = [row.instructions, `Task #${row.number}: ${row.title}`, row.description];
  if (comments.length > 0) task.push("Comments to answer, oldest first:", ...comments);
  const guide = [
    "You work on a shared task board. Tools: team_read (the task and its comments), team_people (who can be mentioned), team_comment, team_task_update and team_task_create.",
    row.trigger_id === null || comments.length === 0
      ? "Set the status with team_task_update: in_progress when you start the work, in_review when a person should look at it."
      : `Reply with team_comment and replyTo ${row.trigger_id}. If you change the work, set in_progress when you start and in_review when it is ready, with team_task_update.`,
    "Your final message is posted on the task if you have not commented yourself. Mention an agent only when you want it to start working.",
  ];
  return [...task, guide.join("\n")].filter((part) => part !== "").join("\n\n");
}
