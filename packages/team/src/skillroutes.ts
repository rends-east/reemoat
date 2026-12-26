import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import { acceptSkill, agentSkills, enableSkill, giveSkills, runSkill, takeSkill } from "./agentskills.js";
import type { Feed } from "./feed.js";
import { importAddress, refreshSkill } from "./import.js";
import type { Outside } from "./outside.js";
import { badRequest, clean, notFound } from "./refusal.js";
import {
  changeSkill,
  CONFLICTS,
  createSkill,
  deleteSkill,
  deleteSkillFile,
  importArchive,
  listSkills,
  listVersions,
  putSkillFile,
  readSkill,
  readVersion,
  restoreVersion,
  VISIBILITIES,
  type File,
  type SkillFields,
} from "./skills.js";

export interface SkillRoutes {
  pool: pg.Pool;
  feed: Feed;
  outside: Outside;
  actor: (c: Context<any>) => Actor;
  member: (c: Context<any>) => Promise<string>;
  body: (c: Context<any>) => Promise<Record<string, unknown>>;
}

const WRITE = /^\/team\/v1\/workspaces\/[^/]+\/skills(\/\w+(\/files|\/versions\/\d+\/restore)?)?$/;
const IMPORT = /^\/team\/v1\/workspaces\/[^/]+\/skills\/import$/;

/** How large a body these routes take, or null for the rest of the server's. */
export function skillBodyBytes(method: string, path: string): number | null {
  if (method === "GET" || method === "DELETE") return null;
  if (method === "POST" && IMPORT.test(path)) return 16 * 1024 * 1024;
  return WRITE.test(path) ? 12 * 1024 * 1024 : null;
}

const id = (value: unknown): string => {
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
  return value;
};

function string(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return clean(value);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw badRequest(`${what} must be one of ${allowed.join(", ")}`);
  return value as T;
}

const ids = (value: unknown, what: string): string[] => {
  if (!Array.isArray(value) || value.length > 1_000 || !value.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one))) throw badRequest(`${what} must be a list of ids`);
  return value as string[];
};

const revision = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw badRequest("baseRevision must be a whole number, 1 or more");
  return value;
};

/** The path is checked where the file is taken in: there a NUL is refused rather than dropped. */
function file(value: unknown): File {
  const read = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (typeof read["path"] !== "string" || typeof read["content"] !== "string") throw badRequest("a file is a `path` and its `content`");
  return { path: read["path"], content: read["content"] };
}

function fields(wanted: Record<string, unknown>): SkillFields {
  const out: SkillFields = {};
  if (wanted["name"] !== undefined) out.name = string(wanted["name"], "name");
  if (wanted["description"] !== undefined) out.description = string(wanted["description"], "description");
  if (wanted["text"] !== undefined) out.text = string(wanted["text"], "text");
  if (wanted["files"] !== undefined) {
    if (!Array.isArray(wanted["files"])) throw badRequest("files must be a list");
    out.files = wanted["files"].map(file);
  }
  if (wanted["visibility"] !== undefined) out.visibility = oneOf(wanted["visibility"], VISIBILITIES, "visibility");
  if (wanted["people"] !== undefined) out.people = ids(wanted["people"], "people");
  if (wanted["baseRevision"] !== undefined) out.baseRevision = revision(wanted["baseRevision"]);
  return out;
}

