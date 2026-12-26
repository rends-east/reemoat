import { createHash } from "node:crypto";
import type pg from "pg";
import type { TeamClaimedSkill } from "@reemoat/protocol";
import type { Actor } from "./actor.js";
import { linkState, settleApprovals, type LinkState } from "./consent.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { mentionedSkills } from "./mentions.js";
import { notFound, Refusal } from "./refusal.js";
import { guest, need, requireSight, sightOf, type Sight } from "./sight.js";
import { seesSkill, skillFiles, viewer, type Viewer } from "./skills.js";

/** The skills of an agent: giving and accepting them, and what a run of it gets. */

const SKILLS_MAX = 50;
const RUN_BYTES = 32 * 1024 * 1024;

export interface SkillLink {
  agentId: string;
  skillId: string;
  name: string;
  enabled: boolean;
  state: LinkState;
  content?: number;
  accepted?: number | null;
  restricted?: true;
}

const LINKS = "SELECT l.*, s.name, s.content, s.visibility, s.people, s.created_by FROM agent_skills l JOIN skills s ON s.id = l.skill_id WHERE l.agent_id = $1";

async function agentRow(db: pg.PoolClient, sight: Sight, agentId: string): Promise<{ ownerId: string }> {
  if (guest(sight)) throw new Refusal(403, "forbidden", "your role does not allow this");
  const row = (await db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, sight.workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return { ownerId: row.owner_id };
}

function linkOf(row: pg.QueryResultRow, ownerId: string, sees: boolean): SkillLink {
  const link = { agentId: row.agent_id, skillId: row.skill_id, name: row.name, enabled: row.enabled, state: linkState(row, ownerId) };
  return sees ? { ...link, content: row.content, accepted: row.accepted_by === ownerId ? row.accepted : null } : { ...link, restricted: true };
}

async function linksOf(db: pg.PoolClient, view: Viewer, agentId: string, ownerId: string): Promise<SkillLink[]> {
  const { rows } = await db.query(`${LINKS} ORDER BY s.name, s.id`, [agentId]);
  // The owner of the machine is who accepts, so reads what they are asked about.
  return rows.map((row) => linkOf(row, ownerId, view.sight.userId === ownerId || view.sees({ ...row, id: row.skill_id })));
}

export async function agentSkills(pool: pg.Pool, workspaceId: string, actor: Actor, agentId: string): Promise<SkillLink[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, actor.userId);
      const { ownerId } = await agentRow(db, sight, agentId);
      return linksOf(db, await viewer(db, sight, actor), agentId, ownerId);
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

interface Managed {
  unit: Unit;
  view: Viewer;
  ownerId: string;
  /** The caller owns the agent's machine, so what they give is accepted. */
  owner: boolean;
}

/** A write by one who manages the agent: its machine's owner, or the workspace's owner or an admin. */
function manage<T>(feed: Feed, workspaceId: string, actor: Actor, agentId: string, work: (held: Managed) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, actor.userId);
    const { ownerId } = await agentRow(unit.db, sight, agentId);
    const owner = ownerId === actor.userId;
    if (!owner) need(sight, "owner", "admin");
    return work({ unit, view: await viewer(unit.db, sight, actor), ownerId, owner });
  });
}

async function changed(held: Managed, actor: Actor, agentId: string, turned: boolean): Promise<void> {
  const workspaceId = held.view.sight.workspaceId;
  await settleApprovals(held.unit, workspaceId, agentId, { type: "person", id: actor.userId }, turned);
  await held.unit.emit(workspaceId, "extensions.changed", { agentId }, { staff: true });
}

