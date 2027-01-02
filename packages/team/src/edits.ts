import { freed } from "./limits.js";
import type pg from "pg";
import { authorOf, enterActor, type Actor } from "./actor.js";
import { follow, stateOf } from "./assign.js";
import { announceAutopilot } from "./autopilots.js";
import { taskSettled } from "./firings.js";
import { blocked, personActed, release, type Outcome } from "./dispatch.js";
import { boardOf, processOf, requireInProcess } from "./boards.js";
import { judge, type Judged } from "./handoff.js";
import { announceRun, needStop, runOf } from "./runs.js";
import type { Feed, Unit } from "./feed.js";
import { attach, discard } from "./files.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { progressed } from "./projects.js";
import { resolveProperties, setProperties } from "./properties.js";
import { forgetProject, actionsOf, autoArchive, changed, created, TOLD } from "./notify.js";
import { pullsChanged } from "./gitpulls.js";
import { filed } from "./quick.js";
import { endLead } from "./leadchat.js";
import { badRequest, notFound, newId, Refusal } from "./refusal.js";
import { need, seesProject, sightOf, taskCondition, type Sight, requireOpenProject } from "./sight.js";
import { blockersDone, childDone, childrenState, dropStarts, type Mover } from "./starts.js";
import type { Store } from "./store.js";
import { emitTask, heldTask, loadTask, sameMembers, viewedTask, type Task } from "./tasks.js";
import { applyEdits, longText, TEXT_MAX, type TextEdit } from "./text.js";
import { announceTask, projectOf } from "./thread.js";
import { isFinal, requireStatus } from "./statuses.js";
import { around, linksOf, requireNoCircle, waitingOf, type Links } from "./ties.js";
import { dropProjectViews } from "./views.js";

export const PEOPLE_MAX = 10;

export interface TaskChange {
  title?: string;
  description?: string;
  descriptionEdits?: TextEdit[];
  textRevision?: number;
  status?: string;
  priority?: string;
  agentId?: string | null;
  personIds?: string[];
  squadId?: string | null;
  projectId?: string | null;
  parentId?: string | null;
  stage?: number | null;
  blockedBy?: string[];
  labelIds?: string[];
  properties?: Record<string, unknown>;
  startOn?: string | null;
  dueOn?: string | null;
  duplicateOf?: string;
  prAutoCompleteDisabled?: boolean;
  enterStep?: boolean;
  stopPrevious?: boolean;
}

export type NewTask = TaskChange & { title: string; description: string; status: string; fileIds?: string[]; fromCommentId?: string; allowDuplicate?: boolean };

export type Written = Task & { outcome: Outcome | null };

async function sees(unit: Unit, sight: Sight, projectId: string | null): Promise<boolean> {
  if (projectId === null) return sight.role !== "guest";
  const project = (await unit.db.query("SELECT id, access FROM projects WHERE id = $1", [projectId])).rows[0];
  return seesProject(sight, { id: project.id, access: project.access });
}

