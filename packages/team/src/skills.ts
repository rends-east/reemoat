import { createHash } from "node:crypto";
import type pg from "pg";
import { actorSight, authorOf, enterActor, type Actor } from "./actor.js";
import { settleApprovals } from "./consent.js";
import { transaction } from "./db.js";
import type { Feed, Unit } from "./feed.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, sightOf, type Sight } from "./sight.js";
import { TooBig, Unreadable, zipEntries } from "./zip.js";

/** The workspace's skills: who sees and changes each, its files and its versions. */

export const MAIN_FILE = "SKILL.md";
const FILE_BYTES = 1024 * 1024;
const FILES_BYTES = 8 * 1024 * 1024;
const FILES_MAX = 512;
const NAME_MAX = 200;
const DESCRIPTION_MAX = 4_000;
const PATH_MAX = 1_024;
const SEGMENT_BYTES = 200;
const PEOPLE_MAX = 1_000;
const SKILLS_MAX = 500;
const ARCHIVE_ENTRIES = 2_000;
const ARCHIVE_BYTES = 16 * 1024 * 1024;
const RENAMES = 50;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export const VISIBILITIES = ["workspace", "members"] as const;
export const CONFLICTS = ["fail", "skip", "overwrite", "rename"] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export type Conflict = (typeof CONFLICTS)[number];

export interface File {
  path: string;
  content: string;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  visibility: Visibility;
  people: string[];
  source: { type: string; url?: string; path?: string };
  createdBy: string;
  revision: number;
  content: number;
  createdAt: number;
  updatedAt: number;
  may: { change: boolean; delete: boolean };
}

export interface SkillFields {
  name?: string;
  description?: string;
  text?: string;
  files?: File[];
  visibility?: Visibility;
  people?: string[];
  baseRevision?: number;
}

export interface Skipped {
  path: string;
  why: string;
}

const size = (text: string): number => Buffer.byteLength(text);
const tooLarge = (what: string): Refusal => new Refusal(413, "payload_too_large", what);
const nameTaken = (): Refusal => new Refusal(409, "skill_name_taken", "another skill here has that name");
const denied = (): Refusal => new Refusal(403, "skill_access_denied", "you may not see this skill");
const forbidden = (message = "your role does not allow this"): Refusal => new Refusal(403, "forbidden", message);

/** Null for a path that is not a plain relative one. */
export function skillPath(path: string): string | null {
  if (path.length === 0 || path.length > PATH_MAX || path.includes("\\") || path.includes("\u0000") || /^[A-Za-z]:/.test(path)) return null;
  const parts = clean(path).split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== ".." && size(part) <= SEGMENT_BYTES) ? parts.join("/") : null;
}

const isMain = (path: string): boolean => path.toLowerCase() === MAIN_FILE.toLowerCase();

/** Checked paths, the main file's own left out; two that one machine would write as one are refused. */
function filesOf(files: File[]): File[] {
  const seen = new Set<string>();
  const out: File[] = [];
  for (const file of files) {
    const path = skillPath(file.path);
    if (path === null) throw badRequest("a file's path is relative, with `/`, and without `.`, `..` or empty parts");
    if (isMain(path)) continue;
    if (seen.has(path.toLowerCase())) throw badRequest("two files have one path");
    seen.add(path.toLowerCase());
    out.push({ path, content: clean(file.content) });
  }
  for (const path of seen) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i += 1) {
      if (seen.has(parts.slice(0, i).join("/")) || parts.slice(0, i).join("/") === MAIN_FILE.toLowerCase()) throw badRequest("a file's path runs through another file");
    }
  }
  return out;
}

function checked(next: Snapshot): Snapshot {
  if (next.name.length < 1 || next.name.length > NAME_MAX) throw badRequest(`name must be 1 to ${NAME_MAX} characters`);
  if (next.description.length > DESCRIPTION_MAX) throw badRequest(`description must be at most ${DESCRIPTION_MAX} characters`);
  if (size(next.body) > FILE_BYTES || next.files.some((file) => size(file.content) > FILE_BYTES)) throw tooLarge("a skill's file is at most 1 MiB");
  if (next.files.length > FILES_MAX) throw tooLarge(`a skill has at most ${FILES_MAX} files`);
  if (next.files.reduce((sum, file) => sum + size(file.content), 0) > FILES_BYTES) throw tooLarge("a skill's files are at most 8 MiB in all");
  return next;
}