export function skillRoutes(app: Hono<any>, options: SkillRoutes): void {
  const { pool, feed, actor, member, body } = options;
  const skills = "/team/v1/workspaces/:w/skills";
  const one = `${skills}/:s`;
  const given = "/team/v1/workspaces/:w/agents/:a/skills";
  const skill = (c: Context): string => id(c.req.param("s"));
  const agent = (c: Context): string => id(c.req.param("a"));

  app.get(skills, async (c) => c.json({ skills: await listSkills(pool, await member(c), actor(c)) }));
  app.post(skills, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createSkill(feed, workspaceId, actor(c), fields(await body(c))), 201);
  });
  app.post(`${skills}/import`, async (c) => {
    const workspaceId = await member(c);
    if (/^application\/json\b/.test(c.req.header("content-type") ?? "")) {
      const said = await body(c);
      const conflict = oneOf(said["on_conflict"] ?? "fail", CONFLICTS, "on_conflict");
      const { visibility, people } = fields({ visibility: said["visibility"], people: said["people"] });
      const seen = { ...(visibility === undefined ? {} : { visibility }), ...(people === undefined ? {} : { people }) };
      const done = await importAddress(options, workspaceId, actor(c), string(said["url"], "url").slice(0, 2_000), conflict, seen);
      return c.json(done, done.status === "created" ? 201 : 200);
    }
    if (!/^application\/(x-)?zip(-compressed)?\b/.test(c.req.header("content-type") ?? "")) throw badRequest("only a ZIP archive, as application/zip, is imported");
    const conflict = oneOf(c.req.query("on_conflict") ?? "fail", CONFLICTS, "on_conflict");
    const visibility = c.req.query("visibility");
    const to = (c.req.queries("visibleTo") ?? []).flatMap((value) => value.split(",")).filter((value) => value !== "");
    const wanted = { ...(visibility === undefined ? {} : { visibility: oneOf(visibility, VISIBILITIES, "visibility") }), ...(to.length === 0 ? {} : { people: ids(to, "visibleTo") }) };
    const done = await importArchive(feed, workspaceId, actor(c), Buffer.from(await c.req.arrayBuffer()), conflict, wanted);
    return c.json(done, done.status === "created" ? 201 : 200);
  });
  app.get(one, async (c) => {
    const workspaceId = await member(c);
    const include = c.req.query("include");
    if (include !== undefined && include !== "metadata") throw badRequest("include may only be metadata");
    return c.json(await readSkill(pool, workspaceId, actor(c), skill(c), include === "metadata"));
  });
  app.patch(one, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeSkill(feed, workspaceId, actor(c), skill(c), fields(await body(c))));
  });
  app.delete(one, async (c) => {
    await deleteSkill(feed, await member(c), actor(c), skill(c));
    return c.body(null, 204);
  });
  app.put(`${one}/files`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const base = wanted["baseRevision"] === undefined ? undefined : revision(wanted["baseRevision"]);
    return c.json(await putSkillFile(feed, workspaceId, actor(c), skill(c), file(wanted), base));
  });
  app.delete(`${one}/files/:f`, async (c) => {
    const workspaceId = await member(c);
    const said = c.req.query("baseRevision");
    return c.json(await deleteSkillFile(feed, workspaceId, actor(c), skill(c), id(c.req.param("f")), said === undefined ? undefined : revision(Number(said))));
  });
  app.get(`${one}/versions`, async (c) => c.json({ versions: await listVersions(pool, await member(c), actor(c), skill(c)) }));
  app.get(`${one}/versions/:n`, async (c) => c.json(await readVersion(pool, await member(c), actor(c), skill(c), c.req.param("n") ?? "")));
  app.post(`${one}/versions/:n/restore`, async (c) => c.json(await restoreVersion(feed, await member(c), actor(c), skill(c), c.req.param("n") ?? "")));

  app.post(`${one}/refresh`, async (c) => c.json(await refreshSkill(options, await member(c), actor(c), skill(c))));

  app.get(given, async (c) => c.json({ links: await agentSkills(pool, await member(c), actor(c), agent(c)) }));
  app.put(given, async (c) => {
    const workspaceId = await member(c);
    return c.json({ links: await giveSkills(feed, workspaceId, actor(c), agent(c), ids((await body(c))["skillIds"], "skillIds"), false) });
  });
  app.post(`${given}/add`, async (c) => {
    const workspaceId = await member(c);
    return c.json({ links: await giveSkills(feed, workspaceId, actor(c), agent(c), ids((await body(c))["skillIds"], "skillIds"), true) });
  });
  app.delete(`${given}/:s`, async (c) => {
    await takeSkill(feed, await member(c), actor(c), agent(c), skill(c));
    return c.body(null, 204);
  });
  app.put(`${given}/:s/enabled`, async (c) => {
    const workspaceId = await member(c);
    const enabled = (await body(c))["enabled"];
    if (typeof enabled !== "boolean") throw badRequest("enabled must be true or false");
    return c.json(await enableSkill(feed, workspaceId, actor(c), agent(c), skill(c), enabled));
  });
  app.put(`${given}/:s/accept`, async (c) => {
    const workspaceId = await member(c);
    const content = (await body(c))["content"];
    if (typeof content !== "number" || !Number.isSafeInteger(content)) throw badRequest("content must be the skill's content number");
    return c.json(await acceptSkill(feed, workspaceId, actor(c), agent(c), skill(c), content));
  });

  app.get("/team/v1/workspaces/:w/runs/:r/skills/:s", async (c) => {
    await member(c);
    return c.json(await runSkill(pool, actor(c), id(c.req.param("r")), skill(c)));
  });
}
