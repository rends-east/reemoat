import type pg from "pg";
import type { TeamHandlerType, TeamProcess, TeamProcessPlan, TeamStatusIcon, TeamStep, TeamStepHandoff } from "@reemoat/protocol";
import { actorSight, type Actor } from "./actor.js";
import { allProcesses, DEFAULT, emptyStep, ordered, processOf, requireInProcess, type Process, type Step } from "./boards.js";
import { transaction } from "./db.js";
import { admits } from "./access.js";
import { mayStart } from "./dispatch.js";
import { topOf } from "./edits.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { taskSettled } from "./firings.js";
import { agentGone, judge, leadOf, targetOf, type Lead } from "./handoff.js";
import { record } from "./history.js";
import { LABEL_COLORS } from "./labels.js";
import { announceProject, heldProject, progressed, seenHeldProject, shownProject, type Project } from "./projects.js";
import { clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, requireSight, seesProject, sightOf, taskCondition, type Sight } from "./sight.js";
import { liveSquad } from "./squads.js";
import { CATEGORIES, catalogue, createStatusIn, isFinal, liveStatuses, requireStatus, statusIcon, type Category, type Status } from "./statuses.js";
import { stepBlock } from "./stepprompt.js";
import { heldTask } from "./tasks.js";
import { longerThan } from "./text.js";
import { announceTask } from "./thread.js";
import { closeTask } from "./wakeups.js";
import { dropStarts } from "./starts.js";

/** Processes: reading and writing them, a project's choice of one, and the statuses tasks are moved between when it changes. */

const NAME_MAX = 64;
const DESCRIPTION_MAX = 256;
const INSTRUCTIONS_MAX = 8_000;
const PROCESSES_MAX = 100;
const STEPS_MAX = 50;
const HANDLERS: readonly TeamHandlerType[] = ["none", "agent", "squad", "member", "project_lead"];
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

const invalid = (message: string): Refusal => new Refusal(400, "invalid_process", message);

interface Using {
  id: string;
  access: string;
  name: string;
  processId: string | null;
  leadType: string | null;
  leadId: string | null;
}

async function projects(db: pg.PoolClient, workspaceId: string): Promise<Using[]> {
  const { rows } = await db.query('SELECT id, access, name, process_id AS "processId", lead_type AS "leadType", lead_id AS "leadId" FROM projects WHERE workspace_id = $1 ORDER BY created_at, id', [workspaceId]);
  return rows as Using[];
}

const using = (all: Using[], processId: string): Using[] => all.filter((one) => (one.processId ?? DEFAULT) === processId);

const leadAgents = (used: Using[]): string[] => [...new Set(used.filter((one) => one.leadType === "agent").map((one) => one.leadId as string))];

const mayChange = (sight: Sight, process: Process): boolean =>
  !guest(sight) && (sight.role === "owner" || sight.role === "admin" || (process.id !== DEFAULT && process.ownerId === sight.userId));

