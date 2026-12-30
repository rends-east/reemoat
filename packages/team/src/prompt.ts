import { readQuestion } from "@reemoat/protocol";
import type pg from "pg";
import { propertyLine } from "./properties.js";
import { repoLines, settingsOf } from "./gitrepos.js";
import { toldProject } from "./projects.js";
import { sightOf, taskCondition } from "./sight.js";
import { squadBlock } from "./squads.js";
import { isFinal, ownStatuses } from "./statuses.js";
import { CLOSED, runBlock } from "./stepprompt.js";
import { asTyped } from "./text.js";

/** The first message of a run, from what the claiming transaction reads. */

async function planLines(db: pg.PoolClient, plan: string[]): Promise<string[]> {
  if (plan.length === 0) return [];
  const { rows } = await db.query(
    "SELECT c.id, c.text, c.author_type, COALESCE(p.name, a.name, '') AS name FROM comments c " +
      "LEFT JOIN people p ON c.author_type = 'person' AND p.id = c.author_id LEFT JOIN agents a ON c.author_type = 'agent' AND a.id = c.author_id " +
      "WHERE c.id = ANY($1) AND NOT c.deleted ORDER BY c.ord",
    [plan],
  );
  return rows.map((row) => `[${row.id}] ${row.author_type === "system" ? "System" : row.name || row.author_type}:\n${row.author_type === "person" ? asTyped(row.text) : row.text}`);
}

/** One line for each question the agent still has open among these rows, which come newest first. */
export function stillOpen(rows: pg.QueryResultRow[], agentId: string): string {
  const open = rows.flatMap((row) => {
    const asked = readQuestion(row.question);
    return asked?.state === "open" && asked.agentId === agentId ? [{ id: row.id as string, title: [...(asked.items[0]?.title ?? "")].slice(0, 120).join("") }] : [];
  });
  return open
    .slice(0, 3)
    .map((one) => `Your question ${one.id} "${one.title}": still open; if it is settled by what they wrote, close it with team_ask_close, else leave it.`)
    .join("\n");
}

async function openLines(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const { rows } = await db.query(
    "SELECT id, question FROM comments WHERE author_type = 'agent' AND author_id = $1 AND question IS NOT NULL " +
      "AND top_id IN (SELECT top_id FROM comments WHERE id = ANY($2) AND author_type = 'person' AND NOT deleted) ORDER BY ord DESC",
    [row.agent_id, row.plan],
  );
  return stillOpen(rows, row.agent_id);
}

/** The files of the task and of its comments, the newest if there are very many. */
async function fileLines(db: pg.PoolClient, taskId: string): Promise<string[]> {
  const { rows } = await db.query("SELECT id, name, size FROM files WHERE task_id = $1 ORDER BY ord DESC LIMIT 100", [taskId]);
  return rows.reverse().map((row) => `- ${row.name} (${row.size} bytes, id ${row.id})`);
}