interface Snapshot {
  name: string;
  description: string;
  body: string;
  files: File[];
}

const byPath = (a: File, b: File): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const fingerprint = (one: Snapshot): string => JSON.stringify([one.name, one.description, one.body, [...one.files].sort(byPath).map((file) => [file.path, file.content])]);

export async function skillFiles(db: pg.PoolClient, skillId: string): Promise<(File & { id: string })[]> {
  const { rows } = await db.query("SELECT id, path, content FROM skill_files WHERE skill_id = $1", [skillId]);
  return (rows as (File & { id: string })[]).sort(byPath);
}

/** Who asks about skills, and what that opens. */
export interface Viewer {
  sight: Sight;
  sees(row: pg.QueryResultRow): boolean;
  changes(row: pg.QueryResultRow): boolean;
}

const staff = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";
export const seesSkill = (sight: Sight, row: pg.QueryResultRow): boolean =>
  !guest(sight) && (row.visibility === "workspace" || row.created_by === sight.userId || (row.people as string[]).includes(sight.userId) || staff(sight));

export async function viewer(db: pg.PoolClient, sight: Sight, actor: Actor): Promise<Viewer> {
  if (guest(sight)) throw forbidden();
  const changes = (row: pg.QueryResultRow): boolean => row.created_by === actor.userId || staff(sight);
  if (actor.run === null) return { sight, changes, sees: (row) => seesSkill(sight, row) };
  // An agent sees what is open, what its agent was given, and what both people behind the run see.
  const behind = [await sightOf(db, sight.workspaceId, actor.userId), await sightOf(db, sight.workspaceId, actor.run.ownerId)];
  const given = new Set((await db.query("SELECT skill_id FROM agent_skills WHERE agent_id = $1", [actor.run.agentId])).rows.map((row) => row.skill_id as string));
  return { sight, changes, sees: (row) => row.visibility === "workspace" || given.has(row.id) || behind.every((one) => one !== null && seesSkill(one, row)) };
}

function skillOf(row: pg.QueryResultRow, view: Viewer): Skill {
  const may = view.changes(row);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    people: row.people,
    source: row.source,
    createdBy: row.created_by,
    revision: row.revision,
    content: row.content,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    may: { change: may, delete: may },
  };
}

async function fullOf(db: pg.PoolClient, row: pg.QueryResultRow, view: Viewer): Promise<object> {
  return { ...skillOf(row, view), text: row.body, files: await skillFiles(db, row.id) };
}