async function requireAgent(unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<void> {
  const row = (
    await unit.db.query("SELECT a.archived, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, sight.workspaceId])
  ).rows[0];
  if (row === undefined) throw notFound();
  if (row.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
  if (projectId === null) return;
  const owner = await sightOf(unit.db, sight.workspaceId, row.owner_id);
  if (owner === null || !(await sees(unit, owner, projectId))) throw new Refusal(403, "agent_cannot_see_project", "that agent's owner does not see this project");
}

async function requireSquad(unit: Unit, sight: Sight, squadId: string): Promise<string> {
  const row = (await unit.db.query("SELECT leader_id, archived_at FROM squads WHERE id = $1 AND workspace_id = $2", [squadId, sight.workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  if (row.archived_at !== null) throw new Refusal(409, "squad_archived", "that squad is archived");
  return row.leader_id;
}

async function requirePerson(unit: Unit, sight: Sight, personId: string, projectId: string | null): Promise<void> {
  const person = await sightOf(unit.db, sight.workspaceId, personId);
  if (person === null) throw notFound();
  if (await sees(unit, person, projectId)) return;
  const name = (await unit.db.query("SELECT name FROM people WHERE id = $1", [personId])).rows[0]?.name || "that person";
  throw new Refusal(409, "person_cannot_see_project", `${name} does not see this task's project`, { userId: personId });
}

const listOf = (id: string | null): string[] => (id === null ? [] : [id]);

const peopleData = (from: string[], to: string[]): Record<string, unknown> => ({ from: from[0] ?? null, to: to[0] ?? null, ...(from.length > 1 || to.length > 1 ? { fromIds: from, toIds: to } : {}) });

async function block(unit: Unit, sight: Sight, taskId: string, wanted: string[]): Promise<{ from: string[]; to: string[] }> {
  const held = await unit.db.query("SELECT b.blocker_id, t.project_id FROM task_blockers b JOIN tasks t ON t.id = b.blocker_id WHERE b.task_id = $1 ORDER BY b.ord", [taskId]);
  const from = held.rows.map((row) => row.blocker_id as string);
  const hidden: string[] = [];
  for (const row of held.rows) if (!(await sees(unit, sight, row.project_id))) hidden.push(row.blocker_id);
  for (const id of wanted) if (!from.includes(id) || hidden.includes(id)) await heldTask(unit.db, sight, id);
  const to = [...new Set([...wanted, ...hidden])];
  if (to.includes(taskId)) throw new Refusal(400, "task_cycle", "that would make tasks wait on or contain themselves");
  await unit.db.query("DELETE FROM task_blockers WHERE task_id = $1 AND NOT blocker_id = ANY($2)", [taskId, to]);
  for (const id of to) {
    await unit.db.query("INSERT INTO task_blockers (workspace_id, task_id, blocker_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [sight.workspaceId, taskId, id]);
  }
  const after = await unit.db.query("SELECT blocker_id FROM task_blockers WHERE task_id = $1 ORDER BY ord", [taskId]);
  return { from, to: after.rows.map((row) => row.blocker_id as string) };
}

async function labelled(unit: Unit, workspaceId: string, taskId: string, ids: string[]): Promise<{ from: string[]; to: string[] }> {
  if ((await unit.db.query("SELECT 1 FROM labels WHERE workspace_id = $1 AND id = ANY($2)", [workspaceId, ids])).rowCount !== ids.length) throw notFound();
  const from = (await unit.db.query("SELECT label_id FROM task_labels WHERE task_id = $1 ORDER BY label_id", [taskId])).rows.map((row) => row.label_id as string);
  await unit.db.query("DELETE FROM task_labels WHERE task_id = $1 AND NOT label_id = ANY($2)", [taskId, ids]);
  for (const id of ids) await unit.db.query("INSERT INTO task_labels (workspace_id, task_id, label_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [workspaceId, taskId, id]);
  return { from, to: [...ids].sort() };
}

export async function topOf(db: pg.PoolClient, workspaceId: string, status: string, except: string): Promise<number> {
  const { rows } = await db.query("SELECT min(position) AS low FROM tasks WHERE workspace_id = $1 AND status = $2 AND id <> $3", [workspaceId, status, except]);
  return rows[0].low === null ? 0 : rows[0].low - 1;
}

async function watch(unit: Unit, taskId: string, newParent: string | null): Promise<Map<string, Links>> {
  return linksOf(unit.db, await around(unit.db, taskId, newParent));
}

async function ripple(unit: Unit, workspaceId: string, before: Map<string, Links>, taskId: string, mover: Mover, start: boolean, tell: Tell): Promise<void> {
  const others = [...before.keys()].filter((id) => id !== taskId);
  const there = (await unit.db.query("SELECT id FROM tasks WHERE id = ANY($1) ORDER BY number", [others])).rows.map((row) => row.id as string);
  const after = await linksOf(unit.db, there);
  for (const id of there) {
    const [was, is] = [before.get(id) as Links, after.get(id) as Links];
    if (JSON.stringify(was) === JSON.stringify(is)) continue;
    if (start && waitingOf(was) && !waitingOf(is)) await blockersDone(unit, workspaceId, id, mover, tell);
    await emitTask(unit, workspaceId, "task.changed", await loadTask(unit.db, id));
  }
}

export async function createTask(feed: Feed, workspaceId: string, actor: Actor, wanted: NewTask, start: boolean, tell: Tell, key: string | null = null): Promise<Written & { replayed?: true }> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const fresh = async (): Promise<Written> => {
      if (wanted.allowDuplicate !== true) await requireNoDuplicate(unit, sight, actor, wanted);
      const made = await createTaskIn(unit, sight, actor, wanted, start, tell);
      if (actor.run !== null) await filed(unit, actor, made.id);
      return made;
    };
    if (key === null) return fresh();
    need(sight, "owner", "admin", "member");
    const who = authorOf(actor);
    const author = `${who.type}:${who.id}`;
    const held = (await unit.db.query("SELECT task_id FROM task_keys WHERE workspace_id = $1 AND author = $2 AND key = $3", [sight.workspaceId, author, key])).rows[0];
    if (held !== undefined) {
      await heldTask(unit.db, sight, held.task_id);
      return { ...(await viewedTask(unit.db, sight, held.task_id)), outcome: null, replayed: true as const };
    }
    const made = await fresh();
    await unit.db.query("INSERT INTO task_keys (workspace_id, author, key, task_id) VALUES ($1, $2, $3, $4)", [sight.workspaceId, author, key, made.id]);
    return made;
  });
}

async function requireNoDuplicate(unit: Unit, sight: Sight, actor: Actor, wanted: NewTask): Promise<void> {
  need(sight, "owner", "admin", "member");
  const parentId = wanted.parentId ?? null;
  const parent = parentId === null ? null : await heldTask(unit.db, sight, parentId);
  const projectId = wanted.projectId === undefined ? await inheritedProject(unit, actor, parent) : wanted.projectId;
  const who = authorOf(actor);
  const folded = (of: string): string => `lower(btrim(regexp_replace(${of}, '\\s+', ' ', 'g')))`;
  const { rows } = await unit.db.query(
    `SELECT t.id, t.number, t.title, t.project_id FROM tasks t WHERE t.workspace_id = $1 AND ${folded("t.title")} = ${folded("$2::text")} AND t.project_id IS NOT DISTINCT FROM $3 ` +
      "AND t.parent_id IS NOT DISTINCT FROM $4 AND t.category NOT IN ('done', 'closed') " +
      "AND EXISTS (SELECT 1 FROM history h WHERE h.task_id = t.id AND h.kind = 'created' AND h.actor_type = $5 AND h.actor_id = $6) ORDER BY t.number LIMIT 1",
    [sight.workspaceId, wanted.title, projectId, parentId, who.type, who.id],
  );
  const found = rows[0];
  if (found === undefined) return;
  const again = "send allowDuplicate to make another";
  if (!(await sees(unit, sight, found.project_id))) throw new Refusal(409, "active_duplicate", `an open task of this title stands: ${again}`);
  const key = `${sight.prefix}-${found.number}`;
  throw new Refusal(409, "active_duplicate", `an open task of this title stands, ${key} "${found.title}": ${again}`, { task: { id: found.id, key, title: found.title } });
}

async function inheritedProject(unit: Unit, actor: Actor, parent: pg.QueryResultRow | null): Promise<string | null> {
  if (parent !== null) return parent.project_id as string | null;
  if (actor.run === null) return null;
  if (actor.run.taskId !== null) return projectOf(unit.db, actor.run.taskId);
  return (await unit.db.query("SELECT quick->>'projectId' AS p FROM runs WHERE id = $1", [actor.run.id])).rows[0]?.p ?? null;
}

export async function createTaskIn(
  unit: Unit,
  sight: Sight,
  actor: Actor,
  wanted: NewTask,
  start: boolean,
  tell: Tell,
  by?: { author: ReturnType<typeof authorOf>; runFor: string },
): Promise<Written> {
  const workspaceId = sight.workspaceId;
  const author = by?.author ?? authorOf(actor);
  need(sight, "owner", "admin", "member");
  const parentId = wanted.parentId ?? null;
  const parent = parentId === null ? null : await heldTask(unit.db, sight, parentId);
  const projectId = wanted.projectId === undefined ? await inheritedProject(unit, actor, parent) : wanted.projectId;
  await requireOpenProject(unit.db, sight, projectId);
  await requireStatus(unit.db, workspaceId, wanted.status);
  await requireInProcess(unit.db, workspaceId, projectId, wanted.status);
  const named = wanted.agentId != null || wanted.squadId != null || (wanted.personIds?.length ?? 0) > 0;
  const judged = named ? null : await judge(unit.db, workspaceId, projectId, wanted.status, actor.userId);
  const handoff = judged !== null && !("skipped" in judged) ? judged : null;
  const squadId = handoff !== null ? handoff.squadId : (wanted.squadId ?? null);
  const agentId = handoff !== null ? handoff.agentId : squadId === null ? (wanted.agentId ?? null) : await requireSquad(unit, sight, squadId);
  const personIds = handoff !== null ? listOf(handoff.personId) : (wanted.personIds ?? []);
  if (handoff === null && agentId !== null) await requireAgent(unit, sight, agentId, projectId);
  if (handoff === null) for (const person of personIds) await requirePerson(unit, sight, person, projectId);
  const stage = parentId === null ? null : (wanted.stage ?? null);
  const number = (await unit.db.query("UPDATE workspaces SET task_seq = task_seq + 1 WHERE id = $1 RETURNING task_seq", [workspaceId])).rows[0].task_seq;
  const id = newId("t");
  const watched = parentId === null ? null : await watch(unit, id, parentId);
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO tasks (id, workspace_id, number, title, description, status, agent_id, project_id, created_by, created_at, updated_at, priority, person_id, parent_id, stage, start_on, due_on, position, squad_id, person_ids) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)",
    [
      id,
      workspaceId,
      number,
      wanted.title,
      wanted.description,
      wanted.status,
      agentId,
      projectId,
      actor.userId,
      now,
      wanted.priority ?? "none",
      personIds[0] ?? null,
      parentId,
      stage,
      wanted.startOn ?? null,
      wanted.dueOn ?? null,
      await topOf(unit.db, workspaceId, wanted.status, id),
      squadId,
      personIds,
    ],
  );
  if (wanted.blockedBy !== undefined) await block(unit, sight, id, wanted.blockedBy);
  if (wanted.labelIds !== undefined) await labelled(unit, workspaceId, id, wanted.labelIds);
  if (wanted.properties !== undefined) await setProperties(unit, workspaceId, id, wanted.properties);
  if (wanted.prAutoCompleteDisabled === true) await unit.db.query("UPDATE tasks SET pr_auto_complete_disabled = true WHERE id = $1", [id]);
  if (parentId !== null || wanted.blockedBy !== undefined) await requireNoCircle(unit.db, id);
  if (wanted.fromCommentId !== undefined) await unit.db.query("UPDATE tasks SET from_comment = $2 WHERE id = $1", [id, wanted.fromCommentId]);
  await attach(unit.db, workspaceId, author, wanted.fileIds ?? [], id, null);
  await emitTask(unit, workspaceId, "task.created", await loadTask(unit.db, id));
  await record(unit, workspaceId, id, author, "created");
  if (judged !== null) await recordStep(unit, workspaceId, id, author, wanted.status, judged);
  progressed(unit, workspaceId, projectId);
  const made = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [id])).rows[0];
  await created(unit, made, author, by?.runFor ?? (actor.run === null ? null : actor.userId));
  const mover = { userId: actor.userId, byRun: actor.run?.id ?? null };
  const row = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [id])).rows[0];
  const outcome = (await follow(unit, workspaceId, null, row, mover, start, tell, handoff)) ?? (start ? skipped(judged) : null);
  if (watched !== null) await ripple(unit, workspaceId, watched, id, mover, start, tell);
  if (outcome?.status === "queued") await announceTask(unit, workspaceId, id);
  return { ...(await viewedTask(unit.db, sight, id)), outcome };
}