/** Whether somebody who may move tasks may not start this agent, so the step skips them. */
async function closedToSome(db: pg.PoolClient, workspaceId: string, agentId: string): Promise<boolean> {
  const row = (await db.query("SELECT a.access_mode, a.access_targets, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [agentId])).rows[0];
  const { rows } = await db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND role <> 'guest'", [workspaceId]);
  return rows.some((member) => !admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, member.user_id));
}

/** Why a step's handoff would not happen as it stands, or not for everybody. */
async function problemOf(db: pg.PoolClient, workspaceId: string, step: Step, used: Using[]): Promise<TeamStep["problem"]> {
  if (step.handler.type === "none") return null;
  const starts = async (agentId: string): Promise<boolean> => step.setBy !== null && !("reason" in (await mayStart(db, workspaceId, agentId, step.setBy, null, false)));
  if (step.handler.type === "project_lead") {
    let some: TeamStep["problem"] = null;
    for (const agentId of leadAgents(used)) {
      if ((await agentGone(db, workspaceId, agentId)) !== null) continue;
      if (!(await starts(agentId))) return "author_cannot_start";
      if (await closedToSome(db, workspaceId, agentId)) some = "not_open_to_all";
    }
    return some;
  }
  const target = await targetOf(db, workspaceId, step.handler, null);
  if (target === null) return null;
  if ("gone" in target) return "handler_gone";
  if (target.agentId === null) return null;
  if (!(await starts(target.agentId))) return "author_cannot_start";
  return (await closedToSome(db, workspaceId, target.agentId)) ? "not_open_to_all" : null;
}

async function shown(db: pg.PoolClient, sight: Sight, process: Process, all: Using[]): Promise<TeamProcess> {
  const used = using(all, process.id);
  const steps: TeamStep[] = [];
  for (const step of process.steps) {
    const { setBy: _setBy, next, back, byInstructions, handler, instructions, status } = step;
    steps.push({
      status,
      handler: guest(sight) ? { type: handler.type } : handler,
      instructions: guest(sight) ? "" : instructions,
      ...(next === null ? {} : { next }),
      ...(back === null ? {} : { back }),
      ...(byInstructions ? { byInstructions } : {}),
      problem: await problemOf(db, sight.workspaceId, step, used),
    });
  }
  return {
    id: process.id,
    name: process.name,
    description: process.description,
    isDefault: process.id === DEFAULT,
    ownerId: process.ownerId,
    steps,
    projectIds: used.filter((one) => seesProject(sight, one)).map((one) => one.id),
    revision: process.revision,
    may: { change: mayChange(sight, process) },
  };
}

/** A guest reads the processes of the projects that list them. */
const readable = (sight: Sight, process: Process, all: Using[]): boolean => !guest(sight) || using(all, process.id).some((one) => seesProject(sight, one));

export async function listProcesses(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<TeamProcess[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const all = await projects(db, workspaceId);
      const out: TeamProcess[] = [];
      for (const one of await allProcesses(db, workspaceId)) if (readable(sight, one, all)) out.push(await shown(db, sight, one, all));
      return out;
    },
    reading,
  );
}

export async function readProcess(pool: pg.Pool, workspaceId: string, actor: Actor, id: string): Promise<TeamProcess> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const all = await projects(db, workspaceId);
      const found = (await allProcesses(db, workspaceId)).find((one) => one.id === id);
      if (found === undefined || !readable(sight, found, all)) throw notFound();
      return shown(db, sight, found, all);
    },
    reading,
  );
}

interface NewStatusWanted {
  name: string;
  category: Category;
  color: string;
  icon: TeamStatusIcon | null;
  description: string;
  parking: boolean;
}

type Wanted = Omit<Step, "setBy"> & { newStatus: NewStatusWanted | null };

function sized(value: unknown, what: string, max: number, min = 0): string {
  if (typeof value !== "string") throw invalid(`${what} must be a string`);
  const read = clean(value).trim();
  if (read.length < min || longerThan(read, max)) throw invalid(`${what} must be ${min} to ${max} characters`);
  return read;
}

function object(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid(`${what} must be an object`);
  return value as Record<string, unknown>;
}

function readStep(value: unknown, status: string | null): Wanted {
  const read = object(value, "a step");
  const handler = object(read["handler"] ?? { type: "none" }, "handler");
  const type = HANDLERS.find((one) => one === handler["type"]);
  if (type === undefined) throw invalid(`a handler is one of ${HANDLERS.join(", ")}`);
  const named = type === "agent" || type === "squad" || type === "member";
  if (named && (typeof handler["id"] !== "string" || !/^\w{1,100}$/.test(handler["id"]))) throw invalid("that handler names nobody");
  const pointer = (key: "next" | "back"): string | null => (read[key] === undefined || read[key] === null || read[key] === "" ? null : sized(read[key], key, NAME_MAX, 1));
  let newStatus: NewStatusWanted | null = null;
  if (status === null && read["newStatus"] !== undefined) {
    const made = object(read["newStatus"], "newStatus");
    const category = CATEGORIES.find((one) => one === (made["category"] ?? "started"));
    const color = made["color"] ?? "gray";
    if (category === undefined || typeof color !== "string" || !(LABEL_COLORS as readonly string[]).includes(color)) throw invalid("that is no category or color of a status");
    const icon = statusIcon(made["icon"]);
    const parking = made["parking"] ?? false;
    if (typeof parking !== "boolean") throw invalid("parking must be true or false");
    newStatus = { name: sized(made["name"], "name", NAME_MAX, 1), category, color, icon, parking, description: sized(made["description"] ?? "", "description", DESCRIPTION_MAX) };
  }
  const key = status ?? (newStatus === null ? read["status"] : "");
  if (typeof key !== "string" || (key === "" && newStatus === null)) throw invalid("a step has a status");
  const byInstructions = read["byInstructions"] ?? false;
  if (typeof byInstructions !== "boolean") throw invalid("byInstructions must be true or false");
  return {
    status: key,
    newStatus,
    handler: named ? { type, id: handler["id"] as string } : { type },
    instructions: read["instructions"] === undefined ? "" : sized(read["instructions"], "instructions", INSTRUCTIONS_MAX),
    next: pointer("next"),
    back: pointer("back"),
    byInstructions,
  };
}

