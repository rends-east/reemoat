import { readFileSync } from "node:fs";
import type pg from "pg";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { bearerToken, boundedInt, errorEnvelope, jsonError, readJsonObject, type ErrorStatus } from "../../../src/http.js";
import { ABOUT_MAX, readAbout, saveAbout } from "./about.js";
import { isRunToken, personActor, requireAgentMay, runActor, type Actor } from "./actor.js";
import { launchRoutes } from "./launchroutes.js";
import { agentRoutes } from "./agentroutes.js";
import { builderRoutes } from "./builder.js";
import { autopilotRoutes } from "./autoroutes.js";
import { quietOf } from "./autopilots.js";
import { childDoneInstructionOf } from "./starts.js";
import { wakeupRoutes } from "./wakeroutes.js";
import { squadBodyBytes, squadRoutes } from "./squadroutes.js";
import { hook, Limits } from "./hooks.js";
import type { GitApp } from "./gitapp.js";
import { gitContext, type Git, type GitAddresses } from "./gitconnections.js";
import { GitHooks } from "./githooks.js";
import type { GitOutside } from "./gitoutside.js";
import { githubOf, reposOf } from "./gitrepos.js";
import { RunKeys } from "./gitkeys.js";
import { gitRoutes } from "./gitroutes.js";
import { clientAddress } from "./front.js";
import { listMachines, renameMachine } from "./agents.js";
import { previewStarts } from "./assign.js";
import { sayComment } from "./commentnow.js";
import { soleOwned } from "./erasure.js";
import { mySettings, saveMySettings } from "./me.js";
import { processRoutes } from "./processroutes.js";
import { checkinRoutes } from "./checkinroutes.js";
import { introduce } from "./checkins.js";
import { chatRoutes } from "./chatroutes.js";
import { chatExtraRoutes } from "./chatextraroutes.js";
import { followLead } from "./leadchat.js";
import { docRoutes, isDocWrite } from "./docroutes.js";
import { inboxRoutes } from "./inboxroutes.js";
import { changeTask, changeTasks, createTask, deleteProject, deleteTask, deleteTasks, moveTask, reorderSubtask, type TaskChange } from "./edits.js";
import { changeLabel, createLabel, deleteLabel, LABEL_COLORS, labelledTasks, listLabels } from "./labels.js";
import { changeProperty, createProperty, deleteProperty, listProperties } from "./properties.js";
import { searchTasks } from "./search.js";
import { AWAITED_MAX, badWaitFor, changeAwaited } from "./waits.js";
import { deleteComment, editComment, listComments, pinComment, postComment, previewComment, resolveComment } from "./comments.js";
import type { Feed } from "./feed.js";
import { fileRoutes, fileTickets, ticketedContent } from "./fileroutes.js";
import { requireStore } from "./files.js";
import { timeline } from "./history.js";
import type { Hub } from "./hub.js";
import type { Identity, Person } from "./identity.js";
import { requireKeyMay, requireKeyNames, within } from "./keyscope.js";
import { acceptInvitation, declineInvitation, invite, listInvitations, ownInvitation, ownInvitations, withdrawInvitation } from "./invitations.js";
import { createLink, joinByLink, listLinks, revokeLinks, showLink } from "./links.js";
import { owns, type LiveTicket } from "./live.js";
import { changeRole, leaveWorkspace, listMembers, removeMember, setGuestProjects, type Tell } from "./members.js";
import { foldEmail } from "./people.js";
import { makeProject } from "./newproject.js";
import { addPlace, changePlace, deletePlace, listPlaces } from "./places.js";
import { createFolder, deleteFolder, fileProject, listFolders, moveFolder, renameFolder } from "./folders.js";
import { addToProject, archiveProject, changeProject, joinProject, listPeople, listPrivate, listProjects, readProject, LEAD_TYPES, PROJECT_ACCESS, PROJECT_STATUSES, removeFromProject, type ProjectFields } from "./projects.js";
import { badRequest, clean, notFound, Refusal, tooLarge } from "./refusal.js";
import { retryRun, retryTask } from "./retry.js";
import { cancelRun, clearEvents, readEvents, readRun } from "./runs.js";
import { followProject, projectActivity } from "./follows.js";
import { reassignRun } from "./handover.js";
import { answerComment, answerMessage, ask, askedOf, closeQuestion, dismissComment, dismissMessage } from "./questions.js";
import { quickTask } from "./quick.js";
import { emojiOf, oneEmoji, react } from "./reactions.js";
import { announceSource, commentSource } from "./subtasks.js";
import { ROLES, type Role } from "./sight.js";
import { usablePrefix, usableSlug } from "./slugs.js";
import { listTasks, PRIORITIES, readTask } from "./tasks.js";
import { CATEGORIES, changeStatus, createStatus, deleteStatus, listStatuses, statusIcon, type StatusChange } from "./statuses.js";
import { viewRoutes } from "./viewroutes.js";
import { skillBodyBytes, skillRoutes } from "./skillroutes.js";
import { Gateway } from "./gateway.js";
import type { Apps } from "./accounts.js";
import { appRoutes, oauthCallback } from "./approutes.js";
import { messengerRoutes } from "./messengers/routes.js";
import type { Messengers } from "./messengers/service.js";
import type { Outside } from "./outside.js";
import { serverRoutes } from "./serverroutes.js";
import { usageRoutes } from "./usageroutes.js";
import { editsOf, longText } from "./text.js";
import { isOutsideCredential } from "./mcpauth.js";
import { insideOf, mcpRoutes, openMcpRoutes } from "./mcproutes.js";
import type { Vault } from "./secrets.js";
import type { Store } from "./store.js";
import type { Tickets } from "./tickets.js";
import { changeWorkspace, createWorkspace, deleteWorkspace, listWorkspaces, pinWorkspace, readWorkspace, resolveWorkspace, type WorkspaceChange, mayCreate, readPicture, setPicture, type CreationPolicy } from "./workspaces.js";
import { id, oneOf, text } from "./readers.js";
import { TEAM_ID_MAX_CHARS, withoutTail } from "@reemoat/protocol";
import { asksModels, setMachineAccess } from "./machineaccess.js";

export interface FeedTicket {
  workspaceId: string;
  slug: string;
  userId: string;
  credential: string;
}

export interface AppOptions {
  pool: pg.Pool;
  feed: Feed;
  hub: Hub;
  identity: Identity;
  feedTickets: Tickets<FeedTicket>;
  liveTickets: Tickets<LiveTicket>;
  onWarning: (message: string) => void;
  store: Store | null;
  vault: Vault;
  outside: Outside;
  apps: Apps;
  trustedProxyHops: number;
  messengers: Messengers;
  gitAddresses: GitAddresses;
  publicUrl: string | null;
  gitApp: GitApp;
  gitOutside: GitOutside;
  creation: CreationPolicy;
  onGit(git: Git, keys: RunKeys): void;
}

type Env = { Variables: { person: Person; credential: string; actor: Actor } };

const BODY_BYTES = 1024 * 1024;
const DOC_BODY_BYTES = 6 * 1024 * 1024;
const UPLOAD_PATH = /^\/team\/v1\/workspaces\/[^/]+\/files$/;
const FILES_AT_ONCE = 20;
const NAME_MAX = 80;
const TITLE_MAX = 500;
const WORKSPACE_TEXT_MAX = 32_000;
const CONTEXT_MAX = 16_000;
const PROJECT_NAME_MAX = 120;
const EMAIL_MAX = 254;
const PATH_MAX = 4_096;
const COMMENT_KINDS = ["comment", "progress_update"] as const;
const KEY_MAX = 255;
const LABEL_NAME_MAX = 60;
const STATUS_NAME_MAX = 64;
const STATUS_TEXT_MAX = 256;
const STATUS_KEY = /^[a-z0-9_]{1,32}$/;
const SEARCH_MAX = 200;
const SEARCH_LIMIT = 50;

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
export const RELEASE = version;