const skipped = (judged: Judged): Outcome | null => (judged !== null && "skipped" in judged && judged.agent !== undefined ? blocked(judged.agent.id, judged.agent.reason) : null);

async function recordStep(unit: Unit, workspaceId: string, taskId: string, who: ReturnType<typeof authorOf> | { type: "system"; id: string }, status: string, judged: NonNullable<Judged>): Promise<void> {
  if ("skipped" in judged) return record(unit, workspaceId, taskId, who, "step_skipped", { status, reason: judged.skipped });
  await record(unit, workspaceId, taskId, who, "step_handoff", { status, handler: { type: judged.type, id: judged.id } });
}

async function requireSameStep(unit: Unit, runId: string, task: pg.QueryResultRow): Promise<void> {
  const run = (await unit.db.query("SELECT step, squad_role FROM runs WHERE id = $1", [runId])).rows[0];
  if (run === undefined || run.step === null || run.step === task.status || run.squad_role === "leader") return;
  if ((await boardOf(unit.db, task.workspace_id, task.project_id)) === null) return;
  const last = (await unit.db.query("SELECT actor_type, actor_id FROM history WHERE task_id = $1 AND kind = 'status' ORDER BY ord DESC LIMIT 1", [task.id])).rows[0];
  const by = last === undefined ? null : { type: last.actor_type, id: last.actor_id };
  throw new Refusal(409, "step_moved", "the task has moved on since this run was started", { step: run.step, status: task.status, by });
}

async function requireMayReopen(unit: Unit, runId: string, task: pg.QueryResultRow): Promise<void> {
  const run = (await unit.db.query("SELECT queued_at, plan FROM runs WHERE id = $1", [runId])).rows[0];
  const closed = Number(task.closed_at ?? 0);
  if (run === undefined || Number(run.queued_at) > closed) return;
  const told = await unit.db.query("SELECT 1 FROM comments WHERE id = ANY($1) AND author_type = 'person' AND NOT deleted AND created_at > $2 LIMIT 1", [run.plan, closed]);
  if (told.rowCount !== 0) return;
  const last = (await unit.db.query("SELECT data FROM history WHERE task_id = $1 AND kind = 'status' ORDER BY ord DESC LIMIT 1", [task.id])).rows[0];
  if (last?.data.runId === runId) return;
  const message = "this task was closed after you were started: leave its status as it is and answer with team_comment; a person who wants it open again will say so";
  throw new Refusal(409, "task_closed", message);
}