function readSteps(value: unknown): Wanted[] {
  if (!Array.isArray(value) || value.length > STEPS_MAX) throw invalid(`steps is a list of at most ${STEPS_MAX}`);
  return value.map((one) => readStep(one, null));
}

/** The statuses asked for by name: a live one of that name is taken, else `make` gives one. */
async function named(db: pg.PoolClient, workspaceId: string, wanted: Wanted[], make: (one: NewStatusWanted) => Promise<Status>): Promise<Wanted[]> {
  const made = new Map<string, string>();
  for (const one of wanted) {
    if (one.newStatus === null) continue;
    const folded = one.newStatus.name.toLowerCase();
    const live = (await liveStatuses(db, workspaceId)).find((each) => each.name.toLowerCase() === folded);
    made.set(one.newStatus.name, (live ?? (await make(one.newStatus))).key);
  }
  // A step may point at a status it is making, by its name.
  const at = (key: string | null): string | null => (key === null ? null : (made.get(key) ?? key));
  return wanted.map((one) => ({ ...one, status: one.newStatus === null ? one.status : (made.get(one.newStatus.name) as string), next: at(one.next), back: at(one.back) }));
}

const covered = (step: Omit<Step, "setBy">): string => JSON.stringify([step.handler.type, step.handler.id ?? null, step.instructions, step.next, step.back, step.byInstructions]);

/** Whether `writer` may start who the step hands to, now. */
async function requireMayHand(db: pg.PoolClient, workspaceId: string, writer: string, handler: Step["handler"], used: Using[]): Promise<void> {
  const refused = new Refusal(403, "handoff_not_allowed", "you may not start who that step hands to");
  const starts = async (agentId: string): Promise<void> => {
    if ("reason" in (await mayStart(db, workspaceId, agentId, writer, null, false))) throw refused;
  };
  const id = handler.id ?? "";
  if (handler.type === "agent") {
    if ((await db.query("SELECT 1 FROM agents WHERE id = $1 AND workspace_id = $2 AND NOT builder", [id, workspaceId])).rowCount === 0) throw invalid("there is no such agent");
    await starts(id);
  } else if (handler.type === "squad") {
    const squad = await liveSquad(db, workspaceId, id);
    if (squad === undefined) throw invalid("there is no such squad");
    await starts(squad.leader_id);
  } else if (handler.type === "member") {
    const person = await sightOf(db, workspaceId, id);
    if (person === null) throw invalid("there is no such member");
    if (guest(person)) throw refused;
  } else if (handler.type === "project_lead") {
    for (const agentId of leadAgents(used)) await starts(agentId);
  }
}

const MENTION = /mention:\/\/status\/([a-z0-9_]+)/g;

/** The order and shape every process has; `statuses` are those a step may be of. */
function checked(wanted: Wanted[], before: Step[], statuses: Map<string, Status>, isDefault: boolean): Step[] {
  const keys = new Set(wanted.map((one) => one.status));
  if (keys.size !== wanted.length) throw invalid("a status is in a process once");
  for (const key of keys) if (!statuses.has(key)) throw invalid(`there is no status ${key} for this process`);
  const steps: Step[] = wanted.map(({ newStatus: _newStatus, ...one }) => ({ ...one, setBy: null }));
  for (const key of isDefault ? statuses.keys() : ["todo", "done", "cancelled"]) {
    if (!keys.has(key)) steps.push(before.find((one) => one.status === key) ?? emptyStep(key));
  }
  if (steps.length > STEPS_MAX) throw invalid(`a process has at most ${STEPS_MAX} steps`);
  const held = new Set(steps.map((one) => one.status));
  for (const step of steps) {
    const status = statuses.get(step.status) as Status;
    const handled = step.handler.type !== "none";
    if (handled && (isFinal(status.category) || status.parking)) throw invalid(`nobody is handed a task in ${status.key}`);
    if (!handled && step.instructions !== "") throw invalid("instructions go with a handler");
    if (step.byInstructions && ((step.handler.type !== "agent" && step.handler.type !== "squad") || step.next !== null || step.back !== null)) {
      throw invalid("byInstructions goes with an agent or a squad, and without next or back");
    }
    const mentioned = [...step.instructions.matchAll(MENTION)].map((match) => match[1] as string);
    for (const key of [step.next, step.back, ...mentioned]) if (key !== null && !held.has(key)) throw invalid(`${key} is not in this process`);
  }
  return ordered(steps);
}

