import type { Context, Hono } from "hono";
import { boundedInt } from "../../../src/http.js";
import type { Access, AccessTarget } from "./access.js";
import type { Actor } from "./actor.js";
import { listAgentRuns } from "./agentruns.js";
import {
  archiveAgent,
  batchEnv,
  cancelAllRuns,
  changeAgent,
  createAgent,
  listAgents,
  readAgent,
  readAvatar,
  readEnv,
  releaseAgent,
  replaceEnv,
  requireEnvSize,
  restoreAgent,
  setAvatar,
  suggestAvatar,
  type AgentChange,
  type AgentsContext,
  type Extras,
  type NewAgent,
  type Starter,
} from "./agents.js";
import { AVATAR_BYTES, imageAnswer } from "./images.js";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import { createImported } from "./squadimport.js";

export interface AgentRoutes extends AgentsContext {
  me: (c: Context<any>) => string;
  actor: (c: Context<any>) => Actor;
  member: (c: Context<any>) => Promise<string>;
  body: (c: Context<any>) => Promise<Record<string, unknown>>;
}

const NAME_MAX = 80;
const PATH_MAX = 4_096;
const INSTRUCTIONS_MAX = 16_000;
const DESCRIPTION_MAX = 255;
const STARTERS_MAX = 3;
const LABEL_MAX = 80;
const STARTER_MAX = 4_000;
const CHOICE_MAX = 200;
const EMOJI_MAX = 32;
const ARGS_MAX = 64;
const ARG_MAX = 4_096;
const VALUE_MAX = 8_192;
const TARGETS_MAX = 1_000;
const SKILLS_MAX = 50;
const BATCH_AGENTS = 200;
const BATCH_KEYS = 100;
const RUNS_PAGE = 200;
const MODES = ["in_place", "worktree"] as const;
const DETAILS = ["everyone", "restricted"] as const;
const KEY = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

function text(value: unknown, what: string, max: number, min = 0): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  const read = clean(value);
  if (read.length < min || read.length > max) throw badRequest(`${what} must be ${min} to ${max} characters`);
  return read;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw badRequest(`${what} must be one of ${allowed.join(", ")}`);
  return value as T;
}

const id = (value: unknown): string => {
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
  return value;
};

const fields = (value: unknown, what: string): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw badRequest(`${what} must be an object`);
  return value as Record<string, unknown>;
};

/** Null or blank is the CLI's own default. */
const choice = (value: unknown, what: string): string | null => (value === null ? null : text(value, what, CHOICE_MAX) || null);

function starters(value: unknown): Starter[] {
  if (!Array.isArray(value) || value.length > STARTERS_MAX) throw badRequest(`starters are at most ${STARTERS_MAX}`);
  return value.map((one) => {
    const read = fields(one, "a starter");
    return { label: text(read["label"], "label", LABEL_MAX, 1), text: text(read["text"], "text", STARTER_MAX, 1) };
  });
}

function args(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > ARGS_MAX || !value.every((one) => typeof one === "string" && one.length <= ARG_MAX && !one.includes("\u0000"))) {
    throw badRequest(`args must be at most ${ARGS_MAX} strings of at most ${ARG_MAX} characters`);
  }
  return value.map((one: string) => clean(one));
}

function envKey(key: string): string {
  if (!KEY.test(key)) throw badRequest("an environment name is letters, digits and underscores, not starting with a digit");
  return key;
}

/** What it throws names no value. */
function envValues(value: unknown, what: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fields(value, what)).map(([key, held]): [string, string] => {
      if (typeof held !== "string" || held.length > VALUE_MAX || held.includes("\u0000")) throw badRequest(`an environment value is a string of at most ${VALUE_MAX} characters`);
      return [envKey(key), clean(held)];
    }),
  );
}

export function accessOf(value: unknown): Access {
  const read = fields(value, "access");
  if (oneOf(read["mode"], ["private", "public_to"] as const, "access.mode") === "private") return { mode: "private" };
  const targets = read["targets"] ?? [];
  if (!Array.isArray(targets) || targets.length > TARGETS_MAX) throw badRequest("access.targets must be a list");
  return {
    mode: "public_to",
    targets: targets.map((one): AccessTarget => {
      const target = fields(one, "a target");
      if (oneOf(target["type"], ["workspace", "member"] as const, "a target's type") === "workspace") return { type: "workspace" };
      const member = target["id"];
      if (typeof member !== "string" || !/^\w{1,100}$/.test(member)) throw badRequest("a member target has an id");
      return { type: "member", id: member };
    }),
  };
}

function maxRuns(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 50) throw badRequest("maxRuns must be 1 to 50");
  return value;
}