async function requireResult(unit: Unit, runId: string, task: pg.QueryResultRow): Promise<void> {
  const run = (await unit.db.query("SELECT silent, squad_id, step FROM runs WHERE id = $1", [runId])).rows[0];
  if (run === undefined || run.silent || run.squad_id !== null) return;
  const board = await boardOf(unit.db, task.workspace_id, task.project_id);
  if (board !== null && board.steps.some((step) => step.status === run.step && step.handler.type !== "none")) return;
  const wrote = await unit.db.query("SELECT 1 FROM comments WHERE run_id = $1 AND task_id = $2 AND author_type = 'agent' AND kind <> 'progress_update' AND NOT deleted LIMIT 1", [runId, task.id]);
  if (wrote.rowCount === 0) throw new Refusal(409, "comment_first", "write the result with team_comment first, then set in_review");
}

async function repin(unit: Unit, workspaceId: string, taskId: string, status: string, agentId: string | null, actor: Actor): Promise<void> {
  const { rows } = await unit.db.query(
    "UPDATE runs SET step = $2 WHERE task_id = $1 AND (id = $4 OR (agent_id = $3 AND status = 'queued' AND thread IS NULL)) RETURNING *",
    [taskId, status, agentId, actor.run?.id ?? null],
  );
  for (const run of rows) await announceRun(unit, workspaceId, runOf(run));
}

async function stopRuns(unit: Unit, sight: Sight, before: pg.QueryResultRow, tell: Tell): Promise<void> {
  if (before.agent_id === null) return;
  const { rows } = await unit.db.query(
    "SELECT * FROM runs WHERE task_id = $1 AND (agent_id = $2 OR squad_id = $3) AND status IN ('queued', 'claimed', 'waiting_folder', 'running') AND NOT cancelling ORDER BY ord",
    [before.id, before.agent_id, before.squad_id],
  );
  await needStop(unit.db, sight, rows);
  const workspaceId = sight.workspaceId;
  for (const run of rows) {
    const queued = run.status === "queued";
    const changed = await unit.db.query(
      queued ? "UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
      [run.id, Date.now()],
    );
    await announceRun(unit, workspaceId, runOf(changed.rows[0]));
    if (!queued) unit.after(() => tell.cancel(run.machine_id, run.id));
  }
  for (const run of rows) await release(unit, workspaceId, run.id, tell);
}