async function rowOf(db: pg.PoolClient, workspaceId: string, skillId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query("SELECT * FROM skills WHERE id = $1 AND workspace_id = $2", [skillId, workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

/** A skill the caller may read: also the one an owner of a machine is asked to accept for an agent there. */
async function readable(db: pg.PoolClient, view: Viewer, actor: Actor, skillId: string): Promise<pg.QueryResultRow> {
  const row = await rowOf(db, view.sight.workspaceId, skillId);
  if (view.sees(row)) return row;
  const asked =
    actor.run === null &&
    (await db.query("SELECT 1 FROM agent_skills l JOIN agents a ON a.id = l.agent_id JOIN machines h ON h.id = a.machine_id WHERE l.skill_id = $1 AND h.owner_id = $2 LIMIT 1", [skillId, actor.userId])).rowCount !== 0;
  if (!asked) throw denied();
  return row;
}

function read<T>(pool: pg.Pool, workspaceId: string, actor: Actor, work: (db: pg.PoolClient, view: Viewer) => Promise<T>): Promise<T> {
  return transaction(pool, async (db) => work(db, await viewer(db, await actorSight(db, workspaceId, actor), actor)), reading);
}

function write<T>(feed: Feed, workspaceId: string, actor: Actor, work: (unit: Unit, view: Viewer) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => work(unit, await viewer(unit.db, await enterActor(unit, workspaceId, actor), actor)));
}

export const listSkills = (pool: pg.Pool, workspaceId: string, actor: Actor): Promise<Skill[]> =>
  read(pool, workspaceId, actor, async (db, view) => {
    const { rows } = await db.query("SELECT * FROM skills WHERE workspace_id = $1 ORDER BY name, id", [workspaceId]);
    return rows.filter((row) => view.sees(row)).map((row) => skillOf(row, view));
  });

const measured = (content: string): { bytes: number; sha256: string } => ({ bytes: size(content), sha256: createHash("sha256").update(content).digest("hex") });

export const readSkill = (pool: pg.Pool, workspaceId: string, actor: Actor, skillId: string, metadata: boolean): Promise<object> =>
  read(pool, workspaceId, actor, async (db, view) => {
    const row = await readable(db, view, actor, skillId);
    if (!metadata) return fullOf(db, row, view);
    const files = (await skillFiles(db, skillId)).map(({ id, path, content }) => ({ id, path, ...measured(content) }));
    return { ...skillOf(row, view), ...measured(row.body), files };
  });

/** The list as `members` asks for it, or as it stands; only non-guest members are ever on it. */
async function audience(
  db: pg.PoolClient,
  workspaceId: string,
  creator: string,
  now: { visibility: Visibility; people: string[] },
  wanted: { visibility?: Visibility; people?: string[] },
): Promise<{ visibility: Visibility; people: string[] }> {
  const visibility = wanted.visibility ?? now.visibility;
  if (wanted.people === undefined) return { visibility, people: visibility === "members" && now.visibility === "members" ? now.people : [] };
  if (visibility !== "members") throw badRequest("people go with visibility `members`");
  const people = [...new Set(wanted.people)];
  if (people.length > PEOPLE_MAX) throw badRequest(`people are at most ${PEOPLE_MAX}`);
  const found = await db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = ANY($2) AND role <> 'guest'", [workspaceId, people]);
  if (found.rowCount !== people.length) throw badRequest("people must be members of this workspace, not guests");
  return { visibility, people: people.filter((one) => one !== creator) };
}

async function holderOf(db: pg.PoolClient, workspaceId: string, name: string, but = ""): Promise<pg.QueryResultRow | undefined> {
  return (await db.query("SELECT * FROM skills WHERE workspace_id = $1 AND name = $2 AND id <> $3", [workspaceId, name, but])).rows[0];
}

async function announce(unit: Unit, workspaceId: string, kind: "skill.changed" | "skill.deleted", skillId: string): Promise<void> {
  await unit.emit(workspaceId, kind, { id: skillId }, { staff: true });
}

async function writeFiles(db: pg.PoolClient, skillId: string, files: File[]): Promise<void> {
  const held = new Map((await skillFiles(db, skillId)).map((file) => [file.path, file.id]));
  await db.query("DELETE FROM skill_files WHERE skill_id = $1", [skillId]);
  if (files.length === 0) return;
  const rows = files.map((file) => ({ id: held.get(file.path) ?? newId("sf"), ...file }));
  await db.query("INSERT INTO skill_files (id, skill_id, path, content) SELECT f.id, $1, f.path, f.content FROM json_to_recordset($2::json) AS f(id text, path text, content text)", [skillId, JSON.stringify(rows)]);
}

async function writeVersion(unit: Unit, skillId: string, content: number, one: Snapshot, action: string, from: number | null, by: string): Promise<void> {
  await unit.db.query(
    "INSERT INTO skill_versions (skill_id, number, action, from_number, by_id, at, name, description, body, files, content) " +
      "SELECT $1, COALESCE(max(number), 0) + 1, $2, $3, $4, $5, $6, $7, $8, $9, $10 FROM skill_versions WHERE skill_id = $1",
    [skillId, action, from, by, Date.now(), one.name, one.description, one.body, JSON.stringify(one.files), content],
  );
}

async function insert(unit: Unit, workspaceId: string, actor: Actor, next: Snapshot, seen: { visibility: Visibility; people: string[] }, source: Skill["source"], action: string): Promise<pg.QueryResultRow> {
  checked(next);
  const count = (await unit.db.query("SELECT count(*)::int AS n FROM skills WHERE workspace_id = $1", [workspaceId])).rows[0].n as number;
  if (count >= SKILLS_MAX) throw new Refusal(409, "too_many_skills", `a workspace holds at most ${SKILLS_MAX} skills`);
  if ((await holderOf(unit.db, workspaceId, next.name)) !== undefined) throw nameTaken();
  const id = newId("sk");
  const now = Date.now();
  const { rows } = await unit.db.query(
    "INSERT INTO skills (id, workspace_id, name, description, body, visibility, people, source, created_by, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING *",
    [id, workspaceId, next.name, next.description, next.body, seen.visibility, seen.people, JSON.stringify(source), actor.userId, now],
  );
  await writeFiles(unit.db, id, next.files);
  await writeVersion(unit, id, rows[0].content, next, action, null, actor.userId);
  await announce(unit, workspaceId, "skill.changed", id);
  return rows[0];
}

/** Those agents' rows in an inbox, and their links, after a change of what they read. */
async function touched(unit: Unit, workspaceId: string, skillId: string, actor: Actor, turned: boolean): Promise<string[]> {
  const { rows } = await unit.db.query("SELECT agent_id, enabled, accepted, accepted_by FROM agent_skills WHERE skill_id = $1", [skillId]);
  const content = (await unit.db.query("SELECT content FROM skills WHERE id = $1", [skillId])).rows[0]?.content;
  for (const link of rows) {
    await settleApprovals(unit, workspaceId, link.agent_id, authorOf(actor), turned && link.enabled && link.accepted !== content);
    await unit.emit(workspaceId, "extensions.changed", { agentId: link.agent_id }, { staff: true });
  }
  return rows.map((row) => row.agent_id as string);
}

/** Every change of a skill that is there: its revision always, its content only with what an agent reads. */
async function save(
  unit: Unit,
  workspaceId: string,
  actor: Actor,
  row: pg.QueryResultRow,
  change: Partial<Snapshot> & { visibility?: Visibility; people?: string[] },
  action: string,
  from: number | null = null,
): Promise<pg.QueryResultRow> {
  const held: Snapshot = { name: row.name, description: row.description, body: row.body, files: (await skillFiles(unit.db, row.id)).map(({ path, content }) => ({ path, content })) };
  const next: Snapshot = { name: change.name ?? held.name, description: change.description ?? held.description, body: change.body ?? held.body, files: change.files ?? held.files };
  const changed = fingerprint(next) !== fingerprint(held);
  if (changed) checked(next);
  if (next.name !== held.name && (await holderOf(unit.db, workspaceId, next.name, row.id)) !== undefined) throw nameTaken();
  const seen = await audience(unit.db, workspaceId, row.created_by, { visibility: row.visibility, people: row.people }, change);
  const { rows } = await unit.db.query(
    "UPDATE skills SET name = $2, description = $3, body = $4, visibility = $5, people = $6, revision = revision + 1, content = content + $7, updated_at = $8 WHERE id = $1 RETURNING *",
    [row.id, next.name, next.description, next.body, seen.visibility, seen.people, changed ? 1 : 0, Date.now()],
  );
  if (changed) {
    await writeFiles(unit.db, row.id, next.files);
    await writeVersion(unit, row.id, rows[0].content, next, action, from, actor.userId);
    // A person's own edit is their consent for the agents on their machines; an agent's token gives none.
    if (actor.run === null) {
      await unit.db.query(
        "UPDATE agent_skills l SET accepted = $3, accepted_by = $2 FROM agents a JOIN machines h ON h.id = a.machine_id WHERE l.skill_id = $1 AND a.id = l.agent_id AND h.owner_id = $2",
        [row.id, actor.userId, rows[0].content],
      );
    }
    await touched(unit, workspaceId, row.id, actor, true);
  }
  await announce(unit, workspaceId, "skill.changed", row.id);
  return rows[0];
}

/** The skill, for a change by somebody who may make it, from the revision they read if they say one. */
async function changeable(unit: Unit, view: Viewer, skillId: string, baseRevision?: number): Promise<pg.QueryResultRow> {
  const row = await rowOf(unit.db, view.sight.workspaceId, skillId);
  if (!view.sees(row)) throw denied();
  if (!view.changes(row)) throw forbidden("only its creator, the workspace's owner or an admin may change a skill");
  if (baseRevision !== undefined && baseRevision !== row.revision) {
    throw new Refusal(409, "revision_conflict", "the skill has changed since it was read", { expected: baseRevision, current: row.revision });
  }
  return row;
}

export const createSkill = (feed: Feed, workspaceId: string, actor: Actor, wanted: SkillFields): Promise<object> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    const seen = await audience(unit.db, workspaceId, actor.userId, { visibility: "workspace", people: [] }, wanted);
    const next: Snapshot = { name: wanted.name ?? "", description: wanted.description ?? "", body: wanted.text ?? "", files: filesOf(wanted.files ?? []) };
    return fullOf(unit.db, await insert(unit, workspaceId, actor, next, seen, { type: "manual" }, "create"), view);
  });