async function body(c: Context): Promise<Record<string, unknown>> {
  const read = await readJsonObject(c);
  if (read === null) throw badRequest("expected a JSON object body");
  return read;
}

const trimmed = (value: unknown): unknown => (typeof value === "string" ? value.trim() : value);
const name = (value: unknown, max = NAME_MAX): string => text(trimmed(value), "name", max, 1);
const title = (value: unknown): string => text(trimmed(value), "title", TITLE_MAX, 1);

function newKey(value: unknown): string {
  if (typeof value !== "string" || !STATUS_KEY.test(value)) throw badRequest("key is 1 to 32 of a-z, 0-9 and _");
  return value;
}

function status(value: unknown): string {
  if (typeof value !== "string" || !STATUS_KEY.test(value)) throw badRequest("status must be the key of a status");
  return value;
}

const optionalId = (value: unknown): string | null => (value === null ? null : id(value));
const param = (c: Context, key: string): string => id(c.req.param(key));

const ids = (value: unknown): string[] | null =>
  Array.isArray(value) && value.length <= 100 && value.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one)) ? (value as string[]) : null;

const somePeople = (value: unknown): string[] => (value === undefined || (Array.isArray(value) && value.length === 0) ? [] : people(value));

function people(value: unknown): string[] {
  const read = ids(value);
  if (read === null || read.length === 0) throw new Refusal(400, "bad_people", "people must be 1 to 100 member ids");
  return read;
}

function slug(value: unknown): string {
  const read = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!usableSlug(read)) throw new Refusal(400, "bad_slug", "an address is lowercase letters, digits and single hyphens, and not a reserved word");
  return read;
}

function prefix(value: unknown): string | null {
  if (value === undefined) return null;
  const read = typeof value === "string" ? value.trim().toUpperCase() : null;
  if (read === "") return null;
  if (read === null || !usablePrefix(read)) throw new Refusal(400, "bad_prefix", "a prefix is 1 to 10 capital letters and digits");
  return read;
}

function emailAddress(value: unknown): string {
  const read = typeof value === "string" ? foldEmail(value) : "";
  if (read.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+$/.test(read)) throw new Refusal(400, "bad_email", "that is not an email address");
  return read;
}

function count(value: unknown, what: string, max: number): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) throw badRequest(`${what} must be 1 to ${max}`);
  return value;
}

function string(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return value;
}

function flag(value: unknown, what: string, otherwise: boolean): boolean {
  if (value === undefined) return otherwise;
  if (typeof value !== "boolean") throw badRequest(`${what} must be true or false`);
  return value;
}

const parentId = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw new Refusal(400, "bad_parent", "there is no such comment to answer on this task");
  return value;
};

function suppressed(value: unknown): string[] {
  if (value === undefined) return [];
  const read = ids(value);
  if (read === null) throw badRequest("suppressAgentIds must be a list of agent ids");
  return read;
}

function awaited(value: unknown): string[] {
  if (value === undefined) return [];
  const read = ids(value);
  if (read === null || read.length > AWAITED_MAX) throw badWaitFor();
  return read;
}

function fileIds(value: unknown): string[] {
  const read = ids(value);
  if (read === null) throw badRequest("fileIds must be a list of at most 100 file ids");
  return read;
}

function date(value: unknown, what: string): string | null {
  if (value === null) return null;
  const read = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(read) || new Date(read).toISOString().slice(0, 10) !== value) throw badRequest(`${what} must be a date, YYYY-MM-DD`);
  return value as string;
}

function listed(value: unknown, what: string): string[] {
  const read = ids(value);
  if (read === null) throw badRequest(`${what} must be a list of at most 100 ids`);
  return [...new Set(read)];
}

function onePerson(value: unknown, what: string): string | null {
  const read = listed(value, what);
  if (read.length > 1) throw new Refusal(422, "one_person", `${what} names one person at most: a task has one responsible`);
  return read[0] ?? null;
}

const BATCH_MAX = 500;

function batchIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > BATCH_MAX || !value.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one))) {
    throw badRequest(`ids must be a list of 1 to ${BATCH_MAX} tasks`);
  }
  return [...new Set(value as string[])];
}

function projectFields(wanted: Record<string, unknown>): ProjectFields {
  const change: ProjectFields = {};
  if (wanted["icon"] !== undefined) {
    if (wanted["icon"] !== null && !oneEmoji(wanted["icon"])) throw new Refusal(400, "bad_icon", "icon must be one emoji");
    change.icon = wanted["icon"];
  }
  if (wanted["description"] !== undefined) {
    if (typeof wanted["description"] !== "string") throw badRequest("description must be a string");
    change.description = wanted["description"];
  }
  if (wanted["status"] !== undefined) change.status = oneOf(wanted["status"], PROJECT_STATUSES, "status");
  if (wanted["priority"] !== undefined) change.priority = oneOf(wanted["priority"], PRIORITIES, "priority");
  if (wanted["leadType"] !== undefined) change.leadType = wanted["leadType"] === null ? null : oneOf(wanted["leadType"], LEAD_TYPES, "leadType");
  if (wanted["leadId"] !== undefined) change.leadId = optionalId(wanted["leadId"]);
  if (wanted["startOn"] !== undefined) change.startOn = date(wanted["startOn"], "startOn");
  if (wanted["dueOn"] !== undefined) change.dueOn = date(wanted["dueOn"], "dueOn");
  return change;
}

function propertyValues(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value) || Object.keys(value).length > 100) throw badRequest("properties must be an object of at most 100 values");
  return value as Record<string, unknown>;
}

function taskFields(wanted: Record<string, unknown>): TaskChange {
  const change: TaskChange = {};
  if (wanted["priority"] !== undefined) change.priority = oneOf(wanted["priority"], PRIORITIES, "priority");
  if (wanted["prAutoCompleteDisabled"] !== undefined) change.prAutoCompleteDisabled = flag(wanted["prAutoCompleteDisabled"], "prAutoCompleteDisabled", false);
  if (wanted["agentId"] !== undefined) change.agentId = optionalId(wanted["agentId"]);
  if (wanted["personIds"] !== undefined) {
    if (wanted["personId"] !== undefined) throw badRequest("personId or personIds, not both");
    change.personId = onePerson(wanted["personIds"], "personIds");
  }
  if (wanted["personId"] !== undefined) change.personId = optionalId(wanted["personId"]);
  const peopled = change.personId != null;
  if (change.agentId != null && peopled) throw badRequest("a task has an agent or people, not both");
  if (wanted["squadId"] !== undefined) change.squadId = optionalId(wanted["squadId"]);
  if (change.squadId != null && (change.agentId != null || peopled)) throw badRequest("a squad takes the place of an agent and of a person");
  if (wanted["projectId"] !== undefined) change.projectId = optionalId(wanted["projectId"]);
  if (wanted["parentId"] !== undefined) change.parentId = optionalId(wanted["parentId"]);
  if (wanted["stage"] !== undefined) change.stage = count(wanted["stage"], "stage", 1_000);
  if (wanted["blockedBy"] !== undefined) change.blockedBy = listed(wanted["blockedBy"], "blockedBy");
  if (wanted["labelIds"] !== undefined) change.labelIds = listed(wanted["labelIds"], "labelIds");
  if (wanted["properties"] !== undefined) change.properties = propertyValues(wanted["properties"]);
  if (wanted["startOn"] !== undefined) change.startOn = date(wanted["startOn"], "startOn");
  if (wanted["dueOn"] !== undefined) change.dueOn = date(wanted["dueOn"], "dueOn");
  return change;
}

