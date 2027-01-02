import { randomInt } from "node:crypto";
import { cancelRequests } from "./appdrop.js";
import type pg from "pg";
import { maskArgs, unmaskArgs, type TeamAgentMode, type TeamHarness, type TeamMachineAccess } from "@reemoat/protocol";
import { admits, usesMachine, type Access, type AccessTarget, readersColumns, readersOf } from "./access.js";
import { discardSession, heldSession } from "./builder.js";
import { addLink, dropAcceptances, settleApprovals } from "./consent.js";
import { actorSight, type Actor } from "./actor.js";
import { cancelAgentRuns } from "./agentruns.js";
import { transaction } from "./db.js";
import { enter, lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { mayStart } from "./dispatch.js";
import { agentPresence, unhold, type Held } from "./hold.js";
import type { Tell } from "./members.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, runOf } from "./runs.js";
import type { Vault } from "./secrets.js";
import { seesSkill } from "./skills.js";
import { keepImage } from "./images.js";
import { joinNew } from "./squads.js";
import type { Store } from "./store.js";
import { guest, need, requireSight, taskCondition, whyNotOf, type Sight, type WhyNot } from "./sight.js";

export type Online = (machineId: string) => boolean;

export interface AgentsContext {
  store: Store | null;
  feed: Feed;
  pool: pg.Pool;
  vault: Vault;
  online: Online;
  tell: Tell;
}

export interface Starter {
  label: string;
  text: string;
}

export type Avatar = { emoji: string } | { image: string } | null;

export interface AgentBrief {
  id: string;
  name: string;
  description: string;
  avatar: Avatar;
  machineId: string;
  online: boolean;
  busy: boolean;
  archived: boolean;
  offlineSince: number | null;
  givesUpAt: number | null;
  held: Held | null;
  whyNot: WhyNot | null;
  may: { start: boolean; edit: boolean; access: boolean; secrets: boolean; words: boolean };
}

export interface AgentFull extends AgentBrief {
  harness: string;
  cwd: string | null;
  ownFolder: boolean;
  lacking?: string[];
  mode: TeamAgentMode;
  instructions: string;
  starters: Starter[];
  model: string | null;
  effort: string | null;
  args: string[];
  envKeys: number;
  access: Access;
  toolDetails: "everyone" | "restricted";
  maxRuns: number;
  owner: { id: string; name: string };
  waitLimit: boolean;
  load: "working" | "queued" | "idle";
  ready: { state: "ok" | "wait" | "no"; reason: string | null };
  createdAt: number;
  updatedAt: number;
}

export interface NewAgent {
  name: string;
  machineId: string;
  harness: string;
  cwd: string | null;
  mode: TeamAgentMode;
  instructions: string;
  description: string;
  avatarEmoji: string | null;
  starters: Starter[];
  model: string | null;
  effort: string | null;
  args: string[];
  env: Record<string, string>;
  access: Access;
  toolDetails: "everyone" | "restricted";
  maxRuns: number;
}

export type AgentChange = Partial<Omit<NewAgent, "env">> & { waitLimit?: boolean };

export interface Extras {
  skills: string[];
  builder: string | null;
  squad?: string | null;
}

const SELECT =
  "SELECT a.*, h.owner_id AS host_id, h.removed_at, h.harnesses, h.settings AS takes_settings, h.places AS takes_places, EXISTS (SELECT 1 FROM project_places pl WHERE pl.machine_id = a.machine_id AND pl.workspace_id = a.workspace_id) AS has_place, h.seen_at, h.lost_at, p.name AS owner_name, v.etag, " +
  `${usesMachine("a.owner_id", "a.machine_id", "a.workspace_id")} AS may_use, ${readersColumns("a")}, ` +
  "EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.status IN ('claimed', 'running')) AS busy, " +
  "EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.status = 'running') AS working, " +
  "EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.status IN ('queued', 'claimed', 'waiting_folder')) AS pending " +
  "FROM agents a JOIN machines h ON h.id = a.machine_id LEFT JOIN people p ON p.id = a.owner_id LEFT JOIN agent_avatars v ON v.agent_id = a.id WHERE a.workspace_id = $1 AND NOT a.builder";

async function rowOf(db: pg.PoolClient, workspaceId: string, agentId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${SELECT} AND a.id = $2`, [workspaceId, agentId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const avatarOf = (row: pg.QueryResultRow): Avatar => (row.etag !== null ? { image: row.etag } : row.avatar_emoji !== null ? { emoji: row.avatar_emoji } : null);

const lackingOf = (row: pg.QueryResultRow): string[] => {
  const { reach, targets, mode } = readersOf(row);
  return reach === null || mode !== "public_to" ? [] : targets.flatMap((one) => (one.type === "member" && one.id !== undefined && !reach.includes(one.id) ? [one.id] : []));
};

function requireReached(row: pg.QueryResultRow, before: readonly string[]): void {
  const userIds = lackingOf(row).filter((one) => !before.includes(one));
  if (userIds.length > 0) throw new Refusal(400, "person_lacks_machine", "somebody chosen may not use the machine", { userIds });
}

const administers = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";

const accessOf = (mode: string, targets: AccessTarget[]): Access => (mode === "private" ? { mode: "private" } : { mode: "public_to", targets });

function readiness(context: AgentsContext, row: pg.QueryResultRow, hasSettings: boolean): AgentFull["ready"] {
  const no = (reason: string): AgentFull["ready"] => ({ state: "no", reason });
  if (row.archived) return no("target_unavailable");
  if (row.removed_at !== null) return no("agent_runtime_required");
  if (!row.may_use) return no("machine_access_denied");
  const online = context.online(row.machine_id);
  if (online && !(row.harnesses as TeamHarness[]).some((one) => one.id === row.harness)) return no("runtime_unusable");
  if ((hasSettings && !row.takes_settings) || (online && row.cwd === null && !row.takes_places && !row.has_place)) return no("machine_outdated");
  return online ? { state: "ok", reason: null } : { state: "wait", reason: "runtime_offline" };
}

function fullOf(context: AgentsContext, row: pg.QueryResultRow): Omit<AgentFull, "may" | "whyNot"> {
  const args = context.vault.args(row.workspace_id, row.id, row.args);
  const env = context.vault.env(row.workspace_id, row.id, row.env);
  const envKeys = env === null ? 0 : Object.keys(env).length;
  const online = context.online(row.machine_id);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    avatar: avatarOf(row),
    machineId: row.machine_id,
    online,
    busy: row.busy,
    archived: row.archived,
    harness: row.harness,
    cwd: row.cwd,
    ownFolder: row.cwd !== null,
    mode: row.mode,
    instructions: row.instructions,
    starters: row.starters,
    model: row.model,
    effort: row.effort,
    args: maskArgs(args ?? []),
    envKeys,
    access: accessOf(row.access_mode, row.access_targets),
    ...(row.reach !== null && { lacking: lackingOf(row) }),
    toolDetails: row.tool_details,
    maxRuns: row.max_runs,
    owner: { id: row.owner_id, name: row.owner_name ?? "" },
    ...agentPresence(context.feed, row, online),
    load: row.working ? "working" : row.pending ? "queued" : "idle",
    ready: readiness(context, row, row.model !== null || row.effort !== null || row.args !== null || row.env !== null),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at ?? row.created_at),
  };
}

export function agentFor(context: AgentsContext, row: pg.QueryResultRow, sight: Sight, token: boolean): AgentFull | AgentBrief {
  const owner = !token && row.owner_id === sight.userId;
  const admitted = admits(readersOf(row), sight.userId);
  const whyNot = whyNotOf(row.archived, row.removed_at !== null, !row.may_use, admitted);
  const may = { start: !token && whyNot === null, edit: !token && (owner || administers(sight)), access: owner, secrets: owner, words: owner };
  const { lacking, ...full } = fullOf(context, row);
  if (!token && !owner && !administers(sight) && !admitted) {
    const { id, name, description, avatar, machineId, online, busy, archived, offlineSince, givesUpAt, held } = full;
    return { id, name, description, avatar, machineId, online, busy, archived, offlineSince, givesUpAt, held, whyNot, may };
  }
  return { ...full, ...(owner && lacking !== undefined && { lacking }), cwd: owner ? full.cwd : null, args: owner ? (context.vault.args(row.workspace_id, row.id, row.args) ?? []) : full.args, whyNot, may };
}

async function announce(context: AgentsContext, unit: Unit, workspaceId: string, row: pg.QueryResultRow): Promise<void> {
  const { args: _args, ...data } = fullOf(context, row);
  await unit.emit(workspaceId, "agent.created", data);
}

export async function requireMachine(db: pg.PoolClient, workspaceId: string, machineId: string, userId: string): Promise<string> {
  const machine = (await db.query(`SELECT owner_id, ${usesMachine("$2", "$1", "$3")} AS may_use FROM machines WHERE id = $1 AND removed_at IS NULL`, [machineId, userId, workspaceId])).rows[0];
  if (machine === undefined) throw new Refusal(404, "machine_not_found", "no such machine has connected here");
  if (!machine.may_use) throw new Refusal(403, "machine_not_yours", "that machine is not open to you");
  return machine.owner_id;
}

const folderRefused = (): Refusal => new Refusal(403, "folder_not_yours", "only the machine's owner picks a folder of it");

async function requireFreeName(db: pg.PoolClient, workspaceId: string, name: string, but: string): Promise<void> {
  const taken = await db.query("SELECT 1 FROM agents WHERE workspace_id = $1 AND name = $2 AND NOT archived AND NOT builder AND id <> $3 LIMIT 1", [workspaceId, name, but]);
  if (taken.rowCount !== 0) throw new Refusal(409, "name_taken", "another agent here has that name");
}

export async function createAgent(context: AgentsContext, workspaceId: string, userId: string, wanted: NewAgent, extras: Extras = { skills: [], builder: null }): Promise<AgentFull | AgentBrief> {
  return context.feed.write(async (unit) => agentFor(context, ...(await makeAgent(context, unit, await enter(unit, workspaceId, userId), userId, wanted, extras, true)), false));
}

export async function makeAgent(context: AgentsContext, unit: Unit, sight: Sight, userId: string, wanted: NewAgent, extras: Extras, read: boolean): Promise<[pg.QueryResultRow, Sight]> {
  const workspaceId = sight.workspaceId;
  need(sight, "owner", "admin", "member");
  const host = await requireMachine(unit.db, workspaceId, wanted.machineId, userId);
  if (wanted.cwd !== null && host !== userId) throw folderRefused();
  await requireFreeName(unit.db, workspaceId, wanted.name, "");
  const session = extras.builder === null ? null : await heldSession(unit.db, sight, extras.builder);
  const found = (await unit.db.query("SELECT * FROM skills WHERE workspace_id = $1 AND id = ANY($2)", [workspaceId, extras.skills])).rows.filter((row) => seesSkill(sight, row));
  const unseen = extras.skills.filter((one) => !found.some((row) => row.id === one));
  if (unseen.length > 0) throw new Refusal(400, "bad_request", `there is no skill ${unseen.join(", ")}`, { skills: unseen });
  const id = newId("g");
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO agents (id, workspace_id, name, machine_id, harness, cwd, mode, instructions, created_by, created_at, updated_at, description, avatar_emoji, starters, model, effort, args, env, " +
      "access_mode, access_targets, tool_details, max_runs, owner_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $9)",
    [
      id,
      workspaceId,
      wanted.name,
      wanted.machineId,
      wanted.harness,
      wanted.cwd,
      wanted.mode,
      wanted.instructions,
      userId,
      now,
      wanted.description,
      wanted.avatarEmoji,
      JSON.stringify(wanted.starters),
      wanted.model,
      wanted.effort,
      wanted.args.length === 0 ? null : context.vault.seal(workspaceId, id, "args", wanted.args),
      Object.keys(wanted.env).length === 0 ? null : context.vault.seal(workspaceId, id, "env", wanted.env),
      wanted.access.mode,
      JSON.stringify(wanted.access.mode === "private" ? [] : wanted.access.targets),
      wanted.toolDetails,
      wanted.maxRuns,
    ],
  );
  for (const skill of found) await addLink({ unit, sight, ownerId: userId, owner: read }, "skill", id, skill.id, skill.content);
  if (found.length > 0) await unit.emit(workspaceId, "extensions.changed", { agentId: id }, { staff: true });
  if (session !== null) await discardSession(unit, context.store, context.tell, session);
  if (extras.squad != null) await joinNew(unit, sight, extras.squad, id);
  const row = await rowOf(unit.db, workspaceId, id);
  requireReached(row, []);
  await announce(context, unit, workspaceId, row);
  return [row, sight];
}

export async function sayAgent(context: AgentsContext, agentId: string): Promise<void> {
  await context.feed.write(async (unit) => {
    const workspaceId = (await unit.db.query("SELECT workspace_id FROM agents WHERE id = $1 AND NOT builder", [agentId])).rows[0]?.workspace_id as string | undefined;
    if (workspaceId === undefined) return;
    await lockWorkspaces(unit.db, [workspaceId]);
    await announce(context, unit, workspaceId, await rowOf(unit.db, workspaceId, agentId));
  });
}

export async function releaseAgent(context: AgentsContext, workspaceId: string, userId: string, agentId: string): Promise<AgentFull | AgentBrief> {
  return context.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    if (guest(sight)) throw notFound();
    await rowOf(unit.db, workspaceId, agentId);
    const may = await mayStart(unit.db, workspaceId, agentId, userId, null, false);
    if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started by you");
    await unhold(unit, agentId, context.tell);
    const now = await rowOf(unit.db, workspaceId, agentId);
    await announce(context, unit, workspaceId, now);
    return agentFor(context, now, sight, false);
  });
}

const forbidden = (): Refusal => new Refusal(403, "forbidden", "only the agent's owner may change that");

async function editable(unit: Unit, workspaceId: string, userId: string, agentId: string): Promise<{ sight: Sight; row: pg.QueryResultRow; owner: boolean }> {
  const sight = await enter(unit, workspaceId, userId);
  if (guest(sight)) throw notFound();
  const row = await rowOf(unit.db, workspaceId, agentId);
  const owner = row.owner_id === userId;
  if (!owner) need(sight, "owner", "admin");
  return { sight, row, owner };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const targetKeys = (access: Access): string[] => (access.mode === "private" ? ["private"] : [...new Set(access.targets.map((one) => `${one.type}:${one.id ?? ""}`))].sort());

export async function changeAgent(context: AgentsContext, workspaceId: string, userId: string, agentId: string, read: () => AgentChange): Promise<AgentFull | AgentBrief> {
  return context.feed.write(async (unit) => {
    const { sight, row, owner } = await editable(unit, workspaceId, userId, agentId);
    const change = read();
    const set: [string, unknown][] = [];
    const put = (column: string, value: unknown): void => void set.push([column, value]);

    if (change.access !== undefined && !same(targetKeys(change.access), targetKeys(accessOf(row.access_mode, row.access_targets)))) {
      if (!owner) throw forbidden();
      put("access_mode", change.access.mode);
      put("access_targets", JSON.stringify(change.access.mode === "private" ? [] : change.access.targets));
    }
    if (change.args !== undefined) {
      const held = context.vault.args(workspaceId, agentId, row.args);
      const args = unmaskArgs(change.args, held ?? []);
      if (args === null) throw badRequest("an argument with **** matches none that is kept");
      if (held === null || !same(args, held)) {
        if (!owner) throw forbidden();
        put("args", args.length === 0 ? null : context.vault.seal(workspaceId, agentId, "args", args));
      }
    }
    for (const [key, column] of [["machineId", "machine_id"], ["harness", "harness"], ["cwd", "cwd"], ["mode", "mode"]] as const) {
      const value = change[key];
      if (value === undefined || value === row[column]) continue;
      if (!owner) throw forbidden();
      if (key === "machineId") await requireMachine(unit.db, workspaceId, value as string, userId);
      put(column, value);
    }
    const onto = change.machineId ?? (row.machine_id as string);
    const folder = change.cwd === undefined ? row.cwd : change.cwd;
    if (folder !== null && (onto !== row.machine_id || folder !== row.cwd)) {
      if ((await unit.db.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2", [onto, row.owner_id])).rowCount === 0) throw folderRefused();
    }
    if (change.name !== undefined && change.name !== row.name) {
      if (!row.archived) await requireFreeName(unit.db, workspaceId, change.name, agentId);
      put("name", change.name);
    }
    const words = (list: Starter[]): string => JSON.stringify(list.map((one) => [one.label, one.text]));
    const reworded = (change.instructions !== undefined && change.instructions !== row.instructions) || (change.starters !== undefined && words(change.starters) !== words(row.starters));
    if (reworded && !owner) throw forbidden();
    const harnessed = change.harness !== undefined && change.harness !== row.harness;
    if (change.model !== undefined || harnessed) put("model", change.model ?? null);
    if (change.effort !== undefined || harnessed) put("effort", change.effort ?? null);
    for (const [key, column] of [["description", "description"], ["instructions", "instructions"], ["toolDetails", "tool_details"], ["maxRuns", "max_runs"]] as const) {
      if (change[key] !== undefined) put(column, change[key]);
    }
    if (change.starters !== undefined) put("starters", JSON.stringify(change.starters));
    if (change.waitLimit !== undefined) put("wait_limit", change.waitLimit);
    if (change.avatarEmoji !== undefined) {
      put("avatar_emoji", change.avatarEmoji);
      if (change.avatarEmoji !== null) await unit.db.query("DELETE FROM agent_avatars WHERE agent_id = $1", [agentId]);
    }
    put("updated_at", Date.now());
    await unit.db.query(`UPDATE agents SET ${set.map(([column], i) => `${column} = $${i + 2}`).join(", ")} WHERE id = $1`, [agentId, ...set.map(([, value]) => value)]);

    const moved = change.machineId !== undefined && change.machineId !== row.machine_id;
    if (moved) {
      const runs = await unit.db.query("UPDATE runs SET machine_id = $2 WHERE agent_id = $1 AND status = 'queued' RETURNING *", [agentId, change.machineId]);
      for (const run of runs.rows) await announceRun(unit, workspaceId, runOf(run));
    }
    const switched = (change.waitLimit === false && row.wait_limit) || (change.model !== undefined && change.model !== row.model) || harnessed || moved;
    if (switched) await unhold(unit, agentId, context.tell);
    const now = await rowOf(unit.db, workspaceId, agentId);
    if (change.access !== undefined) requireReached(now, row.access_mode === "public_to" ? (row.access_targets as AccessTarget[]).flatMap((one) => (one.id === undefined ? [] : [one.id])) : []);
    await announce(context, unit, workspaceId, now);
    unit.after(() => context.tell.notify(now.machine_id));
    return agentFor(context, now, sight, false);
  });
}

export async function archiveAgent(context: AgentsContext, workspaceId: string, userId: string, agentId: string): Promise<AgentFull | AgentBrief> {
  return context.feed.write(async (unit) => {
    const { sight, row } = await editable(unit, workspaceId, userId, agentId);
    if (row.archived) throw new Refusal(409, "already_archived", "that agent is already archived");
    await unit.db.query("UPDATE agents SET archived = true, updated_at = $2 WHERE id = $1", [agentId, Date.now()]);
    await cancelAgentRuns(unit, agentId, userId, context.tell);
    await settleApprovals(unit, workspaceId, agentId, { type: "person", id: userId }, false);
    await cancelRequests(unit, workspaceId, "agent_id = $2", [agentId]);
    const now = await rowOf(unit.db, workspaceId, agentId);
    await announce(context, unit, workspaceId, now);
    return agentFor(context, now, sight, false);
  });
}

export async function cancelAllRuns(context: AgentsContext, workspaceId: string, userId: string, agentId: string): Promise<{ cancelled: number }> {
  return context.feed.write(async (unit) => {
    await editable(unit, workspaceId, userId, agentId);
    return { cancelled: await cancelAgentRuns(unit, agentId, userId, context.tell) };
  });
}

export async function restoreAgent(context: AgentsContext, workspaceId: string, userId: string, agentId: string, machineId: string | null): Promise<AgentFull | AgentBrief> {
  return context.feed.write(async (unit) => {
    const { sight, row, owner } = await editable(unit, workspaceId, userId, agentId);
    if (!row.archived) throw new Refusal(409, "not_archived", "that agent is not archived");
    await requireFreeName(unit.db, workspaceId, row.name, agentId);
    const onto = machineId ?? (row.machine_id as string);
    const host = await requireMachine(unit.db, workspaceId, onto, userId);
    const cwd = host === userId ? row.cwd : null;
    await unit.db.query(`UPDATE agents SET archived = false, machine_id = $2, created_by = $3, owner_id = $3, updated_at = $4, cwd = $5${owner ? "" : ", env = NULL, args = NULL"} WHERE id = $1`, [agentId, onto, userId, Date.now(), cwd]);
    if (!owner) await dropAcceptances(unit, [agentId]);
    await settleApprovals(unit, workspaceId, agentId, { type: "person", id: userId }, true);
    const now = await rowOf(unit.db, workspaceId, agentId);
    await announce(context, unit, workspaceId, now);
    return agentFor(context, now, sight, false);
  });
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

async function met(db: pg.PoolClient, sight: Sight, only: string | null): Promise<pg.QueryResultRow[]> {
  const params: unknown[] = [sight.workspaceId, only];
  const seen = taskCondition(sight, params, "t.project_id");
  const { rows } = await db.query(
    `${SELECT} AND ($2::text IS NULL OR a.id = $2) AND EXISTS (SELECT 1 FROM tasks t WHERE t.workspace_id = $1 AND ${seen} ` +
      "AND (t.agent_id = a.id OR EXISTS (SELECT 1 FROM runs r WHERE r.task_id = t.id AND r.agent_id = a.id))) ORDER BY a.created_at, a.id",
    params,
  );
  return rows;
}

const nameOnly = (row: pg.QueryResultRow): { id: string; name: string; avatar: Avatar } => ({ id: row.id, name: row.name, avatar: avatarOf(row) });

export async function listAgents(context: AgentsContext, workspaceId: string, actor: Actor, archived: boolean): Promise<object[]> {
  return transaction(
    context.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (guest(sight)) return (await met(db, sight, null)).map(nameOnly);
      const { rows } = await db.query(`${SELECT} ${archived ? "" : "AND NOT a.archived"} ORDER BY a.created_at, a.id`, [workspaceId]);
      return rows.map((row) => agentFor(context, row, sight, actor.run !== null));
    },
    reading,
  );
}

export async function readAgent(context: AgentsContext, workspaceId: string, actor: Actor, agentId: string): Promise<object> {
  return transaction(
    context.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (guest(sight)) {
        const row = (await met(db, sight, agentId))[0];
        if (row === undefined) throw notFound();
        return nameOnly(row);
      }
      const agent = agentFor(context, await rowOf(db, workspaceId, agentId), sight, actor.run !== null);
      if (!("cwd" in agent)) throw new Refusal(403, "forbidden", "you may not see this agent");
      return agent;
    },
    reading,
  );
}

const EMOJI = ["🤖", "🦊", "🦉", "🐙", "🐝", "🦫", "🐳", "🦔", "🐢", "🦜", "🐧", "🦁", "🐼", "🦩", "🐺", "🦆", "🐸", "🦅", "🐞", "🦦", "🐇", "🦝", "🐬", "🐿️", "🧭", "🔭", "🔧", "🧪", "📚", "🚀"];

export async function suggestAvatar(pool: pg.Pool, workspaceId: string, userId: string): Promise<{ emoji: string }> {
  return transaction(pool, async (db) => {
    need(await requireSight(db, workspaceId, userId), "owner", "admin", "member");
    const used = new Set((await db.query("SELECT avatar_emoji FROM agents WHERE workspace_id = $1 AND NOT archived AND NOT builder AND avatar_emoji IS NOT NULL", [workspaceId])).rows.map((row) => row.avatar_emoji as string));
    const free = EMOJI.filter((one) => !used.has(one));
    const from = free.length > 0 ? free : EMOJI;
    return { emoji: from[randomInt(from.length)]! };
  });
}

export async function setAvatar(context: AgentsContext, workspaceId: string, userId: string, agentId: string, bytes: Buffer | null): Promise<void> {
  await context.feed.write(async (unit) => {
    await editable(unit, workspaceId, userId, agentId);
    if (bytes === null) await unit.db.query("DELETE FROM agent_avatars WHERE agent_id = $1", [agentId]);
    else {
      await keepImage(unit.db, "agent_avatars", "agent_id", agentId, bytes);
      await unit.db.query("UPDATE agents SET avatar_emoji = NULL WHERE id = $1", [agentId]);
    }
    await unit.db.query("UPDATE agents SET updated_at = $2 WHERE id = $1", [agentId, Date.now()]);
    await announce(context, unit, workspaceId, await rowOf(unit.db, workspaceId, agentId));
  });
}

export async function readAvatar(context: AgentsContext, workspaceId: string, actor: Actor, agentId: string): Promise<{ type: string; etag: string; bytes: Buffer }> {
  return transaction(
    context.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (guest(sight) && (await met(db, sight, agentId)).length === 0) throw notFound();
      const { rows } = await db.query("SELECT v.type, v.etag, v.bytes FROM agent_avatars v JOIN agents a ON a.id = v.agent_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId]);
      if (rows[0] === undefined) throw notFound();
      return rows[0];
    },
    reading,
  );
}

async function owned(db: pg.PoolClient, sight: Sight, agentId: string): Promise<pg.QueryResultRow> {
  if (guest(sight)) throw notFound();
  const row = await rowOf(db, sight.workspaceId, agentId);
  if (row.owner_id !== sight.userId) throw new Refusal(403, "forbidden", "only the agent's owner may read or change its environment");
  return row;
}

const audit = (db: pg.PoolClient, workspaceId: string, agentId: string, userId: string, action: string, keys: string[]): Promise<unknown> =>
  db.query("INSERT INTO agent_audit (workspace_id, agent_id, user_id, action, keys, at) VALUES ($1, $2, $3, $4, $5, $6)", [workspaceId, agentId, userId, action, JSON.stringify(keys), Date.now()]);

const unreadable = (): Refusal => new Refusal(500, "secret_unreadable", "the stored environment cannot be opened");

export async function readEnv(context: AgentsContext, workspaceId: string, userId: string, agentId: string): Promise<{ env: Record<string, string>; revision: number }> {
  return transaction(context.pool, async (db) => {
    const row = await owned(db, await requireSight(db, workspaceId, userId), agentId);
    const env = context.vault.env(workspaceId, agentId, row.env);
    if (env === null) throw unreadable();
    await audit(db, workspaceId, agentId, userId, "env_revealed", Object.keys(env));
    return { env, revision: row.env_revision };
  });
}

export const ENV_KEYS = 100;
export const ENV_BYTES = 64 * 1024;

const tooLarge = (env: Record<string, string>): boolean =>
  Object.keys(env).length > ENV_KEYS || Object.entries(env).reduce((sum, [key, value]) => sum + Buffer.byteLength(key) + Buffer.byteLength(value), 0) > ENV_BYTES;

export function requireEnvSize(env: Record<string, string>): void {
  if (tooLarge(env)) throw badRequest(`an environment is at most ${ENV_KEYS} keys and 64 KiB`);
}

async function writeEnv(context: AgentsContext, unit: Unit, workspaceId: string, userId: string, row: pg.QueryResultRow, env: Record<string, string>): Promise<number> {
  const stored = Object.keys(env).length === 0 ? null : context.vault.seal(workspaceId, row.id, "env", env);
  const { rows } = await unit.db.query("UPDATE agents SET env = $2, env_revision = env_revision + 1, updated_at = $3 WHERE id = $1 RETURNING env_revision", [row.id, stored, Date.now()]);
  await audit(unit.db, workspaceId, row.id, userId, "env_updated", Object.keys(env));
  await unhold(unit, row.id, context.tell);
  await announce(context, unit, workspaceId, await rowOf(unit.db, workspaceId, row.id));
  return rows[0].env_revision;
}

export async function replaceEnv(context: AgentsContext, workspaceId: string, userId: string, agentId: string, wanted: Record<string, string>, revision: number): Promise<{ keys: string[]; revision: number }> {
  return context.feed.write(async (unit) => {
    const row = await owned(unit.db, await enter(unit, workspaceId, userId), agentId);
    if (row.env_revision !== revision) throw new Refusal(409, "revision_conflict", "the environment was changed by somebody else", { revision: row.env_revision });
    const held = context.vault.env(workspaceId, agentId, row.env);
    if (held === null && Object.values(wanted).includes("****")) throw unreadable();
    const env = Object.fromEntries(
      Object.entries(wanted).flatMap(([key, value]): [string, string][] => {
        if (value !== "****") return [[key, value]];
        return held !== null && Object.hasOwn(held, key) ? [[key, held[key] as string]] : [];
      }),
    );
    requireEnvSize(env);
    return { keys: Object.keys(env), revision: await writeEnv(context, unit, workspaceId, userId, row, env) };
  });
}

export interface BatchResult {
  agentId: string;
  result: "updated" | "unchanged" | "skipped" | "failed";
  reason?: "not_found" | "forbidden" | "error";
}

export async function batchEnv(context: AgentsContext, workspaceId: string, userId: string, agentIds: string[], set: Record<string, string>, unset: string[], dry: boolean): Promise<{ results: BatchResult[] }> {
  const results: BatchResult[] = [];
  for (const agentId of agentIds) {
    try {
      results.push(
        await context.feed.write(async (unit): Promise<BatchResult> => {
          const sight = await enter(unit, workspaceId, userId);
          const row = (await unit.db.query(`${SELECT} AND a.id = $2`, [workspaceId, agentId])).rows[0];
          if (row === undefined || guest(sight)) return { agentId, result: "skipped", reason: "not_found" };
          if (row.owner_id !== userId) return { agentId, result: "skipped", reason: "forbidden" };
          const held = context.vault.env(workspaceId, agentId, row.env);
          if (held === null) return { agentId, result: "failed", reason: "error" };
          const env = Object.fromEntries([...Object.entries(held).filter(([key]) => !unset.includes(key) && !Object.hasOwn(set, key)), ...Object.entries(set)]);
          if (tooLarge(env)) return { agentId, result: "failed", reason: "error" };
          const changed = Object.keys(env).length !== Object.keys(held).length || Object.entries(env).some(([key, value]) => held[key] !== value);
          if (!changed) return { agentId, result: "unchanged" };
          if (!dry) await writeEnv(context, unit, workspaceId, userId, row, env);
          return { agentId, result: "updated" };
        }),
      );
    } catch (error) {
      if (error instanceof Refusal && error.status === 404) throw error;
      results.push({ agentId, result: "failed", reason: "error" });
    }
  }
  return { results };
}

export interface Machine {
  id: string;
  name: string;
  online: boolean;
  harnesses: TeamHarness[];
  mine: boolean;
  ownerName: string;
  offlineSince: number | null;
  takesSettings: boolean;
  usable: boolean;
  access?: TeamMachineAccess;
  chosenOnly?: true;
  disk?: { free: number; total: number; held: boolean } | null;
}

const MACHINE =
  "SELECT m.id, m.name, m.owner_id, m.harnesses, m.settings, m.seen_at, m.lost_at, m.disk, COALESCE(p.name, '') AS owner_name FROM machines m LEFT JOIN people p ON p.id = m.owner_id";

const machineOf = (row: pg.QueryResultRow, userId: string, online: Online, staff = false, usable = true): Machine => ({
  id: row.id,
  name: row.name,
  online: online(row.id),
  harnesses: row.harnesses,
  mine: row.owner_id === userId,
  ownerName: row.owner_name,
  offlineSince: online(row.id) ? null : Number(row.lost_at ?? row.seen_at),
  takesSettings: row.settings,
  usable,
  ...(staff || row.owner_id === userId ? { disk: row.disk } : {}),
});

export async function listMachines(pool: pg.Pool, workspaceId: string, userId: string, online: Online): Promise<Machine[]> {
  return transaction(pool, async (db) => {
    const sight = await requireSight(db, workspaceId, userId);
    if (guest(sight)) return [];
    const usable = usesMachine("$2", "m.id", "$1");
    const { rows } = await db.query(
      `SELECT m.id, ${usable} AS may_use, s.mode AS share_mode, s.user_ids AS share_ids FROM machines m LEFT JOIN machine_shares s ON s.machine_id = m.id AND s.workspace_id = $1 ` +
        `WHERE m.removed_at IS NULL AND (m.owner_id = $2 OR ${usable} OR m.id IN (SELECT machine_id FROM agents WHERE workspace_id = $1 AND NOT archived AND NOT builder))`,
      [workspaceId, userId],
    );
    const held = new Map(rows.map((row) => [row.id as string, row]));
    const shown = await db.query(`${MACHINE} WHERE m.id = ANY($1) ORDER BY m.name, m.id`, [[...held.keys()]]);
    return shown.rows.map((row) => {
      const share = held.get(row.id)!;
      const machine = machineOf(row, userId, online, administers(sight), share.may_use);
      if (machine.mine) return { ...machine, access: { mode: share.share_mode ?? "private", userIds: share.share_ids ?? [] } };
      return share.share_mode === "people" && share.may_use ? { ...machine, chosenOnly: true as const } : machine;
    });
  });
}

export async function renameMachine(pool: pg.Pool, machineId: string, userId: string, name: string, online: Online): Promise<Machine> {
  const changed = await pool.query("UPDATE machines SET name = $3 WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL", [machineId, userId, name]);
  if (changed.rowCount === 0) throw notFound();
  const row = (await pool.query(`${MACHINE} WHERE m.id = $1`, [machineId])).rows[0];
  return machineOf(row, userId, online);
}