export const changeSkill = (feed: Feed, workspaceId: string, actor: Actor, skillId: string, wanted: SkillFields): Promise<object> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    const row = await changeable(unit, view, skillId, wanted.baseRevision);
    const change = {
      ...(wanted.name === undefined ? {} : { name: wanted.name }),
      ...(wanted.description === undefined ? {} : { description: wanted.description }),
      ...(wanted.text === undefined ? {} : { body: wanted.text }),
      ...(wanted.files === undefined ? {} : { files: filesOf(wanted.files) }),
      ...(wanted.visibility === undefined ? {} : { visibility: wanted.visibility }),
      ...(wanted.people === undefined ? {} : { people: wanted.people }),
    };
    return fullOf(unit.db, await save(unit, workspaceId, actor, row, change, "update"), view);
  });

export const putSkillFile = (feed: Feed, workspaceId: string, actor: Actor, skillId: string, file: File, baseRevision?: number): Promise<object> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    const row = await changeable(unit, view, skillId, baseRevision);
    const path = skillPath(file.path);
    if (path === null || isMain(path)) throw badRequest("that is not a path a file of a skill may have");
    const others = (await skillFiles(unit.db, skillId)).filter((one) => one.path !== path);
    const files = filesOf([...others, { path, content: file.content }]);
    return fullOf(unit.db, await save(unit, workspaceId, actor, row, { files }, "update"), view);
  });