/** Judges what was written by `writer` and marks it theirs; what is untouched keeps its mark. */
async function signed(db: pg.PoolClient, workspaceId: string, writer: string, steps: Step[], before: Step[], used: Using[]): Promise<Step[]> {
  const out: Step[] = [];
  for (const step of steps) {
    const was = before.find((one) => one.status === step.status) ?? emptyStep(step.status);
    const kept = was.kept === true ? { kept: true } : {};
    if (covered(was) === covered(step)) out.push({ ...step, ...kept, setBy: was.setBy });
    else {
      await requireMayHand(db, workspaceId, writer, step.handler, used);
      out.push({ ...step, ...kept, setBy: writer });
    }
  }
  return out;
}

/** The statuses a process may hold: the default's are those no named one has. */
async function eligible(db: pg.PoolClient, workspaceId: string, isDefault: boolean): Promise<Map<string, Status>> {
  const live = await liveStatuses(db, workspaceId);
  const keys = isDefault ? new Set((await allProcesses(db, workspaceId))[0]?.steps.map((one) => one.status)) : null;
  return new Map(live.filter((one) => keys === null || keys.has(one.key)).map((one) => [one.key, one]));
}

async function built(unit: Unit, sight: Sight, value: unknown, before: Step[], used: Using[], isDefault: boolean): Promise<Step[]> {
  const workspaceId = sight.workspaceId;
  const wanted = await named(unit.db, workspaceId, readSteps(value), async (one) => {
    if (sight.role !== "owner" && sight.role !== "admin") throw new Refusal(403, "status_create_forbidden", "only an owner or an admin adds a status");
    return createStatusIn(unit, workspaceId, one);
  });
  const steps = checked(wanted, before, await eligible(unit.db, workspaceId, isDefault), isDefault);
  return signed(unit.db, workspaceId, sight.userId, steps, before, used);
}

async function requireName(db: pg.PoolClient, workspaceId: string, name: string, except: string | null): Promise<void> {
  const taken = await db.query("SELECT 1 FROM processes WHERE workspace_id = $1 AND folded = $2 AND id IS DISTINCT FROM $3", [workspaceId, name.toLowerCase(), except]);
  if (name.toLowerCase() === "default" || taken.rowCount !== 0) throw new Refusal(409, "process_name_taken", "there is a process of that name");
}

async function requireRoom(db: pg.PoolClient, workspaceId: string): Promise<void> {
  const { rows } = await db.query("SELECT count(*)::int AS n FROM processes WHERE workspace_id = $1 AND id <> 'default'", [workspaceId]);
  if (rows[0].n >= PROCESSES_MAX) throw new Refusal(409, "too_many_processes", `at most ${PROCESSES_MAX} processes`);
}

async function store(db: pg.PoolClient, workspaceId: string, process: Process): Promise<void> {
  await db.query(
    "INSERT INTO processes (workspace_id, id, name, folded, description, owner_id, revision, steps) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) " +
      "ON CONFLICT (workspace_id, id) DO UPDATE SET name = $3, folded = $4, description = $5, revision = $7, steps = $8",
    [workspaceId, process.id, process.name, process.name.toLowerCase(), process.description, process.ownerId, process.revision, JSON.stringify(process.steps)],
  );
}

async function announce(unit: Unit, workspaceId: string, id: string, kind: "process.changed" | "process.deleted" = "process.changed"): Promise<void> {
  const used = using(await projects(unit.db, workspaceId), id).map((one) => one.id);
  await unit.emit(workspaceId, kind, { id }, { using: used });
}

async function found(db: pg.PoolClient, workspaceId: string, id: string): Promise<Process> {
  const process = (await allProcesses(db, workspaceId)).find((one) => one.id === id);
  if (process === undefined) throw notFound();
  return process;
}

async function answer(unit: Unit, sight: Sight, id: string): Promise<TeamProcess> {
  return shown(unit.db, sight, await found(unit.db, sight.workspaceId, id), await projects(unit.db, sight.workspaceId));
}