async function apply(
  unit: Unit,
  sight: Sight,
  actor: Actor,
  before: pg.QueryResultRow,
  change: TaskChange,
  position: number | null,
  start: boolean,
  tell: Tell,
  noted?: { changes: number },
  system?: { status: Record<string, unknown> },
): Promise<Written> {
  const workspaceId = sight.workspaceId;
  const taskId = before.id as string;
  const or = <T>(value: T | undefined, otherwise: T): T => (value === undefined ? otherwise : value);
  const title = change.title ?? before.title;
  const wanted =
    change.descriptionEdits === undefined
      ? change.description
      : applyEdits(
          before.description,
          change.descriptionEdits,
          8 * TEXT_MAX,
          (failure) => new Refusal(409, "description_edit_failed", "an edit does not fit the task's description", { failure }),
          () => new Refusal(413, "field_too_long", `description is at most ${TEXT_MAX} characters`),
        );
  const description = wanted === undefined ? before.description : longText(wanted, "description", before.description);
  if (change.textRevision !== undefined && change.textRevision !== before.text_revision && (title !== before.title || description !== before.description)) {
    throw new Refusal(409, "text_conflict", "the title or the description has changed since it was read", { title: before.title, description: before.description, textRevision: before.text_revision });
  }
  const duplicate = change.duplicateOf;
  if (duplicate !== undefined) await requireOriginal(unit, sight, taskId, duplicate);
  const status = duplicate !== undefined ? "cancelled" : (change.status ?? before.status);
  const category: string = status === before.status ? before.category : (await requireStatus(unit.db, workspaceId, status)).category;
  const original: string | null = duplicate ?? (category === "closed" ? before.duplicate_of : null);
  const projectId = or(change.projectId, before.project_id);
  const moved = projectId !== before.project_id;
  if (moved) await requireOpenProject(unit.db, sight, projectId);
  if (system === undefined && (status !== before.status || moved)) await requireInProcess(unit.db, workspaceId, projectId, status);
  if (actor.run !== null && actor.run.taskId === taskId && status !== before.status) {
    if (isFinal(before.category)) await requireMayReopen(unit, actor.run.id, before);
    await requireSameStep(unit, actor.run.id, before);
    if (status === "in_review") await requireResult(unit, actor.run.id, before);
  }
  const named = change.agentId !== undefined || change.squadId !== undefined || change.personIds !== undefined;
  const entering = system === undefined && !named && (change.enterStep === true || status !== before.status);
  const judged = entering ? await judge(unit.db, workspaceId, projectId, status, actor.userId) : null;
  const handoff = judged !== null && !("skipped" in judged) ? judged : null;
  const priority = change.priority ?? before.priority;
  const held = before.person_ids as string[];
  const peopled = (change.personIds?.length ?? 0) > 0;
  const kept: string | null = change.squadId !== undefined ? change.squadId : change.agentId === undefined && !peopled ? before.squad_id : null;
  const squadId = handoff !== null ? handoff.squadId : kept;
  const newSquad = squadId !== null && squadId !== before.squad_id;
  const unsquadded = change.squadId === null && before.squad_id !== null && change.agentId === undefined;
  const agentId: string | null = handoff !== null
    ? handoff.agentId
    : newSquad
    ? await requireSquad(unit, sight, squadId)
    : squadId !== null
      ? before.agent_id
      : change.agentId === undefined
        ? !peopled && !unsquadded
          ? before.agent_id
          : null
        : change.agentId;
  const taken = handoff !== null ? listOf(handoff.personId) : (change.personIds ?? (change.agentId == null && change.squadId == null ? held : []));
  const personIds = sameMembers(taken, held) ? held : taken;
  const personId = personIds[0] ?? null;
  const parentId = or(change.parentId, before.parent_id);
  const stage = parentId === null ? null : or(change.stage, before.stage);
  const startOn = or(change.startOn, before.start_on);
  const dueOn = or(change.dueOn, before.due_on);
  if (handoff === null && (agentId !== before.agent_id || newSquad) && agentId !== null) await requireAgent(unit, sight, agentId, projectId);
  if (handoff === null) for (const person of personIds) if (moved || !held.includes(person)) await requirePerson(unit, sight, person, projectId);
  if (parentId !== null && parentId !== before.parent_id) await heldTask(unit.db, sight, parentId);
  if (parentId === taskId) throw new Refusal(400, "task_cycle", "that would make tasks wait on or contain themselves");

  const watched = await watch(unit, taskId, parentId);
  const parents = [...new Set([before.parent_id, parentId].filter((id): id is string => id !== null))];
  const stageUnder = (id: string): number | null => (id === before.parent_id ? before.stage : stage);
  const done = new Map<string, { stage: boolean; all: boolean }>();
  for (const id of parents) done.set(id, await childrenState(unit.db, id, stageUnder(id)));

  const place = position ?? (status === before.status ? before.position : await topOf(unit.db, workspaceId, status, taskId));
  await unit.db.query(
    "UPDATE tasks SET title = $2, description = $3, status = $4, priority = $5, agent_id = $6, person_id = $7, project_id = $8, parent_id = $9, stage = $10, start_on = $11, due_on = $12, position = $13, duplicate_of = $14, squad_id = $15, person_ids = $17, sub_position = CASE WHEN parent_id IS DISTINCT FROM $9 THEN NULL ELSE sub_position END, closed_at = COALESCE($16, closed_at), text_revision = text_revision + (title IS DISTINCT FROM $2 OR description IS DISTINCT FROM $3)::int WHERE id = $1",
    [taskId, title, description, status, priority, agentId, personId, projectId, parentId, stage, startOn, dueOn, place, original, squadId, isFinal(category) && !isFinal(before.category) ? Date.now() : null, personIds],
  );
  const blockers = change.blockedBy === undefined ? null : await block(unit, sight, taskId, change.blockedBy);
  const labels = change.labelIds === undefined ? null : await labelled(unit, workspaceId, taskId, change.labelIds);
  const properties = change.properties === undefined ? [] : await setProperties(unit, workspaceId, taskId, change.properties);
  if (parentId !== before.parent_id || stage !== before.stage || blockers !== null) await requireNoCircle(unit.db, taskId);

  const who = system === undefined ? authorOf(actor) : { type: "system" as const, id: "system" };
  let changes = 0;
  const said = async (differs: boolean, kind: string, data: Record<string, unknown> = {}): Promise<void> => {
    if (!differs) return;
    changes += 1;
    await record(unit, workspaceId, taskId, who, kind, data);
  };
  const differ = (set: { from: string[]; to: string[] } | null): boolean => set !== null && [...set.from].sort().join() !== [...set.to].sort().join();
  await said(title !== before.title, "title", { from: before.title, to: title });
  await said(description !== before.description, "description");
  const closedBy = actor.run !== null && isFinal(category) ? { runId: actor.run.id } : {};
  await said(status !== before.status, "status", { from: before.status, to: status, ...closedBy, ...system?.status });
  await said(priority !== before.priority, "priority", { from: before.priority, to: priority });
  await said(agentId !== before.agent_id, "agent", { from: before.agent_id, to: agentId });
  await said(squadId !== before.squad_id, "squad", { from: before.squad_id, to: squadId });
  await said(!sameMembers(personIds, held), "person", peopleData(held, personIds));
  await said(moved, "project", { from: before.project_id, to: projectId });
  await said(parentId !== before.parent_id, "parent", { from: before.parent_id, to: parentId });
  await said(stage !== before.stage, "stage", { from: before.stage, to: stage });
  await said(differ(blockers), "blockers", { ...blockers });
  await said(differ(labels), "labels", { ...labels });
  for (const one of properties) await said(true, "property", { ...one });
  await said(original !== before.duplicate_of, "duplicate", { from: before.duplicate_of, to: original });
  await said(startOn !== before.start_on || dueOn !== before.due_on, "dates", { from: { startOn: before.start_on, dueOn: before.due_on }, to: { startOn, dueOn } });
  const unwanted = change.prAutoCompleteDisabled !== undefined && change.prAutoCompleteDisabled !== before.pr_auto_complete_disabled;
  if (unwanted) {
    await unit.db.query("UPDATE tasks SET pr_auto_complete_disabled = $2 WHERE id = $1", [taskId, change.prAutoCompleteDisabled]);
    pullsChanged(unit, workspaceId, taskId);
  }
  await said(unwanted, "pr_auto_complete_changed", { disabled: change.prAutoCompleteDisabled });
  if (judged !== null) {
    changes += 1;
    await recordStep(unit, workspaceId, taskId, who, status, judged);
  }
  if (status !== before.status) await repin(unit, workspaceId, taskId, status, agentId, actor);
  if (change.stopPrevious === true && actor.run === null) await stopRuns(unit, sight, before, tell);
  if (status !== before.status) {
    if (category === "closed") await taskSettled(unit, taskId, "failed", "task_cancelled");
    else if (actor.run === null && (status === "in_review" || category === "done")) await taskSettled(unit, taskId, "completed");
  }

  if (noted !== undefined) noted.changes = changes;
  if (status !== before.status || moved) {
    progressed(unit, workspaceId, before.project_id);
    progressed(unit, workspaceId, projectId);
  }
  if (changes === 0) {
    if (place !== before.position) await announceTask(unit, workspaceId, taskId);
    return { ...(await viewedTask(unit.db, sight, taskId)), outcome: null };
  }
  await unit.db.query("UPDATE tasks SET updated_at = $2 WHERE id = $1", [taskId, Date.now()]);
  if (system === undefined && actor.run === null && (status !== before.status || agentId !== before.agent_id || squadId !== before.squad_id || handoff !== null)) await personActed(unit.db, taskId);
  const mover = { userId: actor.userId, byRun: actor.run?.id ?? null };
  const after = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0];
  const followed = await follow(unit, workspaceId, stateOf(before), after, mover, system === undefined && start, tell, handoff);
  const outcome = followed ?? (system === undefined && start ? skipped(judged) : null);
  const closing = isFinal(category) && !isFinal(before.category);
  if (closing) await dropStarts(unit, workspaceId, taskId, who);
  await changed(unit, before, after, who);
  if (system === undefined && actor.run === null) {
    const started = outcome?.status === "queued" || outcome?.status === "coalesced";
    await autoArchive(unit, after, actor.userId, actionsOf(before, after, differ(labels), started));
  }
  const freed = waitingOf(watched.get(taskId) as Links) && !waitingOf((await linksOf(unit.db, [taskId])).get(taskId) as Links);
  if (system === undefined && start && followed === null && freed) await blockersDone(unit, workspaceId, taskId, mover, tell);
  await ripple(unit, workspaceId, watched, taskId, mover, start, tell);
  for (const id of parents) {
    const left = id === before.parent_id && (closing || parentId !== before.parent_id || stage !== before.stage);
    if (!start || !(left || (closing && id === parentId))) continue;
    const then = done.get(id) as { stage: boolean; all: boolean };
    const now = await childrenState(unit.db, id, stageUnder(id));
    if ((now.stage && !then.stage) || (now.all && !then.all)) await childDone(unit, workspaceId, id, mover, tell);
  }
  await emitTask(unit, workspaceId, "task.changed", await loadTask(unit.db, taskId), moved ? before.project_id : undefined);
  return { ...(await viewedTask(unit.db, sight, taskId)), outcome };
}