export const deleteSkillFile = (feed: Feed, workspaceId: string, actor: Actor, skillId: string, fileId: string, baseRevision?: number): Promise<object> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    const row = await changeable(unit, view, skillId, baseRevision);
    const held = await skillFiles(unit.db, skillId);
    if (!held.some((one) => one.id === fileId)) throw notFound();
    const files = held.filter((one) => one.id !== fileId).map(({ path, content }) => ({ path, content }));
    return fullOf(unit.db, await save(unit, workspaceId, actor, row, { files }, "update"), view);
  });

export const deleteSkill = (feed: Feed, workspaceId: string, actor: Actor, skillId: string): Promise<void> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    await changeable(unit, view, skillId);
    const { rows } = await unit.db.query("DELETE FROM agent_skills WHERE skill_id = $1 RETURNING agent_id", [skillId]);
    await unit.db.query("DELETE FROM skills WHERE id = $1", [skillId]);
    for (const link of rows) {
      await settleApprovals(unit, workspaceId, link.agent_id, authorOf(actor), false);
      await unit.emit(workspaceId, "extensions.changed", { agentId: link.agent_id }, { staff: true });
    }
    await announce(unit, workspaceId, "skill.deleted", skillId);
  });

const versionOf = (row: pg.QueryResultRow): object => ({ number: row.number, content: row.content, action: row.action, from: row.from_number, by: row.by_id, at: Number(row.at) });

export const listVersions = (pool: pg.Pool, workspaceId: string, actor: Actor, skillId: string): Promise<object[]> =>
  read(pool, workspaceId, actor, async (db, view) => {
    await readable(db, view, actor, skillId);
    return (await db.query("SELECT number, content, action, from_number, by_id, at FROM skill_versions WHERE skill_id = $1 ORDER BY number DESC", [skillId])).rows.map(versionOf);
  });

