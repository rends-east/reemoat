import type pg from "pg";
import type { Actor } from "./actor.js";
import { requireProject } from "./edits.js";
import { mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { attach } from "./files.js";
import type { Tell } from "./members.js";
import { follow, hint, tell } from "./notify.js";
import { cutOffLine } from "./prompt.js";
import { badRequest, clean, Refusal } from "./refusal.js";
import { announceRun, queueRun, type Run } from "./runs.js";
import { need, sightOf } from "./sight.js";

/** A few words handed to an agent, which files the task itself. */

const TEXT_MAX = 100_000;

export interface Quick {
  text: string;
  projectId: string | null;
  fileIds: string[];
  taskId?: string;
}

export async function quickTask(feed: Feed, workspaceId: string, userId: string, agentId: string, wanted: Quick, notify: Tell["notify"]): Promise<{ run: Run }> {
  const text = clean(wanted.text).trim();
  if (text === "" || text.length > TEXT_MAX) throw badRequest("text is 1 to 100000 characters");
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    await requireProject(unit, sight, wanted.projectId);
    const may = await mayStart(unit.db, workspaceId, agentId, userId, wanted.projectId);
    if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
    const machine = (await unit.db.query("SELECT automations FROM machines WHERE id = $1", [may.agent.machineId])).rows[0];
    if (machine?.automations !== true) throw new Refusal(409, "machine_outdated", "that agent's machine has to be updated before it can file a task");
    const mine = await unit.db.query("SELECT 1 FROM files WHERE id = ANY($1) AND workspace_id = $2 AND by_type = 'person' AND by_id = $3 AND task_id IS NULL AND chat_id IS NULL AND NOT kept", [wanted.fileIds, workspaceId, userId]);
    if (mine.rowCount !== wanted.fileIds.length) throw new Refusal(409, "file_taken", "only your own files that are not attached elsewhere can be attached");
    const run = await queueRun(unit, workspaceId, null, may.agent, userId, notify, { cause: "quick", quick: { ...wanted, text } });
    await announceRun(unit, workspaceId, run);
    return { run };
  });
}

export async function quickPrompt(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const quick = row.quick as Quick;
  const files = await db.query("SELECT name, size FROM files WHERE id = ANY($1) ORDER BY ord", [quick.fileIds]);
  const listed = files.rows.map((file) => `- ${file.name} (${file.size} bytes)`);
  return [
    row.instructions,
    "A person asked for a task to be filed. Their words:",
    quick.text,
    listed.length === 0 ? "" : ["These files of theirs are attached to it once you have made it:", ...listed].join("\n"),
    "Make exactly one task with team_task_create: a short title, and a description that keeps what they said. Do not do the work itself. If you cannot, say why in your final message.",
    await cutOffLine(db, row),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** The first task a filing run makes is the one asked for: its asker's files go on it and they are told. */
export async function filed(unit: Unit, actor: Actor, taskId: string): Promise<void> {
  const run = actor.run;
  if (run === null || run.taskId !== null || run.chatId !== null || run.docId !== null) return;
  const { rows } = await unit.db.query("SELECT quick, started_by FROM runs WHERE id = $1 AND quick IS NOT NULL", [run.id]);
  const quick = rows[0]?.quick as Quick | undefined;
  if (quick === undefined || quick.taskId !== undefined) return;
  const asker = rows[0].started_by as string;
  await unit.db.query("UPDATE runs SET quick = $2 WHERE id = $1", [run.id, JSON.stringify({ ...quick, taskId })]);
  const task = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0];
  await attach(unit.db, run.workspaceId, { type: "person", id: asker }, quick.fileIds, taskId, null);
  await follow(unit, task, [asker], "creator");
  await tell(unit, task, [asker], { kind: "quick_task_done", actor: { type: "agent", id: run.agentId }, runId: run.id, always: true });
}

/** A filing run that ended with no task says so in its asker's inbox, in the agent's words or the error's. */
export async function quickEnded(unit: Unit, runId: string): Promise<void> {
  const run = (await unit.db.query("SELECT * FROM runs WHERE id = $1 AND quick IS NOT NULL", [runId])).rows[0];
  if (run === undefined || run.quick.taskId !== undefined || run.moved_to !== null) return;
  if ((await sightOf(unit.db, run.workspace_id, run.started_by)) === null) return;
  const words = clean(run.status === "succeeded" ? (run.text ?? "") : (run.error_message ?? "the run was stopped")).slice(0, 2_000);
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, agent_id, user_id, sort_at) VALUES ($1, $2, $2, $3, $4) ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
    [run.workspace_id, run.agent_id, run.started_by, now],
  );
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, agent_id, user_id, kind, level, actor_type, actor_id, at, run_id, details) VALUES ($1, $2, $2, $3, 'quick_task_failed', 'action_required', 'agent', $2, $4, $5, $6)",
    [run.workspace_id, run.agent_id, run.started_by, now, run.id, JSON.stringify({ title: run.quick.text.slice(0, 120), words, asked: run.quick.text.slice(0, 2_000) })],
  );
  await hint(unit, run.workspace_id, "inbox.changed", null, undefined, [run.started_by], undefined, undefined, run.agent_id);
}