const HEALTH_MS = 2_000;

async function answers(pool: pg.Pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), HEALTH_MS)));
  const asked = pool.query("SELECT 1").then(
    () => true,
    () => false,
  );
  return Promise.race([asked, late]).finally(() => clearTimeout(timer));
}

export function createTeamApp(options: AppOptions): Hono<Env> {
  const { pool, feed, hub, identity } = options;
  const online = (machineId: string): boolean => hub.online(machineId);
  const tell: Tell = { cancel: (machineId, runId) => hub.cancel(machineId, runId), notify: (machineId) => hub.notify(machineId), say: (machineId, message) => hub.say(machineId, message), agentChanged: (agentId) => hub.agentChanged(agentId) };
  const app = new Hono<Env>();

  app.onError((error, c) => {
    if (error instanceof Refusal) return jsonError(c, error.status as ErrorStatus, error.code, error.message, error.detail);
    options.onWarning(`${c.req.method} ${c.req.path}: ${error.message}`);
    return c.json(errorEnvelope("internal_error", "the request failed"), 500);
  });
  app.notFound((c) => jsonError(c, 404, "not_found", "not found"));

  app.use("*", cors({ origin: "*", allowHeaders: ["authorization", "content-type", "idempotency-key", "range", "if-none-match", "if-range", "mcp-protocol-version", "mcp-session-id"], allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], exposeHeaders: ["content-disposition", "content-range", "etag", "retry-after", "www-authenticate"], maxAge: 600 }));

  app.get("/team/v1/health", async (c) => {
    const database = await answers(pool);
    return c.json({ ok: database, version, database }, database ? 200 : 503);
  });
  app.get("/team/v1/links/:code", async (c) => c.json(await showLink(pool, linkCode(c))));

  const fired = { tell, online };
  const limits = Limits.create(() => feed.now());
  app.post("/team/v1/hooks/:key", async (c) => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket;
    const address = clientAddress(c.req.header("x-forwarded-for"), options.trustedProxyHops, socket?.remoteAddress);
    const said = await hook(feed, pool, limits, c.req.param("key"), address, c.req.raw, fired, options.vault);
    if (said.retryAfter !== undefined) c.header("retry-after", String(said.retryAfter));
    return c.json(said.body, said.status);
  });

  const git = gitContext(options.gitAddresses, { pool, feed, vault: options.vault, app: options.gitApp, outside: options.gitOutside, tell, onWarning: options.onWarning });
  const runKeys = RunKeys.create(git);
  options.onGit(git, runKeys);
  const gitHooks = GitHooks.create(git);
  app.post("/team/v1/git/hooks/:c", async (c) => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket;
    const address = clientAddress(c.req.header("x-forwarded-for"), options.trustedProxyHops, socket?.remoteAddress);
    const said = await gitHooks.deliver(c.req.param("c"), address, c.req.raw);
    return c.json(said.body, said.status);
  });

  app.post("/team/v1/git/github", async (c) => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket;
    const said = await gitHooks.deliverApp(clientAddress(c.req.header("x-forwarded-for"), options.trustedProxyHops, socket?.remoteAddress), c.req.raw);
    return c.json(said.body, said.status);
  });

  const files = { pool, feed, store: options.store };
  const tickets = fileTickets();
  ticketedContent(app, files, "/team/v1/workspaces/:w/files/:f/content", tickets);

  oauthCallback(app, options.apps);

  const outsiders = { pool, feed, identity, publicUrl: options.publicUrl === null ? null : withoutTail(options.publicUrl, "/"), trustedProxyHops: options.trustedProxyHops, onWarning: options.onWarning };
  openMcpRoutes(app, outsiders);

  app.use("/team/v1/*", async (c, next) => {
    const credential = bearerToken(c.req.header("authorization"));
    const inside = insideOf(c.env);
    if (inside !== null) {
      c.set("person", inside.person);
      c.set("actor", inside.actor);
    } else if (credential !== null && credential !== undefined && isOutsideCredential(credential)) throw new Refusal(401, "invalid_api_key", "that credential is not valid here");
    else if (credential !== null && credential !== undefined && isRunToken(credential)) c.set("actor", await runActor(pool, credential));
    else {
      const person = await identity.person(credential);
      await requireKeyMay(pool, c.req.method, c.req.path, person.key);
      c.set("person", person);
      c.set("actor", personActor(person.id));
      const now = feed.now();
      await pool.query("UPDATE members SET seen_at = $2 WHERE user_id = $1 AND seen_at < $3", [person.id, now, now - 60 * 60_000]);
    }
    c.set("credential", credential ?? "");
    return next();
  });
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: tooLarge });
  const limited = limit(BODY_BYTES);
  const larger = limit(DOC_BODY_BYTES);
  const skillLimit = (c: Context<Env>): ReturnType<typeof limit> | null => {
    const bytes = skillBodyBytes(c.req.method, c.req.path) ?? squadBodyBytes(c.req.method, c.req.path);
    return bytes === null ? null : limit(bytes);
  };
  app.use("/team/v1/*", (c, next) => (c.req.method === "POST" && UPLOAD_PATH.test(c.req.path) ? next() : (skillLimit(c) ?? (isDocWrite(c.req.method, c.req.path) ? larger : limited))(c, next)));
  app.use("/team/v1/*", async (c, next) => {
    const key = c.get("person")?.key;
    const packed = /^(multipart\/form-data|application\/(x-)?zip|application\/octet-stream)/.test(c.req.header("content-type") ?? "");
    if (key?.workspaceId != null && !packed && squadBodyBytes(c.req.method, c.req.path) !== null) await requireKeyNames(pool, key, (await body(c))["workspaceId"]);
    return next();
  });
  app.use("/team/v1/*", async (c, next) => {
    const run = c.get("actor").run;
    if (run === null) return next();
    const { rows } = await pool.query("SELECT slug FROM workspaces WHERE id = $1", [run.workspaceId]);
    await requireAgentMay(c.req.method, c.req.path, [run.workspaceId, rows[0]?.slug], () => body(c), run.group, run.advisory, run.builder ?? null);
    return next();
  });

  const actor = (c: Context<Env>): Actor => c.get("actor");
  const me = (c: Context<Env>): string => c.get("person").id;
  const member = (c: Context<Env>): Promise<string> => {
    const ref = c.req.param("w") ?? "";
    if (!/^[\w-]{1,100}$/.test(ref)) throw notFound();
    const run = actor(c).run;
    return run !== null ? Promise.resolve(run.workspaceId) : resolveWorkspace(pool, ref, me(c));
  };
  const W = "/team/v1/workspaces/:w";

  mcpRoutes(app, { ...outsiders, me, member, body });
  const admin = (c: Context<Env>): boolean => actor(c).run === null && c.get("person").isAdmin === true;
  gitRoutes(app, { git, keys: runKeys, publicUrl: outsiders.publicUrl, admin, me, actor, member, body });
  autopilotRoutes(app, { pool, feed, vault: options.vault, env: fired, actor, member, body });
  wakeupRoutes(app, { pool, feed, tell, actor, member, body });
  squadRoutes(app, { pool, feed, online, store: options.store, outside: options.outside, tell, actor, member, body });
  processRoutes(app, { pool, feed, me, actor, member, body });
  checkinRoutes(app, { feed, env: fired, me, actor, member, body });
  agentRoutes(app, { pool, feed, store: options.store, vault: options.vault, online, tell, me, actor, member, body });
  builderRoutes(app, { pool, feed, store: options.store, online, tell, me, actor, member, body });
  chatExtraRoutes(app, { pool, feed, store: options.store, tell, me, actor, member, body });
  chatRoutes(app, { pool, feed, store: options.store, tell, me, actor, member, body });
  messengerRoutes(app, { ctx: options.messengers.context, me, actor, member, body });
  inboxRoutes(app, { pool, feed, me, member, body });
  viewRoutes(app, { pool, feed, me, actor, member, body });
  docRoutes(app, { pool, feed, tell, actor, member, body, keyed: (c) => c.get("person")?.via === "api_key" });
  skillRoutes(app, { pool, feed, outside: options.outside, actor, member, body });
  const gateway = Gateway.create({ pool, vault: options.vault, outside: options.outside, apps: options.apps, now: () => feed.now() });
  serverRoutes(app, { pool, feed, vault: options.vault, outside: options.outside, gateway, actor, member, body });
  appRoutes(app, { pool, apps: options.apps, feed, tell, actor, member, body });
  usageRoutes(app, { pool, feed, actor, member, body });
  launchRoutes(app, { pool, feed, links: { online, command: (machineId, message) => hub.command(machineId, message) }, actor, member, body });
  app.get("/team/v1/me/about", async (c) => c.json({ about: await readAbout(pool, me(c)) }));
  app.put("/team/v1/me/about", async (c) => {
    const about = text((await body(c))["about"], "about", ABOUT_MAX);
    await saveAbout(pool, me(c), about);
    return c.json({ about: await readAbout(pool, me(c)) });
  });
  app.get("/team/v1/me/settings", async (c) => c.json(await mySettings(pool, me(c))));
  app.patch("/team/v1/me/settings", async (c) => c.json(await saveMySettings(pool, me(c), await body(c))));
  app.get("/team/v1/me/sole-owner", async (c) => c.json({ workspaces: await soleOwned(pool, me(c)) }));
  app.post("/team/v1/workspaces", async (c) => {
    const wanted = await body(c);
    const made = await createWorkspace(
      pool,
      me(c),
      name(wanted["name"]),
      wanted["slug"] === undefined ? null : slug(wanted["slug"]),
      prefix(wanted["prefix"]),
      options.creation,
      c.get("person").isAdmin === true,
    );
    return c.json(made, 201);
  });
  app.get("/team/v1/workspaces", async (c) => {
    const key = c.get("person").key;
    const workspaces = within(key, (await listWorkspaces(pool, me(c))) as { id: string }[]);
    return c.json({ workspaces, mayCreateWorkspace: key?.workspaceId == null && (await mayCreate(pool, me(c), options.creation, c.get("person").isAdmin === true)) });
  });
  app.post(`${W}/keys`, async (c) => {
    if (c.get("person").via !== "session") throw new Refusal(403, "session_required", "sign in on the page to make a key");
    const workspaceId = await member(c);
    const made = await identity.mintKey(c.get("credential"), { ...(await body(c)), workspaceId });
    return c.json(made.body as object, made.status as 201);
  });
  app.get(W, async (c) => c.json(await readWorkspace(pool, await member(c), me(c))));
  app.put(`${W}/avatar`, async (c) => {
    const workspaceId = await member(c);
    await setPicture(feed, workspaceId, me(c), Buffer.from(await c.req.arrayBuffer()));
    return c.body(null, 204);
  });
  app.delete(`${W}/avatar`, async (c) => {
    await setPicture(feed, await member(c), me(c), null);
    return c.body(null, 204);
  });
  app.get(`${W}/avatar`, async (c) => {
    const found = await readPicture(pool, await member(c));
    const headers = { etag: `"${found.etag}"`, "cache-control": "private, no-cache", "x-content-type-options": "nosniff" };
    if (c.req.header("if-none-match") === headers.etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(found.bytes), 200, { ...headers, "content-type": found.type });
  });
  app.patch(W, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const change: WorkspaceChange = {};
    if (wanted["name"] !== undefined) change.name = name(wanted["name"]);
    if (wanted["description"] !== undefined) change.description = text(wanted["description"], "description", WORKSPACE_TEXT_MAX);
    if (wanted["context"] !== undefined) change.context = text(wanted["context"], "context", CONTEXT_MAX);
    const lettered = prefix(wanted["prefix"]);
    if (lettered !== null) change.prefix = lettered;
    const limit = count(wanted["chainLimit"], "chainLimit", 100);
    if (limit !== null) change.chainLimit = limit;
    if (wanted["childDone"] !== undefined) change.childDone = flag(wanted["childDone"], "childDone", true);
    if (wanted["childDoneInstruction"] !== undefined) change.childDoneInstruction = childDoneInstructionOf(wanted["childDoneInstruction"]);
    if (wanted["quiet"] !== undefined) change.quiet = quietOf(wanted["quiet"]);
    if (wanted["repos"] !== undefined) change.repos = reposOf(wanted["repos"]);
    if (wanted["github"] !== undefined) change.github = githubOf(wanted["github"]);
    return c.json(await changeWorkspace(feed, workspaceId, me(c), change));
  });
  app.delete(W, async (c) => {
    const workspaceId = await member(c);
    await deleteWorkspace(feed, options.store, workspaceId, me(c), (await body(c))["name"], tell.cancel);
    if (!(await identity.forgetKeys(workspaceId))) options.onWarning(`workspace ${workspaceId}: its API keys were not dropped at identity`);
    return c.body(null, 204);
  });
  app.put(`${W}/pin`, async (c) => {
    const workspaceId = await member(c);
    const pinned = (await body(c))["pinned"];
    if (typeof pinned !== "boolean") throw badRequest("pinned must be true or false");
    return c.json(await pinWorkspace(feed, workspaceId, me(c), pinned));
  });
  app.post(`${W}/leave`, async (c) => {
    await leaveWorkspace(feed, await member(c), me(c), tell);
    return c.body(null, 204);
  });

  app.get(`${W}/members`, async (c) => c.json({ members: await listMembers(pool, await member(c), actor(c)) }));
  app.patch(`${W}/members/:u`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const role = oneOf<Role>(wanted["role"], ROLES, "role", "bad_role");
    return c.json(await changeRole(feed, workspaceId, me(c), param(c, "u"), role, ids(wanted["projects"]), tell));
  });
  app.put(`${W}/members/:u/projects`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await setGuestProjects(feed, workspaceId, me(c), param(c, "u"), ids((await body(c))["projects"])));
  });
  app.delete(`${W}/members/:u`, async (c) => {
    await removeMember(feed, await member(c), me(c), param(c, "u"), tell);
    return c.body(null, 204);
  });

  app.post(`${W}/invitations`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const asked = wanted["role"] === undefined || wanted["role"] === "" ? "member" : wanted["role"];
    const role = oneOf<Role>(asked, ["admin", "member", "guest"], "role", "bad_role");
    const made = await invite(feed, workspaceId, me(c), emailAddress(wanted["email"]), role, ids(wanted["projects"]));
    const url = options.publicUrl === null ? null : `${withoutTail(options.publicUrl, "/")}/#/invite/${made.id}`;
    const workspace = (await pool.query("SELECT name FROM workspaces WHERE id = $1", [workspaceId])).rows[0]?.name ?? "";
    const mailed = url !== null && (await identity.mailInvitation({ to: made.email, workspace, inviter: c.get("person").name, url }));
    return c.json({ ...made, mailed }, 201);
  });
  app.get(`${W}/invitations`, async (c) => c.json({ invitations: await listInvitations(pool, await member(c), me(c)) }));
  app.delete(`${W}/invitations/:i`, async (c) => {
    await withdrawInvitation(feed, await member(c), me(c), param(c, "i"));
    return c.body(null, 204);
  });
  app.get("/team/v1/invitations", async (c) => c.json({ invitations: await ownInvitations(pool, c.get("person")) }));
  app.get("/team/v1/invitations/:i", async (c) => c.json(await ownInvitation(pool, c.get("person"), param(c, "i"))));
  app.post("/team/v1/invitations/:i/accept", async (c) => c.json(await acceptInvitation(feed, c.get("person"), param(c, "i"))));
  app.post("/team/v1/invitations/:i/decline", async (c) => {
    await declineInvitation(feed, c.get("person"), param(c, "i"));
    return c.body(null, 204);
  });

  app.post(`${W}/links`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const link = await createLink(feed, workspaceId, me(c), () => ({
      role: oneOf(wanted["role"], ["admin", "member"], "role", "bad_role"),
      hours: count(wanted["hours"], "hours", 87_600),
      uses: count(wanted["uses"], "uses", 10_000),
    }));
    return c.json(link, 201);
  });
  app.get(`${W}/links`, async (c) => c.json({ links: await listLinks(feed, await member(c), me(c)) }));
  app.delete(`${W}/links`, async (c) => {
    await revokeLinks(feed, await member(c), me(c));
    return c.body(null, 204);
  });
  app.post("/team/v1/links/:code/join", async (c) => c.json(await joinByLink(feed, c.get("person"), linkCode(c))));

  const greet = async (workspaceId: string, userId: string, projectId: string): Promise<void> => {
    await introduce(feed, workspaceId, userId, projectId, fired).catch((error: unknown) => options.onWarning(`first message of ${projectId}: ${String(error)}`));
  };
  const opening = (value: unknown): boolean => {
    if (value !== undefined && typeof value !== "boolean") throw badRequest("openLead must be true or false");
    return value === true;
  };
  app.post(`${W}/projects`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const access = oneOf(wanted["access"] ?? "workspace", PROJECT_ACCESS, "access");
    const open = opening(wanted["openLead"]);
    const extras = {
      repos: wanted["repos"],
      places: wanted["places"],
      processId: wanted["processId"] === undefined ? null : optionalId(wanted["processId"]),
      folderId: wanted["folderId"],
      people: somePeople(wanted["people"]),
    };
    const made = await makeProject(feed, workspaceId, me(c), name(wanted["name"], PROJECT_NAME_MAX), access, projectFields(wanted), extras);
    if (open) await greet(workspaceId, me(c), made.id);
    return c.json(made, 201);
  });
  app.get(`${W}/projects`, async (c) => c.json({ projects: await listProjects(pool, await member(c), me(c)) }));
  app.get(`${W}/projects/:p/places`, async (c) => c.json(await listPlaces(pool, await member(c), me(c), param(c, "p"))));
  app.post(`${W}/projects/:p/places`, async (c) => c.json(await addPlace(feed, await member(c), me(c), param(c, "p"), await body(c)), 201));
  app.patch(`${W}/projects/:p/places/:l`, async (c) => c.json(await changePlace(feed, await member(c), me(c), param(c, "p"), param(c, "l"), await body(c))));
  app.delete(`${W}/projects/:p/places/:l`, async (c) => {
    await deletePlace(feed, await member(c), me(c), param(c, "p"), param(c, "l"));
    return c.body(null, 204);
  });
  app.get(`${W}/projects/private`, async (c) => c.json({ projects: await listPrivate(pool, await member(c), me(c)) }));
  app.get(`${W}/projects/:p`, async (c) => c.json(await readProject(pool, await member(c), me(c), param(c, "p"))));
  app.patch(`${W}/projects/:p`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const change: ProjectFields & { name?: string; access?: string; people?: string[]; dropPeople?: string[] } = projectFields(wanted);
    if (wanted["name"] !== undefined) change.name = name(wanted["name"], PROJECT_NAME_MAX);
    if (wanted["access"] !== undefined) change.access = oneOf(wanted["access"], PROJECT_ACCESS, "access");
    if (wanted["people"] !== undefined) change.people = somePeople(wanted["people"]);
    if (wanted["dropPeople"] !== undefined) change.dropPeople = somePeople(wanted["dropPeople"]);
    const open = opening(wanted["openLead"]);
    const led = open && (await pool.query("SELECT 1 FROM projects WHERE id = $1 AND lead_type = 'agent'", [param(c, "p")])).rowCount !== 0;
    const changed = await changeProject(feed, workspaceId, me(c), param(c, "p"), change);
    await followLead(feed, workspaceId, changed.id, tell);
    if (open && !led) await greet(workspaceId, me(c), changed.id);
    return c.json(changed);
  });
  for (const [path, archived] of [["archive", true], ["restore", false]] as const) {
    app.post(`${W}/projects/:p/${path}`, async (c) => c.json(await archiveProject(feed, await member(c), me(c), param(c, "p"), archived)));
  }
  app.delete(`${W}/projects/:p`, async (c) => {
    const workspaceId = await member(c);
    const said = c.req.query("tasks");
    const tasks = said === undefined ? null : oneOf(said, ["keep", "delete"] as const, "tasks");
    await deleteProject(feed, options.store, workspaceId, actor(c), param(c, "p"), tasks, tell);
    return c.body(null, 204);
  });
  app.get(`${W}/projects/:p/people`, async (c) => c.json({ people: await listPeople(pool, await member(c), me(c), param(c, "p")) }));
  app.post(`${W}/projects/:p/people`, async (c) => {
    const workspaceId = await member(c);
    return c.json({ people: await addToProject(feed, workspaceId, me(c), param(c, "p"), people((await body(c))["people"])) });
  });
  app.delete(`${W}/projects/:p/people/:u`, async (c) => {
    await removeFromProject(feed, await member(c), me(c), param(c, "p"), param(c, "u"));
    return c.body(null, 204);
  });
  app.post(`${W}/projects/:p/join`, async (c) => c.json(await joinProject(feed, await member(c), me(c), param(c, "p"))));

  const folders = `${W}/project-folders`;
  app.get(folders, async (c) => c.json(await listFolders(pool, await member(c), actor(c))));
  app.post(folders, async (c) => c.json(await createFolder(feed, await member(c), actor(c), await body(c)), 201));
  app.post(`${folders}/file`, async (c) => c.json(await fileProject(feed, await member(c), actor(c), await body(c))));
  app.patch(`${folders}/:f`, async (c) => c.json(await renameFolder(feed, await member(c), actor(c), param(c, "f"), await body(c))));
  app.post(`${folders}/:f/move`, async (c) => c.json(await moveFolder(feed, await member(c), actor(c), param(c, "f"), await body(c))));
  app.delete(`${folders}/:f`, async (c) => {
    await deleteFolder(feed, await member(c), actor(c), param(c, "f"));
    return c.body(null, 204);
  });

  app.get(`${W}/machines`, async (c) => {
    const rows = await listMachines(pool, await member(c), me(c), online);
    const machines = rows.map((row) => {
      const said = hub.release(row.id);
      return said === null ? row : { ...row, version: said.version, ...(row.mine && said.update !== null ? { update: said.update } : {}) };
    });
    return c.json({ machines });
  });

  app.put(`${W}/machines/:m/access`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const mode = wanted["mode"];
    if (mode !== "private" && mode !== "everyone" && mode !== "people") throw badRequest("mode must be private, everyone or people");
    const userIds = mode === "people" ? somePeople(wanted["userIds"]) : [];
    const agents = wanted["agents"] === undefined ? [] : ids(wanted["agents"]);
    if (agents === null) throw badRequest("agents must be a list of agent ids");
    const asked = { access: { mode, userIds }, confirm: flag(wanted["confirm"], "confirm", false), agents } as const;
    return c.json(await setMachineAccess(feed, workspaceId, me(c), param(c, "m"), asked, tell));
  });

  app.post(`${W}/tasks`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const task = {
      ...taskFields(wanted),
      title: title(wanted["title"]),
      description: longText(wanted["description"] ?? "", "description"),
      status: status(wanted["status"] ?? "todo"),
      fileIds: someFiles(wanted["fileIds"], "a task") ?? [],
      allowDuplicate: flag(wanted["allowDuplicate"], "allowDuplicate", false),
    };
    const key = c.req.header("idempotency-key") ?? null;
    if (key !== null && (key.length === 0 || key.length > KEY_MAX)) throw badRequest(`an idempotency key is 1 to ${KEY_MAX} characters`);
    const made = await createTask(feed, workspaceId, actor(c), task, flag(wanted["start"], "start", true), tell, key);
    return c.json(made, made.replayed === true ? 200 : 201);
  });
  app.get(`${W}/tasks`, async (c) => c.json(await listTasks(pool, await member(c), me(c))));
  app.post(`${W}/tasks/preview`, async (c) => {
    const workspaceId = await member(c);
    const read = (await body(c))["tasks"];
    if (!Array.isArray(read) || read.length > 500) throw badRequest("tasks must be a list of at most 500");
    const wanted = read.map((one: unknown) => {
      if (typeof one !== "object" || one === null) throw badRequest("tasks must be objects");
      const each = one as Record<string, unknown>;
      return {
        taskId: each["taskId"] === undefined ? null : id(each["taskId"]),
        status: each["status"] === undefined ? null : status(each["status"]),
        agentId: each["agentId"] === undefined ? undefined : optionalId(each["agentId"]),
        ...(each["projectId"] === undefined ? {} : { projectId: optionalId(each["projectId"]) }),
        ...(each["squadId"] === undefined ? {} : { squadId: optionalId(each["squadId"]) }),
      };
    });
    return c.json({ starts: await previewStarts(pool, workspaceId, me(c), wanted) });
  });
  app.get(`${W}/tasks/:t`, async (c) => c.json(await readTask(pool, await member(c), actor(c), param(c, "t"))));
  app.post(`${W}/tasks/batch`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const sent = wanted["change"] ?? {};
    if (typeof sent !== "object" || sent === null || Array.isArray(sent)) throw badRequest("change must be an object");
    const fields = sent as Record<string, unknown>;
    if (["title", "description", "duplicateOf", "blockedBy", "labelIds"].some((key) => fields[key] !== undefined)) throw badRequest("that is not changed in many tasks at once");
    const change = taskFields(fields);
    if (fields["status"] !== undefined) change.status = status(fields["status"]);
    if ((wanted["addPersonIds"] ?? wanted["removePersonIds"]) !== undefined && ["agentId", "personId", "personIds", "squadId"].some((key) => fields[key] !== undefined)) {
      throw badRequest("an assignee, or a person to add or remove, not both");
    }
    const batch = {
      ids: batchIds(wanted["ids"]),
      change,
      add: listed(wanted["addLabelIds"] ?? [], "addLabelIds"),
      remove: listed(wanted["removeLabelIds"] ?? [], "removeLabelIds"),
      addPerson: onePerson(wanted["addPersonIds"] ?? [], "addPersonIds"),
      removePerson: onePerson(wanted["removePersonIds"] ?? [], "removePersonIds"),
      start: flag(wanted["start"], "start", true),
      dry: flag(wanted["dryRun"], "dryRun", false),
    };
    return c.json(await changeTasks(feed, workspaceId, actor(c), batch, tell));
  });
  app.post(`${W}/tasks/batch-delete`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    return c.json(await deleteTasks(feed, options.store, workspaceId, actor(c), batchIds(wanted["ids"]), flag(wanted["dryRun"], "dryRun", false), tell));
  });
  app.patch(`${W}/tasks/:t`, async (c) => {
    const workspaceId = await member(c);
    const taskId = param(c, "t");
    const wanted = await body(c);
    const change = taskFields(wanted);
    if (wanted["title"] !== undefined) change.title = title(wanted["title"]);
    if (wanted["description"] !== undefined) change.description = string(wanted["description"], "description");
    if (wanted["descriptionEdits"] !== undefined && actor(c).via !== undefined) {
      if (change.description !== undefined) throw badRequest("description or its edits, not both");
      change.descriptionEdits = editsOf(wanted["descriptionEdits"]);
    }
    if (wanted["status"] !== undefined) change.status = status(wanted["status"]);
    if (wanted["enterStep"] !== undefined) change.enterStep = flag(wanted["enterStep"], "enterStep", false);
    if (wanted["stopPrevious"] !== undefined) change.stopPrevious = flag(wanted["stopPrevious"], "stopPrevious", false);
    if (wanted["duplicateOf"] !== undefined) {
      if (Object.keys(wanted).some((key) => key !== "duplicateOf" && key !== "start")) throw badRequest("duplicateOf is sent alone");
      if (typeof wanted["duplicateOf"] !== "string") throw badRequest("duplicateOf must be a task");
      change.duplicateOf = id(wanted["duplicateOf"]);
    }
    if (wanted["textRevision"] !== undefined) change.textRevision = count(wanted["textRevision"], "textRevision", 1_000_000_000) ?? undefined;
    return c.json(await changeTask(feed, workspaceId, actor(c), taskId, change, flag(wanted["start"], "start", true), tell));
  });
  app.post(`${W}/tasks/:t/move`, async (c) => {
    const workspaceId = await member(c);
    const taskId = param(c, "t");
    const wanted = await body(c);
    const change = taskFields({ agentId: wanted["agentId"], personId: wanted["personId"], personIds: wanted["personIds"], squadId: wanted["squadId"] });
    if (wanted["status"] !== undefined) change.status = status(wanted["status"]);
    const move = { above: optionalId(wanted["above"] ?? null), below: optionalId(wanted["below"] ?? null), change };
    return c.json(await moveTask(feed, workspaceId, actor(c), taskId, move, flag(wanted["start"], "start", true), tell));
  });
  app.post(`${W}/tasks/:t/order`, async (c) => {
    const workspaceId = await member(c);
    const taskId = param(c, "t");
    const wanted = await body(c);
    const move = { above: optionalId(wanted["above"] ?? null), below: optionalId(wanted["below"] ?? null), ...(wanted["stage"] !== undefined && { stage: taskFields({ stage: wanted["stage"] }).stage ?? null }) };
    return c.json(await reorderSubtask(feed, workspaceId, actor(c), taskId, move, tell));
  });
  app.delete(`${W}/tasks/:t`, async (c) => {
    await deleteTask(feed, options.store, await member(c), actor(c), param(c, "t"), tell);
    return c.body(null, 204);
  });

  app.get(`${W}/statuses`, async (c) => c.json({ statuses: await listStatuses(pool, await member(c), actor(c)) }));
  app.post(`${W}/statuses`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const made = {
      name: name(wanted["name"], STATUS_NAME_MAX),
      category: oneOf(wanted["category"], CATEGORIES, "category"),
      description: text(trimmed(wanted["description"] ?? ""), "description", STATUS_TEXT_MAX),
      color: oneOf(wanted["color"] ?? "gray", LABEL_COLORS, "color"),
      icon: statusIcon(wanted["icon"]),
      parking: flag(wanted["parking"], "parking", false),
      ...(wanted["key"] === undefined ? {} : { key: newKey(wanted["key"]) }),
    };
    return c.json(await createStatus(feed, workspaceId, me(c), made), 201);
  });
  app.patch(`${W}/statuses/:key`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const change: StatusChange = {};
    if (wanted["name"] !== undefined) change.name = name(wanted["name"], STATUS_NAME_MAX);
    if (wanted["description"] !== undefined) change.description = text(trimmed(wanted["description"]), "description", STATUS_TEXT_MAX);
    if (wanted["color"] !== undefined) change.color = oneOf(wanted["color"], LABEL_COLORS, "color");
    if (wanted["icon"] !== undefined) change.icon = statusIcon(wanted["icon"]);
    if (wanted["parking"] !== undefined) change.parking = flag(wanted["parking"], "parking", false);
    if (wanted["archived"] !== undefined) {
      if (wanted["archived"] !== false) throw badRequest("archived is false, to bring one back; DELETE archives");
      change.archived = false;
    }
    if (wanted["position"] !== undefined) {
      const position = wanted["position"];
      if (typeof position !== "number" || !Number.isInteger(position) || position < 0) throw badRequest("position is a place in its category, from 0");
      change.position = position;
    }
    return c.json(await changeStatus(feed, workspaceId, me(c), param(c, "key"), change));
  });
  app.delete(`${W}/statuses/:key`, async (c) => {
    await deleteStatus(feed, await member(c), me(c), param(c, "key"));
    return c.body(null, 204);
  });

  app.get(`${W}/labels`, async (c) => c.json({ labels: await listLabels(pool, await member(c), actor(c)) }));
  app.post(`${W}/labels`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const color = oneOf(wanted["color"], LABEL_COLORS, "color");
    return c.json(await createLabel(feed, workspaceId, me(c), name(wanted["name"], LABEL_NAME_MAX), color), 201);
  });
  app.get(`${W}/labels/:l/count`, async (c) => c.json({ count: await labelledTasks(pool, await member(c), actor(c), param(c, "l")) }));
  app.patch(`${W}/labels/:l`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const change: { name?: string; color?: string } = {};
    if (wanted["name"] !== undefined) change.name = name(wanted["name"], LABEL_NAME_MAX);
    if (wanted["color"] !== undefined) change.color = oneOf(wanted["color"], LABEL_COLORS, "color");
    return c.json(await changeLabel(feed, workspaceId, me(c), param(c, "l"), change));
  });
  app.delete(`${W}/labels/:l`, async (c) => {
    await deleteLabel(feed, await member(c), me(c), param(c, "l"));
    return c.body(null, 204);
  });

  app.get(`${W}/properties`, async (c) => c.json({ properties: await listProperties(pool, await member(c), actor(c)) }));
  app.post(`${W}/properties`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createProperty(feed, workspaceId, me(c), await body(c)), 201);
  });
  app.patch(`${W}/properties/:p`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeProperty(feed, workspaceId, me(c), param(c, "p"), await body(c)));
  });
  app.delete(`${W}/properties/:p`, async (c) => {
    await deleteProperty(feed, await member(c), me(c), param(c, "p"));
    return c.body(null, 204);
  });

  app.get(`${W}/search`, async (c) => {
    const q = clean(c.req.query("q") ?? "").trim();
    if (q.length === 0 || q.length > SEARCH_MAX) throw badRequest(`q must be 1 to ${SEARCH_MAX} characters`);
    const projectId = c.req.query("projectId");
    const search = {
      q,
      closed: c.req.query("closed") === "1",
      projectId: projectId === undefined ? null : id(projectId),
      limit: boundedInt(c.req.query("limit"), 20, SEARCH_LIMIT) || 20,
      offset: boundedInt(c.req.query("offset"), 0, 1_000_000),
    };
    return c.json(await searchTasks(pool, await member(c), actor(c), search));
  });
  app.get(`${W}/tasks/:t/timeline`, async (c) => c.json(await timeline(pool, await member(c), actor(c), param(c, "t"))));
  app.post(`${W}/tasks/:t/retry`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await retryTask(feed, workspaceId, me(c), param(c, "t"), flag((await body(c))["fresh"], "fresh", false), tell), 202);
  });

  app.get(`${W}/tasks/:t/comments`, async (c) => {
    const thread = c.req.query("thread");
    const wanted = { thread: thread === undefined ? null : id(thread), since: boundedInt(c.req.query("since"), 0, Number.MAX_SAFE_INTEGER) };
    return c.json(await listComments(pool, await member(c), actor(c), param(c, "t"), wanted));
  });
  app.post(`${W}/tasks/:t/comments`, async (c) => {
    const workspaceId = await member(c);
    const taskId = param(c, "t");
    const wanted = await body(c);
    const key = c.req.header("idempotency-key") ?? null;
    if (key !== null && (key.length === 0 || key.length > KEY_MAX)) throw badRequest(`an idempotency key is 1 to ${KEY_MAX} characters`);
    const comment = {
      text: wanted["text"],
      parentId: parentId(wanted["parentId"]),
      kind: oneOf(wanted["kind"] ?? "comment", COMMENT_KINDS, "kind"),
      suppress: suppressed(wanted["suppressAgentIds"]),
      key,
      fileIds: someFiles(wanted["fileIds"], "a comment") ?? [],
      waitFor: awaited(wanted["waitFor"]),
    };
    const now = wanted["now"] === undefined ? [] : ids(wanted["now"]);
    if (now === null) throw badRequest("now must be a list of agent ids");
    const { replayed, ...posted } = await postComment(feed, workspaceId, actor(c), taskId, comment, tell);
    if (replayed === undefined && now.length > 0) await sayComment(feed, workspaceId, taskId, posted.comment.id, now, tell);
    return replayed === undefined ? c.json(posted, 201) : c.json({ ...posted, replayed }, 200);
  });
  app.post(`${W}/tasks/:t/comments/preview`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const comment = { text: wanted["text"], parentId: parentId(wanted["parentId"]), commentId: wanted["commentId"] === undefined ? null : id(wanted["commentId"]) };
    return c.json(await previewComment(feed, workspaceId, me(c), param(c, "t"), comment));
  });
  app.patch(`${W}/comments/:c`, async (c) => {
    const workspaceId = await member(c);
    const commentId = param(c, "c");
    const wanted = await body(c);
    const change = {
      text: wanted["text"],
      expectedRevision: count(wanted["expectedRevision"], "expectedRevision", Number.MAX_SAFE_INTEGER),
      suppress: suppressed(wanted["suppressAgentIds"]),
      fileIds: someFiles(wanted["fileIds"], "a comment"),
    };
    return c.json(await editComment(feed, options.store, workspaceId, me(c), commentId, change, tell));
  });
  app.put(`${W}/comments/:c/waiting`, async (c) => {
    const workspaceId = await member(c);
    const wanted = (await body(c))["for"];
    if (wanted === undefined) throw badWaitFor();
    return c.json(await changeAwaited(feed, workspaceId, me(c), param(c, "c"), awaited(wanted)));
  });
  app.delete(`${W}/comments/:c`, async (c) => {
    await deleteComment(feed, options.store, await member(c), me(c), param(c, "c"), tell);
    return c.body(null, 204);
  });
  app.post(`${W}/comments/:c/pin`, async (c) => c.json(await pinComment(feed, await member(c), actor(c), param(c, "c"), true)));
  app.delete(`${W}/comments/:c/pin`, async (c) => c.json(await pinComment(feed, await member(c), actor(c), param(c, "c"), false)));
  app.post(`${W}/comments/:c/resolve`, async (c) => c.json(await resolveComment(feed, await member(c), me(c), param(c, "c"), true)));
  app.delete(`${W}/comments/:c/resolve`, async (c) => c.json(await resolveComment(feed, await member(c), me(c), param(c, "c"), false)));

  app.post(`${W}/quick-tasks`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const quick = { text: string(wanted["text"], "text"), projectId: wanted["projectId"] === undefined ? null : optionalId(wanted["projectId"]), fileIds: someFiles(wanted["fileIds"], "a task") ?? [] };
    return c.json(await quickTask(feed, workspaceId, me(c), id(wanted["agentId"]), quick, tell.notify), 202);
  });
  app.post(`${W}/runs/:r/reassign`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await reassignRun(feed, workspaceId, me(c), param(c, "r"), id((await body(c))["agentId"]), tell), 201);
  });
  app.delete(`${W}/runs/:r/events`, async (c) => c.json(await clearEvents(feed, await member(c), me(c), param(c, "r"))));
  app.put(`${W}/projects/:p/follow`, async (c) => {
    await followProject(feed, await member(c), me(c), param(c, "p"), true);
    return c.body(null, 204);
  });
  app.delete(`${W}/projects/:p/follow`, async (c) => {
    await followProject(feed, await member(c), me(c), param(c, "p"), false);
    return c.body(null, 204);
  });
  app.get(`${W}/projects/:p/activity`, async (c) => c.json(await projectActivity(pool, await member(c), me(c), param(c, "p"), c.req.query("cursor") ?? null)));
  for (const [path, about] of [
    [`${W}/comments/:c/reactions`, (c: Context<Env>) => ({ commentId: param(c, "c") })],
    [`${W}/tasks/:t/reactions`, (c: Context<Env>) => ({ taskId: param(c, "t") })],
  ] as const) {
    app.post(path, async (c) => c.json(await react(feed, await member(c), actor(c), about(c), emojiOf((await body(c))["emoji"]), true)));
    app.delete(path, async (c) => c.json(await react(feed, await member(c), actor(c), about(c), emojiOf(c.req.query("emoji")), false)));
  }
  app.post(`${W}/questions`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await ask(feed, workspaceId, actor(c), askedOf(await body(c))), 201);
  });
  app.post(`${W}/questions/:q/close`, async (c) => c.json(await closeQuestion(feed, await member(c), actor(c), param(c, "q"))));
  app.post(`${W}/comments/:c/answer`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await answerComment(feed, workspaceId, me(c), param(c, "c"), await body(c), tell), 201);
  });
  app.post(`${W}/comments/:c/dismiss`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await dismissComment(feed, workspaceId, me(c), param(c, "c")));
  });
  app.post(`${W}/chats/:c/messages/:m/answer`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await answerMessage(feed, workspaceId, me(c), param(c, "c"), param(c, "m"), await body(c), tell), 202);
  });
  app.post(`${W}/chats/:c/messages/:m/dismiss`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await dismissMessage(feed, workspaceId, me(c), param(c, "c"), param(c, "m")));
  });
  app.post(`${W}/comments/:c/task`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const source = await commentSource(pool, workspaceId, me(c), param(c, "c"));
    const task = {
      ...taskFields(wanted),
      parentId: source.taskId,
      title: title(wanted["title"] ?? source.title),
      description: longText([wanted["description"] ?? "", source.quoted].filter((part) => part !== "").join("\n\n"), "description"),
      status: status(wanted["status"] ?? "todo"),
      fromCommentId: param(c, "c"),
      allowDuplicate: flag(wanted["allowDuplicate"], "allowDuplicate", false),
    };
    const made = await createTask(feed, workspaceId, actor(c), task, flag(wanted["start"], "start", true), tell);
    await announceSource(feed, param(c, "c"));
    return c.json(made, 201);
  });
  app.get(`${W}/runs/:r`, async (c) => c.json(await readRun(pool, await member(c), actor(c), param(c, "r"))));
  app.get(`${W}/runs/:r/events`, async (c) =>
    c.json(await readEvents(pool, await member(c), me(c), param(c, "r"), boundedInt(c.req.query("after"), 0, 2_147_483_647))),
  );
  app.post(`${W}/runs/:r/retry`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await retryRun(feed, workspaceId, me(c), param(c, "r"), flag((await body(c))["fresh"], "fresh", false), tell), 202);
  });
  app.post(`${W}/runs/:r/cancel`, async (c) => c.json(await cancelRun(feed, await member(c), me(c), param(c, "r"), tell.cancel)));

  fileRoutes(app, files, W, tickets, { member: (c) => member(c as Context<Env>), actor: (c) => actor(c as Context<Env>), param, ids: fileIds, body });

  app.get(`${W}/machines/:m/models`, async (c) => {
    const workspaceId = await member(c);
    const machineId = param(c, "m");
    const harness = text(c.req.query("harness"), "harness", TEAM_ID_MAX_CHARS, 1);
    await asksModels(pool, workspaceId, machineId, me(c), harness);
    return c.json({ models: await hub.models(machineId, harness) });
  });

  app.post(`${W}/tickets`, async (c) => {
    const workspaceId = await member(c);
    const { rows } = await pool.query("SELECT slug FROM workspaces WHERE id = $1", [workspaceId]);
    return c.json({ ticket: options.feedTickets.mint({ workspaceId, slug: rows[0]?.slug ?? "", userId: me(c), credential: c.get("credential") }) });
  });

  app.delete("/team/v1/machines/:m", async (c) => {
    await hub.remove(param(c, "m"), me(c));
    return c.body(null, 204);
  });
  app.patch("/team/v1/machines/:m", async (c) => {
    const machineId = param(c, "m");
    return c.json(await renameMachine(pool, machineId, me(c), name((await body(c))["name"]), online));
  });

  app.get("/team/v1/machines/:m/kept", async (c) => {
    const machineId = param(c, "m");
    await owns(pool, machineId, me(c));
    return c.json({ copies: await hub.kept(machineId) });
  });
  app.delete("/team/v1/machines/:m/kept/:name", async (c) => {
    const machineId = param(c, "m");
    await owns(pool, machineId, me(c));
    return c.json({ copies: await hub.kept(machineId, param(c, "name")) });
  });

  app.post("/team/v1/machines/:m/tickets", async (c) => {
    const machineId = param(c, "m");
    const userId = me(c);
    await owns(pool, machineId, userId);
    const wanted = await body(c);
    const token = text(wanted["machineToken"], "machineToken", 8_192, 1);
    if (!/^[\x21-\x7e]+$/.test(token)) throw badRequest("machineToken is not a token");
    const path = text(wanted["path"], "path", PATH_MAX, 1);
    return c.json({ ticket: options.liveTickets.mint({ userId, machineId, path, token }) });
  });

  return app;

  function someFiles(value: unknown, what: string): string[] | null {
    if (value === undefined) return null;
    const read = fileIds(value);
    if (read.length > FILES_AT_ONCE) throw badRequest(`${what} takes at most ${FILES_AT_ONCE} files at once`);
    if (read.length > 0) requireStore(options.store);
    return read;
  }
}

function linkCode(c: Context): string {
  const code = c.req.param("code") ?? "";
  if (!/^[\w-]{1,100}$/.test(code)) throw notFound();
  return code;
}