/** `keep` leaves the links already there; without it the given ones are all there are. */
export async function giveSkills(feed: Feed, workspaceId: string, actor: Actor, agentId: string, skillIds: string[], keep: boolean): Promise<SkillLink[]> {
  return manage(feed, workspaceId, actor, agentId, async (held) => {
    const { db } = held.unit;
    const before = new Set((await db.query("SELECT skill_id FROM agent_skills WHERE agent_id = $1", [agentId])).rows.map((row) => row.skill_id as string));
    const wanted = [...new Set(skillIds)];
    const fresh = wanted.filter((id) => !before.has(id));
    const found = (await db.query("SELECT * FROM skills WHERE workspace_id = $1 AND id = ANY($2)", [workspaceId, fresh])).rows;
    if (found.length !== fresh.length || !found.every((row) => held.view.sees(row))) throw notFound();
    if ((keep ? before.size : wanted.length - fresh.length) + fresh.length > SKILLS_MAX) throw new Refusal(409, "too_many_skills", `an agent has at most ${SKILLS_MAX} skills`);
    const gone = keep ? 0 : ((await db.query("DELETE FROM agent_skills WHERE agent_id = $1 AND skill_id <> ALL($2)", [agentId, wanted])).rowCount ?? 0);
    for (const row of found) {
      await db.query("INSERT INTO agent_skills (workspace_id, agent_id, skill_id, accepted, accepted_by) VALUES ($1, $2, $3, $4, $5)", [
        workspaceId,
        agentId,
        row.id,
        held.owner ? row.content : null,
        held.owner ? actor.userId : null,
      ]);
    }
    if (found.length > 0 || gone > 0) await changed(held, actor, agentId, found.length > 0 && !held.owner);
    return linksOf(db, held.view, agentId, held.ownerId);
  });
}

export async function takeSkill(feed: Feed, workspaceId: string, actor: Actor, agentId: string, skillId: string): Promise<void> {
  await manage(feed, workspaceId, actor, agentId, async (held) => {
    const gone = await held.unit.db.query("DELETE FROM agent_skills WHERE agent_id = $1 AND skill_id = $2", [agentId, skillId]);
    if (gone.rowCount !== 0) await changed(held, actor, agentId, false);
  });
}