async function inside(unit: Unit, workspaceId: string, userId: string): Promise<Sight> {
  const sight = await enter(unit, workspaceId, userId);
  need(sight, "owner", "admin", "member");
  return sight;
}

function requireChange(sight: Sight, process: Process): void {
  if (!mayChange(sight, process)) throw new Refusal(403, "forbidden", "you may not change this process");
}

export async function createProcess(feed: Feed, workspaceId: string, userId: string, body: Record<string, unknown>): Promise<TeamProcess> {
  return feed.write(async (unit) => {
    const sight = await inside(unit, workspaceId, userId);
    const name = sized(body["name"], "name", NAME_MAX, 1);
    const description = body["description"] === undefined ? "" : sized(body["description"], "description", DESCRIPTION_MAX);
    await requireName(unit.db, workspaceId, name, null);
    await requireRoom(unit.db, workspaceId);
    const id = newId("pr");
    const steps = await built(unit, sight, body["steps"], [], [], false);
    await store(unit.db, workspaceId, { id, name, description, ownerId: userId, revision: 1, steps });
    await announce(unit, workspaceId, id);
    return answer(unit, sight, id);
  });
}

/** Every status the tasks are in, each counted over those `sight` sees. */
async function counts(db: pg.PoolClient, sight: Sight, projectIds: string[]): Promise<{ status: string; count: number }[]> {
  const params: unknown[] = [projectIds];
  const seen = taskCondition(sight, params, "t.project_id");
  const { rows } = await db.query(`SELECT t.status, count(*) FILTER (WHERE ${seen})::int AS count FROM tasks t WHERE t.project_id = ANY($1) GROUP BY t.status ORDER BY t.status`, params);
  return rows as { status: string; count: number }[];
}

/** What becomes of those projects' tasks when their process holds `keys`, in that order. */
async function planned(db: pg.PoolClient, sight: Sight, projectIds: string[], keys: string[], toDefault: boolean): Promise<TeamProcessPlan> {
  const categories = new Map((await catalogue(db, sight.workspaceId)).map((one) => [one.key, one.category]));
  const all = await counts(db, sight, projectIds);
  const held = new Set(keys);
  const required = all
    .filter((one) => !held.has(one.status))
    .map((one) => ({ ...one, suggested: (toDefault ? undefined : keys.find((key) => categories.get(key) === categories.get(one.status))) ?? "todo" }));
  const sum = (list: { count: number }[]): number => list.reduce((total, one) => total + one.count, 0);
  return { required, unchanged: all.filter((one) => held.has(one.status) && one.count > 0), total: sum(all), affected: sum(required) };
}

/** Moves the tasks a change of process leaves outside it: no handoff, no run and no notice. */
async function remap(unit: Unit, sight: Sight, projectIds: string[], plan: TeamProcessPlan, mapping: unknown, keys: string[]): Promise<void> {
  const workspaceId = sight.workspaceId;
  const given = mapping === undefined ? {} : object(mapping, "statusMapping");
  const held = new Set(keys);
  const moves = plan.required.map((one) => [one.status, Object.hasOwn(given, one.status) ? given[one.status] : undefined] as const);
  if (moves.some(([, to]) => to === undefined)) throw new Refusal(409, "mapping_required", "say where the tasks in the statuses that go are moved", { plan });
  for (const [from, to] of moves) {
    if (typeof to !== "string" || !held.has(to)) throw invalid("tasks are moved into a status of the process");
    const category = (await requireStatus(unit.db, workspaceId, to)).category;
    const { rows } = await unit.db.query("SELECT id, project_id FROM tasks WHERE project_id = ANY($1) AND status = $2 ORDER BY number", [projectIds, from]);
    for (const row of rows) {
      await unit.db.query("UPDATE tasks SET status = $2, position = $3, updated_at = $4, duplicate_of = CASE WHEN $5 THEN duplicate_of END WHERE id = $1", [
        row.id,
        to,
        await topOf(unit.db, workspaceId, to, row.id),
        Date.now(),
        category === "closed",
      ]);
      await unit.db.query("UPDATE runs SET step = $2 WHERE task_id = $1 AND status = 'queued'", [row.id, to]);
      await record(unit, workspaceId, row.id, { type: "person", id: sight.userId }, "status", { from, to, source: "mapping" }, true);
      if (isFinal(category)) {
        await closeTask(unit, workspaceId, row.id);
        await dropStarts(unit, workspaceId, row.id, { type: "person", id: sight.userId });
      }
      if (category === "closed") await taskSettled(unit, row.id, "failed", "task_cancelled");
      else if (category === "done") await taskSettled(unit, row.id, "completed");
      await announceTask(unit, workspaceId, row.id);
      progressed(unit, workspaceId, row.project_id);
      // What shows this task's state: who waits for it, and its parent.
      const near = await unit.db.query("SELECT task_id AS id FROM task_blockers WHERE blocker_id = $1 UNION SELECT parent_id FROM tasks WHERE id = $1 AND parent_id IS NOT NULL", [row.id]);
      for (const one of near.rows) await announceTask(unit, workspaceId, one.id);
    }
  }
}