async function versionRow(db: pg.PoolClient, skillId: string, number: string): Promise<pg.QueryResultRow> {
  const found = /^\d{1,9}$/.test(number) ? (await db.query("SELECT * FROM skill_versions WHERE skill_id = $1 AND number = $2", [skillId, Number(number)])).rows[0] : undefined;
  if (found === undefined) throw notFound();
  return found;
}

export const readVersion = (pool: pg.Pool, workspaceId: string, actor: Actor, skillId: string, number: string): Promise<object> =>
  read(pool, workspaceId, actor, async (db, view) => {
    await readable(db, view, actor, skillId);
    const row = await versionRow(db, skillId, number);
    return { ...versionOf(row), name: row.name, description: row.description, text: row.body, files: row.files };
  });

export const restoreVersion = (feed: Feed, workspaceId: string, actor: Actor, skillId: string, number: string): Promise<object> =>
  write(feed, workspaceId, actor, async (unit, view) => {
    const row = await changeable(unit, view, skillId);
    const old = await versionRow(unit.db, skillId, number);
    const change = { name: old.name as string, description: old.description as string, body: old.body as string, files: old.files as File[] };
    return fullOf(unit.db, await save(unit, workspaceId, actor, row, change, "restore", old.number), view);
  });

const LICENSE = /^(licen[sc]e|copying)(\.|-|$)/i;
const BINARY =
  /\.(png|jpe?g|gif|webp|bmp|ico|tiff?|heic|avif|pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|gz|tgz|bz2|xz|7z|rar|tar|skill|jar|class|exe|dll|so|dylib|a|o|bin|dat|wasm|pyc|pyo|mp[34]|m4a|wav|ogg|flac|mov|avi|mkv|webm|woff2?|ttf|otf|eot|sqlite|db|parquet|pkl|onnx|pt|safetensors)$/i;