export async function changeTask(feed: Feed, workspaceId: string, actor: Actor, taskId: string, change: TaskChange, start: boolean, tell: Tell): Promise<Written> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    return apply(unit, sight, actor, await heldTask(unit.db, sight, taskId), change, null, start, tell);
  });
}

export async function moveByPulls(unit: Unit, workspaceId: string, taskId: string, status: string, numbers: number[], tell: Tell): Promise<void> {
  const before = (await unit.db.query("SELECT * FROM tasks WHERE id = $1 AND workspace_id = $2", [taskId, workspaceId])).rows[0];
  if (before === undefined) return;
  const { prefix } = (await unit.db.query("SELECT prefix FROM workspaces WHERE id = $1", [workspaceId])).rows[0];
  const sight: Sight = { workspaceId, userId: before.created_by, role: "owner", prefix, listed: new Set() };
  const actor: Actor = { userId: before.created_by, run: null };
  const skipped = await processOf(unit.db, workspaceId, before.project_id);
  if (status !== before.status && !skipped.steps.some((step) => step.status === status)) {
    await record(unit, workspaceId, taskId, { type: "system", id: "system" }, "move_skipped", { status, source: "pr_automation", pulls: numbers });
    return;
  }
  await apply(unit, sight, actor, before, { status }, null, true, tell, undefined, { status: { source: "pr_automation", pulls: numbers } });
}

const orderChanged = (): Refusal => new Refusal(409, "order_changed", "the column is not in the order it was read in");

export interface Move {
  above: string | null;
  below: string | null;
  change: TaskChange;
}

export async function moveTask(feed: Feed, workspaceId: string, actor: Actor, taskId: string, move: Move, start: boolean, tell: Tell): Promise<Written> {
  const { above, below } = move;
  if (above === taskId || below === taskId || (above !== null && above === below)) throw badRequest("a task goes between two other tasks");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    const before = await heldTask(unit.db, sight, taskId);
    const status = move.change.status ?? before.status;
    const placeOf = async (id: string | null): Promise<number | null> => {
      if (id === null) return null;
      const row = await heldTask(unit.db, sight, id);
      if (row.status !== status) throw orderChanged();
      return row.position;
    };
    const [high, low] = [await placeOf(above), await placeOf(below)];
    let position: number;
    if (high !== null && low !== null) {
      position = (high + low) / 2;
      if (!(high < position && position < low)) throw orderChanged();
    } else if (high !== null) position = high + 1;
    else if (low !== null) position = low - 1;
    else position = await topOf(unit.db, workspaceId, status, taskId);
    return apply(unit, sight, actor, before, move.change, position, start, tell);
  });
}

export interface Reorder {
  above: string | null;
  below: string | null;
  stage?: number | null;
}

export async function reorderSubtask(feed: Feed, workspaceId: string, actor: Actor, taskId: string, move: Reorder, tell: Tell): Promise<Written> {
  const { above, below } = move;
  if (above === taskId || below === taskId || (above !== null && above === below)) throw badRequest("a subtask goes between two other subtasks");
  const changed = (): Refusal => new Refusal(409, "order_changed", "the order changed meanwhile");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    const before = await heldTask(unit.db, sight, taskId);
    if (before.parent_id === null) throw badRequest("only a subtask has a place among subtasks");
    const stage: number | null = move.stage === undefined ? before.stage : move.stage;
    const { rows } = await unit.db.query("SELECT id, stage, sub_position FROM tasks WHERE parent_id = $1 ORDER BY COALESCE(sub_position, number), number FOR UPDATE", [before.parent_id]);
    const others = rows.filter((row) => row.id !== taskId);
    const placeOf = async (id: string | null): Promise<number | null> => {
      if (id === null) return null;
      await heldTask(unit.db, sight, id);
      const at = others.findIndex((row) => row.id === id);
      if (at < 0 || others[at]!.stage !== stage) throw changed();
      return at;
    };
    const [high, low] = [await placeOf(above), await placeOf(below)];
    if (high !== null && low !== null && high >= low) throw changed();
    const ids: string[] = others.map((row) => row.id);
    ids.splice(high !== null ? high + 1 : (low ?? ids.length), 0, taskId);
    const moved = ids.filter((id, at) => rows.find((row) => row.id === id)!.sub_position !== at + 1);
    await unit.db.query("UPDATE tasks t SET sub_position = o.place FROM unnest($1::text[]) WITH ORDINALITY AS o(id, place) WHERE t.id = o.id", [ids]);
    const staged = stage !== before.stage ? await apply(unit, sight, actor, before, { stage }, null, false, tell) : null;
    for (const id of moved) if (id !== taskId || staged === null) await announceTask(unit, workspaceId, id);
    return staged ?? { ...(await viewedTask(unit.db, sight, taskId)), outcome: null };
  });
}