/** A write that is taken back once its plan is known. */
class Planned extends Error {
  constructor(readonly plan: TeamProcessPlan) {
    super("planned");
  }
}

async function dryable<T>(feed: Feed, work: (unit: Unit) => Promise<T>): Promise<T | { plan: TeamProcessPlan }> {
  try {
    return await feed.write(work);
  } catch (error) {
    if (error instanceof Planned) return { plan: error.plan };
    throw error;
  }
}

export async function changeProcess(feed: Feed, workspaceId: string, userId: string, id: string, body: Record<string, unknown>, dry: boolean): Promise<TeamProcess | { plan: TeamProcessPlan }> {
  return dryable(feed, async (unit) => {
    const sight = await inside(unit, workspaceId, userId);
    const before = await found(unit.db, workspaceId, id);
    requireChange(sight, before);
    if (body["baseRevision"] !== undefined && body["baseRevision"] !== before.revision) throw new Refusal(409, "revision_conflict", "the process has changed since it was read");
    const isDefault = id === DEFAULT;
    const name = isDefault || body["name"] === undefined ? before.name : sized(body["name"], "name", NAME_MAX, 1);
    if (!isDefault) await requireName(unit.db, workspaceId, name, id);
    const description = body["description"] === undefined ? before.description : sized(body["description"], "description", DESCRIPTION_MAX);
    const used = using(await projects(unit.db, workspaceId), id);
    const steps = body["steps"] === undefined ? before.steps : await built(unit, sight, body["steps"], before.steps, used, isDefault);
    const keys = steps.map((one) => one.status);
    const gone = new Set(before.steps.map((one) => one.status).filter((key) => !keys.includes(key)));
    const projectIds = used.map((one) => one.id);
    const all = await planned(unit.db, sight, projectIds, keys, isDefault);
    // Only the steps that go ask for a mapping: what was outside the process already is left.
    const required = all.required.filter((one) => gone.has(one.status));
    const plan = { ...all, required, affected: required.reduce((total, one) => total + one.count, 0) };
    if (dry) throw new Planned(plan);
    await store(unit.db, workspaceId, { ...before, name, description, steps, revision: before.revision + 1 });
    await remap(unit, sight, projectIds, plan, body["statusMapping"], keys);
    await announce(unit, workspaceId, id);
    return answer(unit, sight, id);
  });
}

export async function deleteProcess(feed: Feed, workspaceId: string, userId: string, id: string): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await inside(unit, workspaceId, userId);
    const process = await found(unit.db, workspaceId, id);
    if (id === DEFAULT) throw new Refusal(400, "process_is_default", "the default process stays");
    requireChange(sight, process);
    const count = using(await projects(unit.db, workspaceId), id).length;
    if (count > 0) throw new Refusal(409, "process_in_use", "projects use this process", { count });
    await unit.db.query("DELETE FROM processes WHERE workspace_id = $1 AND id = $2", [workspaceId, id]);
    await announce(unit, workspaceId, id, "process.deleted");
  });
}

/** Choosing a project's process is an owner's, an admin's or its lead's, each of whom sees it. */
function needChooses(sight: Sight, project: { leadType: string | null; leadId: string | null }): void {
  if (sight.role === "owner" || sight.role === "admin" || (project.leadType === "person" && project.leadId === sight.userId)) return;
  throw new Refusal(403, "forbidden", "you may not choose this project's process");
}

async function copyName(db: pg.PoolClient, workspaceId: string, process: string, project: string): Promise<string> {
  const { rows } = await db.query("SELECT folded FROM processes WHERE workspace_id = $1", [workspaceId]);
  const taken = new Set(rows.map((row) => row.folded as string));
  for (let n = 1; ; n += 1) {
    const tail = n === 1 ? "" : ` ${n}`;
    const name = clean(`${`${process} (${project})`.slice(0, NAME_MAX - tail.length)}${tail}`);
    if (!taken.has(name.toLowerCase())) return name;
  }
}