const WHY: Record<string, string> = {
  assign: "You were started because this task is assigned to you.",
  status: "You were started because this task was taken out of a parked status.",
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

/** The project of the work, as the machine's owner may tell it to their agent. */
export async function projectLines(db: pg.PoolClient, row: pg.QueryResultRow, work: "task" | "work"): Promise<string> {
  const project = await toldProject(db, row.workspace_id, row.project_id, [row.owner_id]);
  if (project === null) return "";
  return `This ${work} is of the project "${project.name}".${project.description === "" ? "" : `\nAbout the project:\n${project.description}`}`;
}

/** What a change of code needs: the task's code for the pull request's title, and where the code is. */
async function codeLines(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string[]> {
  const { prefix } = await settingsOf(db, row.workspace_id);
  // The machine tells those the claim carries.
  const repos = row.carries_repositories === true ? [] : await repoLines(db, row.workspace_id, row.project_id);
  const code = `If you open a pull request for this task, put ${prefix}-${row.number} in its title; otherwise do not mention it.`;
  return repos.length === 0 ? [code] : [code, ["Repositories of this work:", ...repos].join("\n")];
}

const CUT_OFF = new Set(["machine_lost", "daemon_shutdown", "delivery_timeout"]);

/** What a run that goes on with one cut off, or one that waited for the plan's limit, is warned of. */
export async function cutOffLine(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const from: string | null = row.retry_of ?? row.resume_from;
  const source = from === null || row.cut_off === true ? undefined : (await db.query("SELECT * FROM runs WHERE id = $1", [from])).rows[0];
  if (row.cut_off !== true && !(source !== undefined && (CUT_OFF.has(source.error_code) || row.limit_waits > source.limit_waits))) return "";
  return "Your earlier run was cut off before it finished. Look at what is already done (files, commits, comments, pull requests) before you repeat anything.";
}

export async function promptFor(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const comments = await planLines(db, row.plan);
  const task = [row.instructions, await projectLines(db, row, "task"), `Task #${row.number}: ${row.title}`, row.description, await propertyLine(db, row.workspace_id, row.task_id), ...(await codeLines(db, row))];
  if (comments.length > 0) task.push("Comments to answer, oldest first:", ...comments, await openLines(db, row));
  const files = await fileLines(db, row.task_id);
  if (files.length > 0) task.push(["Files on this task (team_file_get fetches one by its id):", ...files].join("\n"));
  task.push(WHY[row.cause] ?? "", await cutOffLine(db, row));
  if (row.cause === "child_done" || (row.cause === "retry" && row.first_cause === "child_done")) {
    const children = await childLines(db, row);
    if (children.length > 0) task.push(["Its subtasks:", ...children].join("\n"));
    const { instruction } = (await db.query("SELECT COALESCE(NULLIF(t.child_done_instruction, ''), w.child_done_instruction) AS instruction FROM tasks t JOIN workspaces w ON w.id = t.workspace_id WHERE t.id = $1", [row.task_id])).rows[0];
    if (instruction !== "") task.push(`Instruction for when subtasks are done:\n${instruction}`);
  }
  const squad = row.squad_role === "leader" || row.squad_role === "member" ? (row.squad_role as "leader" | "member") : null;
  const board = await runBlock(db, row);
  const closed = isFinal((await db.query("SELECT category FROM tasks WHERE id = $1", [row.task_id])).rows[0].category);
  if (squad !== null) {
    const own = (await db.query("SELECT 1 FROM tasks WHERE id = $1 AND squad_id = $2", [row.task_id, row.squad_id])).rowCount !== 0;
    task.push(await squadBlock(db, row.squad_id, row.agent_id, squad, own, true, board === null && !closed));
  }
  if (board !== null) task.push(board);
  else if (closed) task.push(CLOSED);
  const answers = row.trigger_id !== null && comments.length > 0;
  // A squad's run has its status line in the squad's part.
  const plain = squad === null && board === null && !closed;
  const status = answers
    ? `Reply with team_comment and replyTo ${row.trigger_id}.${plain ? " If you change the work, set in_progress with team_task_update when you start. When it is ready, FIRST write the result on the task with team_comment (what was done, what was checked, what is left; no story of the work), THEN set in_review." : ""}`
    : plain
      ? "Set the status with team_task_update: in_progress when you start the work. When it is ready for a person to look at, FIRST write the result on the task with team_comment (what was done, what was checked, what is left; no story of the work), THEN set in_review."
      : "";
  const own = board === null && !closed ? await ownStatuses(db, row.workspace_id) : [];
  const more = own.length === 0 ? "" : `This workspace also has these statuses (key: name, category): ${own.map((one) => `${one.key}: ${one.name}, ${one.category}`).join("; ")}.`;
  const guide = [
    "You work on a shared task board. Tools: team_read (the task and its comments), team_people (who can be mentioned), team_comment, team_task_update and team_task_create.",
    status,
    more,
    "Your final message is posted on the task if you have not commented yourself. Mention an agent only when you want it to start working.",
  ].filter((line) => line !== "");
  return [...task, guide.join("\n")].filter((part) => part !== "").join("\n\n");
}