/** What making and changing an agent take alike; only what was sent. */
export function changes(wanted: Record<string, unknown>): AgentChange {
  const change: AgentChange = {};
  if (wanted["name"] !== undefined) change.name = text(typeof wanted["name"] === "string" ? wanted["name"].trim() : wanted["name"], "name", NAME_MAX, 1);
  if (wanted["machineId"] !== undefined) change.machineId = text(wanted["machineId"], "machineId", 100, 1);
  if (wanted["harness"] !== undefined) change.harness = text(wanted["harness"], "harness", 100, 1);
  if (wanted["cwd"] !== undefined) change.cwd = wanted["cwd"] === null ? null : text(wanted["cwd"], "cwd", PATH_MAX, 1);
  if (wanted["mode"] !== undefined) change.mode = oneOf(wanted["mode"], MODES, "mode");
  if (wanted["instructions"] !== undefined) change.instructions = text(wanted["instructions"], "instructions", INSTRUCTIONS_MAX);
  if (wanted["description"] !== undefined) change.description = text(wanted["description"], "description", DESCRIPTION_MAX);
  if (wanted["avatarEmoji"] !== undefined) change.avatarEmoji = wanted["avatarEmoji"] === null ? null : text(wanted["avatarEmoji"], "avatarEmoji", EMOJI_MAX) || null;
  if (wanted["starters"] !== undefined) change.starters = starters(wanted["starters"]);
  if (wanted["model"] !== undefined) change.model = choice(wanted["model"], "model");
  if (wanted["effort"] !== undefined) change.effort = choice(wanted["effort"], "effort");
  if (wanted["args"] !== undefined) change.args = args(wanted["args"]);
  if (wanted["access"] !== undefined) change.access = accessOf(wanted["access"]);
  if (wanted["toolDetails"] !== undefined) change.toolDetails = oneOf(wanted["toolDetails"], DETAILS, "toolDetails");
  if (wanted["maxRuns"] !== undefined) change.maxRuns = maxRuns(wanted["maxRuns"]);
  if (wanted["waitLimit"] !== undefined) {
    if (typeof wanted["waitLimit"] !== "boolean") throw badRequest("waitLimit must be true or false");
    change.waitLimit = wanted["waitLimit"];
  }
  return change;
}

function extras(wanted: Record<string, unknown>): Extras {
  const listed = wanted["skills"] ?? [];
  if (!Array.isArray(listed) || listed.length > SKILLS_MAX) throw badRequest(`skills are at most ${SKILLS_MAX} ids`);
  const builder = wanted["builder"] ?? null;
  const squad = wanted["squadId"] ?? null;
  if (squad !== null && typeof squad !== "string") throw badRequest("squadId must be a string");
  return { skills: [...new Set(listed.map(id))], builder: builder === null ? null : id(builder), squad: squad === null ? null : id(squad) };
}

/** What a run that brings a squad in may say of an agent it makes; `requireAgentMay` has refused every other field. */
function importedAgent(wanted: Record<string, unknown>): { agent: NewAgent; skills: string[] } {
  const { emoji, skillIds, ...rest } = wanted;
  const listed = skillIds ?? [];
  if (!Array.isArray(listed) || listed.length > SKILLS_MAX) throw badRequest(`skills are at most ${SKILLS_MAX} ids`);
  const said = (key: string): Record<string, unknown> => (rest[key] === undefined ? {} : { [key]: rest[key] });
  const only = Object.assign({}, ...["name", "description", "instructions", "starters", "machineId", "harness", "model"].map(said)) as Record<string, unknown>;
  return { agent: newAgent({ ...only, ...(emoji === undefined ? {} : { avatarEmoji: emoji }) }), skills: [...new Set(listed.map(id))] };
}

function newAgent(wanted: Record<string, unknown>): NewAgent {
  const sent = changes(wanted);
  if (sent.args?.some((one) => one.includes("****"))) throw badRequest("an argument may not hold ****");
  const env = Object.fromEntries(Object.entries(envValues(wanted["env"] ?? {}, "env")).filter(([, value]) => value !== "****"));
  requireEnvSize(env);
  return {
    name: sent.name ?? text(wanted["name"], "name", NAME_MAX, 1),
    machineId: sent.machineId ?? text(wanted["machineId"], "machineId", 100, 1),
    harness: sent.harness ?? text(wanted["harness"], "harness", 100, 1),
    cwd: sent.cwd ?? null,
    mode: sent.mode ?? "in_place",
    instructions: sent.instructions ?? "",
    description: sent.description ?? "",
    avatarEmoji: sent.avatarEmoji ?? null,
    starters: sent.starters ?? [],
    model: sent.model ?? null,
    effort: sent.effort ?? null,
    args: sent.args ?? [],
    env,
    access: sent.access ?? { mode: "private" },
    toolDetails: sent.toolDetails ?? "everyone",
    maxRuns: sent.maxRuns ?? 6,
  };
}