export async function setStep(feed: Feed, workspaceId: string, userId: string, id: string, status: string, body: Record<string, unknown>, copyFor: string | null): Promise<TeamProcess> {
  return feed.write(async (unit) => {
    const sight = await inside(unit, workspaceId, userId);
    const before = await found(unit.db, workspaceId, id);
    // A copy is the project's to choose; the process it is made of stays as it was.
    if (copyFor === null) requireChange(sight, before);
    if (!before.steps.some((one) => one.status === status)) throw notFound();
    const all = await projects(unit.db, workspaceId);
    let used = using(all, id);
    if (copyFor !== null) {
      const project = await seenHeldProject(unit.db, sight, copyFor);
      needChooses(sight, project);
      used = used.filter((one) => one.id === copyFor);
      if (used.length === 0) throw new Refusal(409, "process_mismatch", "that project does not use this process");
      await requireRoom(unit.db, workspaceId);
    }
    const step = readStep(body, status);
    const wanted: Wanted[] = before.steps.map(({ setBy: _setBy, ...one }) => (one.status === status ? step : { ...one, newStatus: null }));
    const statuses = await eligible(unit.db, workspaceId, id === DEFAULT);
    const steps = await signed(unit.db, workspaceId, userId, checked(wanted, before.steps, statuses, id === DEFAULT), before.steps, used);
    if (copyFor === null) {
      await store(unit.db, workspaceId, { ...before, steps, revision: before.revision + 1 });
      await announce(unit, workspaceId, id);
      return answer(unit, sight, id);
    }
    const held = await heldProject(unit.db, workspaceId, copyFor);
    const made = newId("pr");
    const name = await copyName(unit.db, workspaceId, before.name, held.name);
    // Without the mark, the workspace's own statuses would leave the default for the copy.
    if (id === DEFAULT) await store(unit.db, workspaceId, { ...before, steps: before.steps.map((one) => ({ ...one, kept: true })) });
    await store(unit.db, workspaceId, { id: made, name, description: before.description, ownerId: userId, revision: 1, steps: steps.map(({ kept: _kept, ...one }) => one) });
    await unit.db.query("UPDATE projects SET process_id = $2 WHERE id = $1", [copyFor, made]);
    await announceProject(unit, workspaceId, copyFor, "project.changed", held);
    await announce(unit, workspaceId, made);
    await announce(unit, workspaceId, id);
    return answer(unit, sight, made);
  });
}

export async function chooseProcess(
  feed: Feed,
  workspaceId: string,
  userId: string,
  projectId: string,
  processId: string | null,
  mapping: unknown,
  dry: boolean,
): Promise<Project | { plan: TeamProcessPlan }> {
  return dryable(feed, async (unit) => chosen(unit, await inside(unit, workspaceId, userId), projectId, processId, mapping, dry));
}

/** `chooseProcess` inside another write. */
export async function chosen(unit: Unit, sight: Sight, projectId: string, processId: string | null, mapping: unknown, dry: boolean): Promise<Project> {
  const { workspaceId } = sight;
  const before = await seenHeldProject(unit.db, sight, projectId);
  needChooses(sight, before);
  const process = await found(unit.db, workspaceId, processId ?? DEFAULT);
  const isDefault = process.id === DEFAULT;
  const keys = process.steps.map((one) => one.status);
  const plan = await planned(unit.db, sight, [projectId], keys, isDefault);
  if (dry) throw new Planned(plan);
  await unit.db.query("UPDATE projects SET process_id = $2 WHERE id = $1", [projectId, isDefault ? null : process.id]);
  await remap(unit, sight, [projectId], plan, mapping, keys);
  await announceProject(unit, workspaceId, projectId, "project.changed", before);
  await announce(unit, workspaceId, process.id);
  await announce(unit, workspaceId, before.processId ?? DEFAULT);
  return shownProject(sight, await heldProject(unit.db, workspaceId, projectId));
}

/** A deleted squad's steps go to its leader, under the same writer. */
export async function squadGone(unit: Unit, workspaceId: string, squadId: string, leaderId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT id, steps FROM processes WHERE workspace_id = $1", [workspaceId]);
  for (const row of rows) {
    const steps = row.steps as Step[];
    const mine = steps.filter((step) => step.handler.type === "squad" && step.handler.id === squadId);
    if (mine.length === 0) continue;
    for (const step of mine) step.handler = { type: "agent", id: leaderId };
    await unit.db.query("UPDATE processes SET steps = $3, revision = revision + 1 WHERE workspace_id = $1 AND id = $2", [workspaceId, row.id, JSON.stringify(steps)]);
    await announce(unit, workspaceId, row.id);
  }
}