async function requireOriginal(unit: Unit, sight: Sight, taskId: string, originalId: string): Promise<void> {
  const original = await heldTask(unit.db, sight, originalId);
  if (originalId === taskId) throw badRequest("a task is no duplicate of itself");
  if (original.duplicate_of !== null) throw new Refusal(409, "duplicate_target_is_duplicate", "that task is itself a duplicate");
  if ((await unit.db.query("SELECT 1 FROM tasks WHERE duplicate_of = $1 LIMIT 1", [taskId])).rowCount !== 0) {
    throw new Refusal(409, "task_has_duplicates", "other tasks are duplicates of this one");
  }
}

function needDeletes(sight: Sight, actor: Actor, task: pg.QueryResultRow): void {
  if (sight.role === "guest" || task.created_by !== actor.userId) need(sight, "owner", "admin");
}

async function unsayTask(db: pg.PoolClient, workspaceId: string, taskId: string): Promise<void> {
  await db.query(
    "UPDATE feed SET data = (CASE " +
      "WHEN kind IN ('task.created', 'task.changed') THEN data::jsonb || '{\"title\":\"\",\"description\":\"\"}' || " +
      "CASE WHEN jsonb_typeof(data::jsonb->'run') = 'object' THEN jsonb_build_object('run', (data::jsonb->'run') || '{\"text\":null}') ELSE '{}' END " +
      "WHEN kind = 'run.changed' THEN data::jsonb || '{\"text\":null}' " +
      "WHEN kind = 'history.added' THEN jsonb_set(data::jsonb, '{entry,data}', '{\"from\":\"\",\"to\":\"\"}') " +
      "ELSE (data::jsonb - 'question') || '{\"text\":\"\",\"mentions\":[],\"files\":[],\"deleted\":true}' END)::json " +
      "WHERE workspace_id = $1 AND ((kind IN ('task.created', 'task.changed') AND data->>'id' = $2) " +
      "OR (kind IN ('comment.created', 'comment.changed', 'run.changed') AND data->>'taskId' = $2) " +
      "OR (kind = 'history.added' AND data->>'taskId' = $2 AND data->'entry'->>'kind' = 'title'))",
    [workspaceId, taskId],
  );
}

async function erase(unit: Unit, store: Store | null, sight: Sight, actor: Actor, taskId: string, tell: Tell): Promise<void> {
  const workspaceId = sight.workspaceId;
  const task = await heldTask(unit.db, sight, taskId);
  needDeletes(sight, actor, task);
  const watched = await watch(unit, taskId, null);
  const parentId = task.parent_id as string | null;
  const done = parentId === null ? null : await childrenState(unit.db, parentId, task.stage);
  const running = await unit.db.query("SELECT id, machine_id FROM runs WHERE task_id = $1 AND status IN ('claimed', 'waiting_folder', 'running')", [taskId]);
  unit.after(() => {
    for (const run of running.rows) {
      tell.cancel(run.machine_id, run.id);
      tell.notify(run.machine_id);
    }
  });
  freed(unit, workspaceId);
  await taskSettled(unit, taskId, "failed", "task_deleted");
  await discard(unit, store, "task_id = $1", [taskId]);
  await unit.db.query("UPDATE tasks SET parent_id = NULL, stage = NULL, sub_position = NULL WHERE parent_id = $1", [taskId]);
  await unit.db.query("UPDATE tasks SET duplicate_of = NULL WHERE duplicate_of = $1", [taskId]);
  for (const table of [
    ...TOLD.map((name) => `${name} WHERE task_id = $1`),
    "held WHERE run_id IN (SELECT id FROM runs WHERE task_id = $1)",
    "run_events WHERE run_id IN (SELECT id FROM runs WHERE task_id = $1)",
    "runs WHERE task_id = $1",
    "comment_keys WHERE task_id = $1",
    "comments WHERE task_id = $1",
    "history WHERE task_id = $1",
    "wakes WHERE task_id = $1",
    "child_starts WHERE task_id = $1",
    "task_labels WHERE task_id = $1",
    "task_properties WHERE task_id = $1",
    "task_blockers WHERE task_id = $1 OR blocker_id = $1",
    "tasks WHERE id = $1",
  ]) {
    await unit.db.query(`DELETE FROM ${table}`, [taskId]);
  }
  await unsayTask(unit.db, workspaceId, taskId);
  await unit.emit(workspaceId, "task.deleted", { id: taskId }, { project: task.project_id });
  progressed(unit, workspaceId, task.project_id);
  const mover = { userId: actor.userId, byRun: null };
  await ripple(unit, workspaceId, watched, taskId, mover, true, tell);
  if (parentId === null || done === null) return;
  const now = await childrenState(unit.db, parentId, task.stage);
  if ((now.stage && !done.stage) || (now.all && !done.all)) await childDone(unit, workspaceId, parentId, mover, tell);
}

export async function deleteTask(feed: Feed, store: Store | null, workspaceId: string, actor: Actor, taskId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => erase(unit, store, await enterActor(unit, workspaceId, actor), actor, taskId, tell));
}