export function agentRoutes(app: Hono<any>, routes: AgentRoutes): void {
  const { pool, me, actor, member, body } = routes;
  const W = "/team/v1/workspaces/:w";
  const agent = (c: Context): string => id(c.req.param("a"));

  app.post(`${W}/agents`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    if (actor(c).run !== null) {
      const { agent: made, skills } = importedAgent(wanted);
      return c.json(await createImported(routes, workspaceId, actor(c), made, skills), 201);
    }
    return c.json(await createAgent(routes, workspaceId, me(c), newAgent(wanted), extras(wanted)), 201);
  });
  app.get(`${W}/agent-avatars/suggestion`, async (c) => c.json(await suggestAvatar(pool, await member(c), me(c))));
  app.get(`${W}/agents`, async (c) => c.json({ agents: await listAgents(routes, await member(c), actor(c), c.req.query("archived") === "1") }));
  app.post(`${W}/agents/env/batch`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const listed = wanted["agentIds"];
    if (!Array.isArray(listed)) throw badRequest("agentIds must be a list");
    const agentIds = [...new Set(listed.map(id))];
    const set = envValues(wanted["set"] ?? {}, "set");
    const removed = wanted["unset"] ?? [];
    if (!Array.isArray(removed) || !removed.every((one) => typeof one === "string")) throw badRequest("unset must be a list of names");
    const unset = [...new Set((removed as string[]).map(envKey))];
    const keys = Object.keys(set).length + unset.length;
    if (agentIds.length === 0 || agentIds.length > BATCH_AGENTS) throw badRequest(`name 1 to ${BATCH_AGENTS} agents`);
    if (keys === 0 || keys > BATCH_KEYS) throw badRequest(`set or unset 1 to ${BATCH_KEYS} names`);
    if (Object.values(set).includes("****")) throw badRequest("a value may not be ****");
    if (unset.some((key) => Object.hasOwn(set, key))) throw badRequest("a name is either set or unset");
    return c.json(await batchEnv(routes, workspaceId, me(c), agentIds, set, unset, wanted["dry"] === true));
  });
  app.get(`${W}/agents/:a`, async (c) => c.json(await readAgent(routes, await member(c), actor(c), agent(c))));
  app.patch(`${W}/agents/:a`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const read = (): AgentChange => {
      if (wanted["env"] !== undefined) throw badRequest("the environment has a route of its own");
      const change = changes(wanted);
      if (Object.keys(change).length === 0) throw badRequest("nothing to change");
      return change;
    };
    return c.json(await changeAgent(routes, workspaceId, me(c), agent(c), read));
  });
  app.post(`${W}/agents/:a/archive`, async (c) => c.json(await archiveAgent(routes, await member(c), me(c), agent(c))));
  app.post(`${W}/agents/:a/restore`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const machineId = wanted["machineId"] === undefined ? null : id(wanted["machineId"]);
    return c.json(await restoreAgent(routes, workspaceId, me(c), agent(c), machineId));
  });
  app.post(`${W}/agents/:a/release`, async (c) => c.json(await releaseAgent(routes, await member(c), me(c), agent(c))));
  app.post(`${W}/agents/:a/cancel-runs`, async (c) => c.json(await cancelAllRuns(routes, await member(c), me(c), agent(c))));
  app.get(`${W}/agents/:a/runs`, async (c) => {
    const before = c.req.query("before");
    const limit = boundedInt(c.req.query("limit"), RUNS_PAGE, RUNS_PAGE) || RUNS_PAGE;
    return c.json(await listAgentRuns(pool, await member(c), me(c), agent(c), before === undefined ? null : id(before), limit));
  });

  app.put(`${W}/agents/:a/avatar`, async (c) => {
    const workspaceId = await member(c);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (bytes.length > AVATAR_BYTES) throw new Refusal(413, "payload_too_large", "an avatar is at most 256 KiB");
    await setAvatar(routes, workspaceId, me(c), agent(c), bytes);
    return c.body(null, 204);
  });
  app.delete(`${W}/agents/:a/avatar`, async (c) => {
    await setAvatar(routes, await member(c), me(c), agent(c), null);
    return c.body(null, 204);
  });
  app.get(`${W}/agents/:a/avatar`, async (c) => {
    return imageAnswer(c, await readAvatar(routes, await member(c), actor(c), agent(c)));
  });

  app.get(`${W}/agents/:a/env`, async (c) => c.json(await readEnv(routes, await member(c), me(c), agent(c))));
  app.put(`${W}/agents/:a/env`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const revision = wanted["revision"];
    if (typeof revision !== "number" || !Number.isInteger(revision)) throw badRequest("revision must be a number");
    return c.json(await replaceEnv(routes, workspaceId, me(c), agent(c), envValues(wanted["env"], "env"), revision));
  });
}