/** The block a run of the unsaved steps' `status` would be told; nothing is written. */
export async function briefProcess(pool: pg.Pool, workspaceId: string, userId: string, id: string, body: Record<string, unknown>): Promise<string> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      need(sight, "owner", "admin", "member");
      const before = id === "new" ? null : await found(db, workspaceId, id);
      const projectId = body["projectId"] === undefined || body["projectId"] === null ? null : String(body["projectId"]);
      if (projectId !== null) await seenHeldProject(db, sight, projectId);
      const extra: Status[] = [];
      const wanted = await named(db, workspaceId, readSteps(body["steps"]), async (one) => {
        const made: Status = { ...one, key: `new_${extra.length + 1}`, archived: false };
        extra.push(made);
        return made;
      });
      const statuses = await eligible(db, workspaceId, id === DEFAULT);
      for (const one of extra) statuses.set(one.key, one);
      const steps = checked(wanted, before?.steps ?? [], statuses, id === DEFAULT);
      const asked = typeof body["status"] === "string" ? body["status"] : "";
      // A status still to be made is asked for by its name.
      const status = extra.find((one) => one.name === asked)?.key ?? asked;
      if (!steps.some((one) => one.status === status)) throw invalid("that status is not in these steps");
      const process: Process = { id: before?.id ?? "new", name: before?.name ?? "", description: "", ownerId: userId, revision: 1, steps };
      return stepBlock(db, { workspaceId, projectId, key: `${sight.prefix}-1`, process, status, step: null, as: "assignee", viewer: sight, agentId: null, extra });
    },
    reading,
  );
}

async function previousOf(db: pg.PoolClient, task: pg.QueryResultRow): Promise<Pick<Extract<TeamStepHandoff, { handoff: true }>, "previous" | "previousRuns">> {
  const previous =
    task.squad_id !== null ? { type: "squad" as const, id: task.squad_id } : task.agent_id !== null ? { type: "agent" as const, id: task.agent_id } : task.person_id !== null ? { type: "member" as const, id: task.person_id } : { type: "none" as const };
  const { rows } = await db.query(
    "SELECT id, agent_id, status, started_at FROM runs WHERE task_id = $1 AND (agent_id = $2 OR squad_id = $3) AND status IN ('queued', 'claimed', 'waiting_folder', 'running') AND NOT cancelling ORDER BY ord",
    [task.id, task.agent_id, task.squad_id],
  );
  return { previous, previousRuns: rows.map((row) => ({ id: row.id, agentId: row.agent_id, status: row.status, startedAt: row.started_at === null ? null : Number(row.started_at) })) };
}

export async function previewHandoff(pool: pg.Pool, workspaceId: string, userId: string, taskId: string, wanted: { status: string | null; projectId: string | null }): Promise<TeamStepHandoff> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      need(sight, "owner", "admin", "member");
      const task = await heldTask(db, sight, taskId);
      const projectId = wanted.projectId ?? (task.project_id as string | null);
      if (wanted.projectId !== null) await seenHeldProject(db, sight, wanted.projectId);
      const status = wanted.status ?? (task.status as string);
      await requireStatus(db, workspaceId, status);
      await requireInProcess(db, workspaceId, projectId, status);
      const judged = await judge(db, workspaceId, projectId, status, userId);
      if (judged === null || "skipped" in judged || projectId === null) return { handoff: false };
      const process = await processOf(db, workspaceId, projectId);
      const lead: Lead | null = await leadOf(db, projectId);
      const viewer = judged.agentId === null ? sight : await sightOf(db, workspaceId, (await db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [judged.agentId])).rows[0].owner_id);
      const scene = { workspaceId, projectId, key: `${sight.prefix}-${task.number}`, process, status, step: null, as: "assignee" as const, viewer, agentId: judged.agentId };
      return {
        handoff: true,
        processName: process.name,
        from: task.status,
        to: status,
        handler: { type: judged.type, id: judged.step.handler.type === "project_lead" ? (lead?.id ?? judged.id) : judged.id },
        ...(await previousOf(db, task)),
        brief: await stepBlock(db, scene),
      };
    },
    reading,
  );
}