export async function deleteTasks(feed: Feed, store: Store | null, workspaceId: string, actor: Actor, ids: string[], dry: boolean, tell: Tell): Promise<{ deleted: string[] }> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const params: unknown[] = [ids, workspaceId];
    const { rows } = await unit.db.query(`SELECT * FROM tasks t WHERE t.id = ANY($1) AND t.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params);
    for (const row of rows) needDeletes(sight, actor, row);
    const found = new Set(rows.map((row) => row.id as string));
    const deleted = ids.filter((id) => found.has(id));
    if (!dry) for (const id of deleted) await erase(unit, store, sight, actor, id, tell);
    return { deleted };
  });
}

export async function deleteProject(feed: Feed, store: Store | null, workspaceId: string, actor: Actor, projectId: string, tasks: "keep" | "delete" | null, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const project = (await unit.db.query("SELECT * FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, workspaceId])).rows[0];
    if (project === undefined || !seesProject(sight, { id: project.id, access: project.access })) throw notFound();
    if (sight.role === "guest" || project.created_by !== actor.userId) need(sight, "owner", "admin");
    const { rows } = await unit.db.query("SELECT * FROM tasks WHERE project_id = $1 ORDER BY number", [projectId]);
    if (tasks === null && project.access === "private" && rows.length > 0) {
      throw new Refusal(409, "private_tasks", "say what becomes of its tasks", { count: rows.length });
    }
    const people = (await unit.db.query("SELECT user_id FROM project_people WHERE project_id = $1", [projectId])).rows.map((row) => row.user_id as string);
    if (tasks === "delete") {
      for (const row of rows) needDeletes(sight, actor, row);
      for (const row of rows) await erase(unit, store, sight, actor, row.id, tell);
    } else {
      for (const row of rows) {
        await unit.db.query("UPDATE tasks SET project_id = NULL, updated_at = $2 WHERE id = $1", [row.id, Date.now()]);
        await record(unit, workspaceId, row.id, authorOf(actor), "project", { from: projectId, to: null });
        await emitTask(unit, workspaceId, "task.changed", await loadTask(unit.db, row.id), projectId);
      }
    }
    const autopilots = (await unit.db.query("SELECT * FROM autopilots WHERE project_id = $1", [projectId])).rows;
    await dropProjectViews(unit, workspaceId, projectId, { access: project.access, people });
    await endLead(unit, projectId, tell);
    await unit.db.query("DELETE FROM project_people WHERE project_id = $1", [projectId]);
    await unit.db.query("DELETE FROM projects WHERE id = $1", [projectId]);
    await forgetProject(unit, workspaceId, projectId);
    for (const autopilot of autopilots) await announceAutopilot(unit, { ...autopilot, project_id: null });
    await unit.emit(workspaceId, "project.gone", { id: projectId }, { before: { access: project.access, people } });
  });
}

export interface Batch {
  ids: string[];
  change: TaskChange;
  add: string[];
  remove: string[];
  addPeople: string[];
  removePeople: string[];
  start: boolean;
  dry: boolean;
}

export interface Result {
  id: string;
  result: "changed" | "same" | "skipped";
  reason?: string;
}

class Undone extends Error {}

export async function changeTasks(feed: Feed, workspaceId: string, actor: Actor, batch: Batch, tell: Tell): Promise<{ results: Result[]; started: number }> {
  const { change, add, remove } = batch;
  const top = await feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    if (change.projectId !== undefined) await requireOpenProject(unit.db, sight, change.projectId);
    const labels = [...new Set([...add, ...remove])];
    if ((await unit.db.query("SELECT 1 FROM labels WHERE workspace_id = $1 AND id = ANY($2)", [workspaceId, labels])).rowCount !== labels.length) throw notFound();
    if (change.properties !== undefined) await resolveProperties(unit.db, workspaceId, change.properties);
    if (change.status === undefined) return 0;
    await requireStatus(unit.db, workspaceId, change.status);
    const { rows } = await unit.db.query("SELECT min(position) AS low FROM tasks WHERE workspace_id = $1 AND status = $2 AND NOT id = ANY($3)", [workspaceId, change.status, batch.ids]);
    return rows[0].low === null ? 0 : (rows[0].low as number);
  });
  const results: Result[] = [];
  let started = 0;
  for (const [i, id] of batch.ids.entries()) {
    let result: Result = { id, result: "same" };
    let queued = false;
    try {
      await feed.write(async (unit) => {
        const sight = await enterActor(unit, workspaceId, actor);
        const before = await heldTask(unit.db, sight, id);
        const wanted: TaskChange = { ...change };
        if (add.length > 0 || remove.length > 0) {
          const held = (await unit.db.query("SELECT label_id FROM task_labels WHERE task_id = $1", [id])).rows.map((row) => row.label_id as string);
          wanted.labelIds = [...new Set([...held, ...add])].filter((label) => !remove.includes(label));
        }
        if (batch.addPeople.length > 0 || batch.removePeople.length > 0) {
          const held = before.person_ids as string[];
          const taken = [...new Set([...held, ...batch.addPeople])].filter((person) => !batch.removePeople.includes(person));
          if (taken.length > PEOPLE_MAX) throw new Refusal(400, "too_many_people", `at most ${PEOPLE_MAX} people on a task`);
          if (!sameMembers(taken, held)) wanted.personIds = taken;
        }
        const position = change.status !== undefined && change.status !== before.status ? top - batch.ids.length + i : null;
        const noted = { changes: 0 };
        const written = await apply(unit, sight, actor, before, wanted, position, batch.start, tell, noted);
        if (noted.changes > 0) result = { id, result: "changed" };
        queued = written.outcome?.status === "queued";
        if (batch.dry) throw new Undone();
      });
    } catch (error) {
      if (error instanceof Refusal) result = { id, result: "skipped", reason: error.code };
      else if (!(error instanceof Undone)) throw error;
    }
    if (queued && result.result !== "skipped") started += 1;
    results.push(result);
  }
  return { results, started };
}

export async function unassign(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "UPDATE tasks SET person_ids = array_remove(person_ids, $2), person_id = (array_remove(person_ids, $2))[1] WHERE workspace_id = $1 AND $2 = ANY(person_ids) RETURNING id, person_ids",
    [workspaceId, userId],
  );
  for (const row of rows) {
    await record(unit, workspaceId, row.id, { type: "system", id: "system" }, "person", peopleData([...(row.person_ids as string[]), userId], row.person_ids));
    await announceTask(unit, workspaceId, row.id);
  }
}
