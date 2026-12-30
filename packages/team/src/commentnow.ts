import { stopRun } from "./chats.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { mentionedSkills } from "./mentions.js";
import { announceRun, runOf, stampStop } from "./runs.js";
import { sightOf } from "./sight.js";
import { asTyped } from "./text.js";

/** "Add to current run": the comment goes into the agent's running turn; where it cannot, that turn is stopped and the run waiting for it goes next. */
export async function sayComment(feed: Feed, workspaceId: string, taskId: string, commentId: string, agentIds: readonly string[], tell: Tell): Promise<void> {
  if (agentIds.length === 0) return;
  await feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    const comment = (await unit.db.query("SELECT c.text, c.author_type, c.author_id, c.run_id, p.name AS by FROM comments c LEFT JOIN people p ON c.author_type = 'person' AND p.id = c.author_id WHERE c.id = $1 AND c.task_id = $2", [commentId, taskId])).rows[0];
    if (comment === undefined) return;
    const writer: string | undefined = comment.author_type === "person" ? comment.author_id : (await unit.db.query("SELECT started_by FROM runs WHERE id = $1", [comment.run_id])).rows[0]?.started_by;
    const sight = writer === undefined ? null : await sightOf(unit.db, workspaceId, writer);
    if (sight === null) return;
    for (const agentId of agentIds) {
      // Only what this comment queued is passed on; a replay of the post finds nothing left.
      const waiting = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND $3 = ANY(plan) UNION SELECT 1 FROM held WHERE agent_id = $2 AND comment_id = $3", [taskId, agentId, commentId]);
      if (waiting.rowCount === 0) continue;
      const head = (await unit.db.query("SELECT * FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'running' AND NOT cancelling ORDER BY ord DESC LIMIT 1", [taskId, agentId])).rows[0];
      if (head === undefined) continue;
      // Another's turn takes words only from who may stop it; else the comment waits its turn.
      if (head.started_by !== writer && (await stampStop(unit.db, sight, [runOf(head)]))[0]?.canStop !== true) continue;
      const says = (await unit.db.query("SELECT says FROM machines WHERE id = $1", [head.machine_id])).rows[0]?.says === true;
      if (!says || tell.say === undefined || mentionedSkills(comment.text).length > 0) {
        await stopRun(unit, head, tell.cancel);
        continue;
      }
      const passed = await unit.db.query("INSERT INTO comment_says (comment_id, run_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [commentId, head.id]);
      if (passed.rowCount === 0) continue;
      const files = (await unit.db.query("SELECT id, name, size FROM files WHERE comment_id = $1 ORDER BY ord", [commentId])).rows;
      const listed = files.length === 0 ? "" : ["Files with this comment (team_file_get fetches one by its id):", ...files.map((file) => `- ${file.name} (${file.size} bytes, id ${file.id})`)].join("\n");
      const text = [`${comment.by ?? "Somebody"} commented on the task:\n${comment.author_type === "person" ? asTyped(comment.text) : comment.text}`, listed].filter((part) => part !== "").join("\n\n");
      unit.after(() => tell.say?.(head.machine_id, { type: "say", id: commentId, run: head.id, attempt: head.attempt, text }));
    }
  });
}

/** The machine's word on a comment passed into a turn; false where it was not a comment. */
export async function saidComment(unit: Unit, head: Record<string, any>, commentId: string, outcome: "delivered" | "refused" | "unsupported", tell: Tell): Promise<boolean> {
  const passed = await unit.db.query("DELETE FROM comment_says WHERE comment_id = $1 AND run_id = $2", [commentId, head.id]);
  if (passed.rowCount === 0) return false;
  if (outcome === "unsupported" && head.status === "running") await stopRun(unit, head, tell.cancel);
  if (outcome !== "delivered") {
    unit.after(() => tell.notify(head.machine_id));
    return true;
  }
  // On a closed task a person's words passed into the turn are what may let it take the status back.
  await unit.db.query(
    "UPDATE runs SET plan = array_append(plan, $2) WHERE id = $1 AND NOT $2 = ANY(plan) AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = runs.task_id AND t.category IN ('done', 'closed'))",
    [head.id, commentId],
  );
  // The agent has it: what waited only to say it goes.
  await unit.db.query("DELETE FROM held WHERE agent_id = $1 AND comment_id = $2", [head.agent_id, commentId]);
  const { rows } = await unit.db.query("SELECT id, plan FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND $3 = ANY(plan)", [head.task_id, head.agent_id, commentId]);
  for (const row of rows) {
    const plan = (row.plan as string[]).filter((id) => id !== commentId);
    const changed =
      plan.length === 0
        ? await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *", [row.id, Date.now()])
        : await unit.db.query("UPDATE runs SET plan = $2, trigger_id = $3 WHERE id = $1 RETURNING *", [row.id, plan, plan.at(-1)]);
    await announceRun(unit, changed.rows[0].workspace_id, runOf(changed.rows[0]));
  }
  return true;
}