/** `name` and `description` of a main file's header, as far as plain lines and block scalars say them. */
function header(text: string): { name?: string; description?: string } {
  const block = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text.replace(/^\uFEFF/, ""))?.[1];
  if (block === undefined) return {};
  const lines = block.split(/\r?\n/);
  const out: { name?: string; description?: string } = {};
  for (let i = 0; i < lines.length; i += 1) {
    const found = /^(name|description):[ \t]*(.*)$/.exec(lines[i] as string);
    if (found === null) continue;
    let value = (found[2] as string).trim();
    if (/^[>|][+-]?$/.test(value) || value === "") {
      const more: string[] = [];
      while (i + 1 < lines.length && /^([ \t]+|$)/.test(lines[i + 1] as string)) more.push((lines[++i] as string).trim());
      value = more.join(value.startsWith("|") ? "\n" : " ").trim();
    } else if (/^".*"$/.test(value)) {
      value = value.slice(1, -1).replace(/\\(["\\])/g, "$1");
    } else if (/^'.*'$/.test(value)) {
      value = value.slice(1, -1).replaceAll("''", "'");
    }
    if (value !== "") out[found[1] as "name" | "description"] = value;
  }
  return out;
}

/** The skill an archive holds: the folder of its topmost main file, without what a skill may not carry. */
function unpacked(bytes: Buffer): Snapshot & { skipped: Skipped[] } {
  const bad = (why: string): Refusal => badRequest(why);
  const entries = zipEntries(bytes, ARCHIVE_ENTRIES);
  if (entries === null) throw bad("that is not a ZIP archive of at most 2000 entries");
  if (entries.reduce((sum, entry) => sum + entry.size, 0) > ARCHIVE_BYTES) throw bad("the archive unpacks to more than 16 MiB");
  const skipped: Skipped[] = [];
  const named = entries.map((entry) => ({ entry, name: entry.name.replaceAll("\\", "/") })).filter((one) => !one.name.endsWith("/"));
  const hidden = (parts: string[]): boolean => parts.some((part) => (part.startsWith(".") && part !== "." && part !== "..") || part === "__MACOSX");
  const mains = named.filter((one) => {
    const parts = one.name.split("/");
    return !one.entry.link && isMain(parts.at(-1) as string) && !hidden(parts) && skillPath(one.name) !== null;
  });
  const main = mains.sort((a, b) => a.name.split("/").length - b.name.split("/").length || (a.name < b.name ? -1 : 1))[0];
  if (main === undefined) throw bad(`the archive holds no ${MAIN_FILE}`);
  const root = main.name.slice(0, main.name.lastIndexOf("/") + 1);
  let unpackedBytes = 0;
  const content = (one: (typeof named)[number]): string => {
    const data = one.entry.read(FILE_BYTES);
    unpackedBytes += data.length;
    if (unpackedBytes > ARCHIVE_BYTES) throw bad("the archive unpacks to more than 16 MiB");
    return clean(data.toString("utf8"));
  };
  let body: string;
  try {
    body = content(main);
  } catch (error) {
    if (error instanceof TooBig) throw tooLarge("a skill's file is at most 1 MiB");
    if (error instanceof Unreadable) throw bad(`the archive's ${MAIN_FILE} cannot be read`);
    throw error;
  }
  const files = new Map<string, File>();
  for (const one of named) {
    if (one === main || !one.name.startsWith(root)) continue;
    const rest = one.name.slice(root.length);
    const parts = rest.split("/");
    const last = parts.at(-1) as string;
    const path = skillPath(rest);
    const why = one.entry.link ? "link" : hidden(parts) ? "hidden" : path === null ? "unsafe_path" : LICENSE.test(last) ? "license" : BINARY.test(last) ? "binary" : isMain(last) ? "main_file_name" : null;
    if (why !== null || path === null) {
      skipped.push({ path: rest, why: why ?? "unsafe_path" });
      continue;
    }
    if (files.has(path.toLowerCase())) throw bad("two entries of the archive have one path");
    try {
      files.set(path.toLowerCase(), { path, content: content(one) });
    } catch (error) {
      if (!(error instanceof TooBig) && !(error instanceof Unreadable)) throw error;
      skipped.push({ path, why: error instanceof TooBig ? "too_large" : "unreadable" });
    }
  }
  const said = header(body);
  const folder = root.split("/").filter((part) => part !== "").at(-1);
  const name = (said.name ?? folder ?? "").trim().slice(0, NAME_MAX);
  if (name === "") throw bad(`the archive names no skill: give ${MAIN_FILE} a \`name\``);
  return { name, description: (said.description ?? "").slice(0, DESCRIPTION_MAX), body, files: filesOf([...files.values()]), skipped };
}

export interface Imported {
  status: "created" | "updated" | "skipped";
  skill: object | null;
  skipped: Skipped[];
}

export async function importArchive(feed: Feed, workspaceId: string, actor: Actor, bytes: Buffer, conflict: Conflict, wanted: { visibility?: Visibility; people?: string[] }): Promise<Imported> {
  const { skipped, ...found } = unpacked(bytes);
  return write(feed, workspaceId, actor, async (unit, view): Promise<Imported> => {
    const holder = await holderOf(unit.db, workspaceId, found.name);
    if (holder !== undefined) {
      if (conflict === "fail") throw new Refusal(409, "conflict", "another skill here has that name");
      if (conflict === "skip") return { status: "skipped", skill: view.sees(holder) ? await fullOf(unit.db, holder, view) : null, skipped };
      if (conflict === "overwrite") {
        if (holder.created_by !== actor.userId) throw forbidden("only its creator may overwrite a skill by import");
        return { status: "updated", skill: await fullOf(unit.db, await save(unit, workspaceId, actor, holder, found, "import"), view), skipped };
      }
      let free: string | null = null;
      for (let n = 2; n <= RENAMES + 1 && free === null; n += 1) {
        const name = `${found.name.slice(0, NAME_MAX - 4)}-${n}`;
        if ((await holderOf(unit.db, workspaceId, name)) === undefined) free = name;
      }
      if (free === null) throw new Refusal(409, "conflict", "no free name was found for it");
      found.name = free;
    }
    const seen = await audience(unit.db, workspaceId, actor.userId, { visibility: "workspace", people: [] }, wanted);
    return { status: "created", skill: await fullOf(unit.db, await insert(unit, workspaceId, actor, found, seen, { type: "archive" }, "import"), view), skipped };
  });
}