async function linkRow(db: pg.PoolClient, agentId: string, skillId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${LINKS} AND l.skill_id = $2`, [agentId, skillId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

export async function enableSkill(feed: Feed, workspaceId: string, actor: Actor, agentId: string, skillId: string, enabled: boolean): Promise<SkillLink> {
  return manage(feed, workspaceId, actor, agentId, async (held) => {
    const before = await linkRow(held.unit.db, agentId, skillId);
    const sees = held.owner || held.view.sees({ ...before, id: skillId });
    if (enabled && !sees) throw new Refusal(403, "skill_access_denied", "you may not see this skill");
    if (before.enabled !== enabled) {
      await held.unit.db.query("UPDATE agent_skills SET enabled = $3 WHERE agent_id = $1 AND skill_id = $2", [agentId, skillId, enabled]);
    }
    const row = await linkRow(held.unit.db, agentId, skillId);
    if (before.enabled !== enabled) await changed(held, actor, agentId, ["pending", "changed"].includes(linkState(row, held.ownerId)));
    return linkOf(row, held.ownerId, sees);
  });
}

export async function acceptSkill(feed: Feed, workspaceId: string, actor: Actor, agentId: string, skillId: string, content: number): Promise<SkillLink> {
  return manage(feed, workspaceId, actor, agentId, async (held) => {
    if (!held.owner) throw new Refusal(403, "forbidden", "only the owner of the agent's machine accepts what it is given");
    const before = await linkRow(held.unit.db, agentId, skillId);
    if (before.content !== content) throw new Refusal(409, "revision_conflict", "the skill has changed since it was read", { expected: content, current: before.content });
    await held.unit.db.query("UPDATE agent_skills SET accepted = $3, accepted_by = $4 WHERE agent_id = $1 AND skill_id = $2", [agentId, skillId, content, actor.userId]);
    await changed(held, actor, agentId, false);
    return linkOf(await linkRow(held.unit.db, agentId, skillId), held.ownerId, true);
  });
}

/** Skills a person named in what started the run: a comment of its plan, or the chat message it answers. */
async function picks(db: pg.PoolClient, run: pg.QueryResultRow): Promise<Map<string, Set<string>>> {
  const comments = [...(run.plan as string[]), ...(run.trigger_id === null ? [] : [run.trigger_id as string])];
  const { rows } = await db.query(
    "SELECT author_id AS by, text FROM comments WHERE id = ANY($1) AND workspace_id = $3 AND author_type = 'person' AND NOT deleted " +
      "UNION ALL SELECT c.user_id, m.text FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $2 AND m.author = 'person'",
    [comments, run.message_id, run.workspace_id],
  );
  const found = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const skillId of mentionedSkills(row.text)) found.set(skillId, (found.get(skillId) ?? new Set()).add(row.by as string));
  }
  return found;
}

/** What the run keeps of its claim: also which owner picked a skill for it themselves. */
type KeptSkill = TeamClaimedSkill & { pickedByOwner?: string };

/** The skills a run of this claim is given: the accepted ones, and those picked for it. */
export async function claimedSkills(db: pg.PoolClient, run: pg.QueryResultRow): Promise<{ skills: TeamClaimedSkill[]; kept: KeptSkill[] } | { code: string; message: string }> {
  const owner = run.owner_id as string;
  const picked = await picks(db, run);
  const { rows } = await db.query(
    "SELECT s.*, l.enabled, l.accepted, l.accepted_by FROM skills s LEFT JOIN agent_skills l ON l.skill_id = s.id AND l.agent_id = $2 " +
      "WHERE s.workspace_id = $1 AND (l.agent_id IS NOT NULL OR s.id = ANY($3)) ORDER BY s.name, s.id",
    [run.workspace_id, run.agent_id, [...picked.keys()]],
  );
  const sights = new Map<string, Sight | null>();
  const sees = async (userId: string, skill: pg.QueryResultRow): Promise<boolean> => {
    if (!sights.has(userId)) sights.set(userId, await sightOf(db, run.workspace_id, userId));
    const sight = sights.get(userId)!;
    return sight !== null && seesSkill(sight, skill);
  };
  const skills: TeamClaimedSkill[] = [];
  const kept: KeptSkill[] = [];
  let total = 0;
  for (const row of rows) {
    const active = row.enabled !== null && linkState(row, owner) === "active";
    const pickers: string[] = [];
    for (const person of picked.get(row.id) ?? []) {
      if (!(await sees(person, row))) continue;
      if (row.visibility === "members" && !((await sees(owner, row)) && (await sees(run.started_by, row)))) continue;
      pickers.push(person);
    }
    if (!active && pickers.length === 0) continue;
    const textOnly = !active && !pickers.includes(owner);
    const files = textOnly ? [] : (await skillFiles(db, row.id)).map(({ path, content }) => ({ path, content }));
    const bytes = files.reduce((sum, file) => sum + Buffer.byteLength(file.content), Buffer.byteLength(row.body));
    total += bytes;
    if (total > RUN_BYTES) return { code: "skills_too_large", message: "the agent's skills are more than 32 MiB together" };
    const sha256 = createHash("sha256").update(JSON.stringify([row.body, files])).digest("hex");
    const skill = { id: row.id, name: row.name, description: row.description, revision: row.revision, sha256, bytes, picked: pickers.length > 0, textOnly };
    skills.push(skill);
    kept.push(pickers.includes(owner) ? { ...skill, pickedByOwner: owner } : skill);
  }
  return { skills, kept };
}

/** One skill of a claim, as it reads now: what the machine's owner has not accepted goes only where it was picked. */
export async function runSkill(pool: pg.Pool, actor: Actor, runId: string, skillId: string): Promise<object> {
  if (actor.run === null || actor.run.id !== runId) throw new Refusal(403, "forbidden", "a run's skills are for that run alone");
  const { agentId, workspaceId, ownerId } = actor.run;
  return transaction(
    pool,
    async (db) => {
      const run = (await db.query("SELECT skills FROM runs WHERE id = $1", [runId])).rows[0];
      const named = (run?.skills as KeptSkill[] | null)?.find((one) => one.id === skillId);
      const skill = (await db.query("SELECT name, description, body, content FROM skills WHERE id = $1 AND workspace_id = $2", [skillId, workspaceId])).rows[0];
      if (named === undefined || skill === undefined) throw notFound();
      const link = (await db.query("SELECT enabled, accepted, accepted_by FROM agent_skills WHERE agent_id = $1 AND skill_id = $2", [agentId, skillId])).rows[0];
      const active = link !== undefined && linkState({ ...link, content: skill.content }, ownerId) === "active";
      if (!active && !named.picked) throw notFound();
      const whole = active || named.pickedByOwner === ownerId;
      const files = whole ? (await skillFiles(db, skillId)).map(({ path, content }) => ({ path, content })) : [];
      return { name: skill.name, description: skill.description, text: skill.body, files };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
