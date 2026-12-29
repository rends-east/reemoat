import { createHmac, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import type { Actor } from "./actor.js";
import { deliveryOf, heldAutopilot, needChange, needStart, write } from "./autopilots.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { fire, type Env } from "./firings.js";
import { badRequest, clean, cleanJson, newId, notFound, Refusal } from "./refusal.js";
import type { Vault } from "./secrets.js";

/** The webhook's address, what a delivery is called, which filters let it through, and sending one again. */

export const HOOK_BYTES = 256 * 1024;
const MINUTE_MS = 60_000;
const SEEN_MS = 30 * 24 * 60 * MINUTE_MS;
const PER_ADDRESS = 600;
const BAD_PER_ADDRESS = 30;
const PER_TRIGGER = 60;
const ADDRESSES_MAX = 10_000;
const KEY_MAX = 255;
const RULES_MAX = 20;
const VALUES_MAX = 100;
const PATH_MAX = 256;
const HEADER_MAX = 1_000;
const KEPT_HEADERS = ["content-type", "user-agent", "x-github-event", "x-github-delivery", "x-gitlab-event", "x-event-type", "idempotency-key"];
const OPS = ["equals", "not_equals", "contains", "in", "exists"];

interface Condition {
  path: string;
  op: string;
  values: unknown[];
}
interface Rule {
  event: string;
  action?: string;
  conditions: Condition[];
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const scalar = (value: unknown): value is string | number | boolean | null => value === null || ["string", "number", "boolean"].includes(typeof value);

function name(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "" || value.length > PATH_MAX) throw badRequest(`a filter's ${what} is 1 to ${PATH_MAX} characters`);
  return clean(value);
}

/** Null for none; each rule is `{event, action?, conditions?: [{path, op, values?}]}`. */
export function filtersOf(value: unknown): Rule[] | null {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value) || value.length > RULES_MAX) throw badRequest(`filters are a list of at most ${RULES_MAX} rules`);
  const rules = value.map((one: unknown): Rule => {
    if (!isObject(one) || Object.keys(one).some((key) => !["event", "action", "conditions"].includes(key))) throw badRequest("a filter is {event, action?, conditions?}");
    const conditions = one["conditions"] ?? [];
    if (!Array.isArray(conditions) || conditions.length > RULES_MAX) throw badRequest(`a filter has at most ${RULES_MAX} conditions`);
    return {
      event: name(one["event"], "event"),
      ...(one["action"] === undefined || one["action"] === null || one["action"] === "" ? {} : { action: name(one["action"], "action") }),
      conditions: conditions.map((each: unknown): Condition => {
        if (!isObject(each) || typeof each["op"] !== "string" || !OPS.includes(each["op"])) throw badRequest(`a condition is {path, op, values}, op one of ${OPS.join(", ")}`);
        const values = each["values"] ?? [];
        if (!Array.isArray(values) || values.length > VALUES_MAX || !values.every(scalar) || (each["op"] !== "exists" && values.length === 0)) {
          throw badRequest(`a condition takes 1 to ${VALUES_MAX} values`);
        }
        return { path: name(each["path"], "path"), op: each["op"], values };
      }),
    };
  });
  return rules.length === 0 ? null : rules;
}

const field = (body: unknown, key: string): string | null => (isObject(body) && typeof body[key] === "string" && body[key] !== "" ? (body[key] as string) : null);

export function eventName(body: unknown, headers: Record<string, string>): string {
  const named = field(body, "event");
  if (named !== null) return named;
  const github = headers["x-github-event"];
  if (github !== undefined && github !== "") {
    const action = field(body, "action");
    return action === null ? `github.${github}` : `github.${github}.${action}`;
  }
  return headers["x-gitlab-event"] || headers["x-event-type"] || field(body, "type") || field(body, "action") || "webhook.received";
}

function actionsOf(body: unknown): string[] {
  const attributes = isObject(body) ? body["object_attributes"] : undefined;
  return [field(body, "action"), field(attributes, "action"), field(attributes, "status"), field(body, "build_status")].filter((one): one is string => one !== null);
}

/** Every value a dotted path reaches; `*` is any key or element. */
function reached(body: unknown, path: string): unknown[] {
  let found: unknown[] = [body];
  for (const step of path.split(".")) {
    const next: unknown[] = [];
    for (const one of found) {
      if (typeof one !== "object" || one === null) continue;
      if (step === "*") next.push(...Object.values(one));
      else if (Object.hasOwn(one, step) && !(Array.isArray(one) && !/^\d+$/.test(step))) next.push((one as Record<string, unknown>)[step]);
    }
    found = next.slice(0, 1_000);
  }
  return found;
}

const same = (a: unknown, b: unknown): boolean => scalar(a) && String(a) === String(b);

function meets(body: unknown, condition: Condition): boolean {
  const found = reached(body, condition.path);
  if (found.length === 0) return false;
  const { op, values } = condition;
  if (op === "exists") return true;
  if (op === "not_equals") return !found.some((one) => values.some((value) => same(one, value)));
  if (op === "contains") {
    return found.some((one) => (typeof one === "string" ? values.some((value) => one.includes(String(value))) : Array.isArray(one) && one.some((each) => values.some((value) => same(each, value)))));
  }
  return found.some((one) => (op === "in" ? values : values.slice(0, 1)).some((value) => same(one, value)));
}

/** Why a delivery is not let through, or null. */
function filtered(rules: Rule[] | null, event: string, body: unknown, headers: Record<string, string>): "event_filtered" | "payload_filtered" | null {
  if (rules === null || rules.length === 0) return null;
  const github = headers["x-github-event"];
  const names = [event, ...(github !== undefined && event.startsWith("github.") ? [github, `github.${github}`] : [])];
  const actions = actionsOf(body);
  const named = rules.filter((rule) => names.includes(rule.event) && (rule.action === undefined || actions.includes(rule.action)));
  if (named.length === 0) return "event_filtered";
  return named.some((rule) => rule.conditions.every((condition) => meets(body, condition))) ? null : "payload_filtered";
}

/** Counts in memory, by address. */
export class Limits {
  private readonly all = new Map<string, number[]>();
  private readonly bad = new Map<string, number[]>();

  private constructor(private readonly now: () => number) {}

  static create(now: () => number): Limits {
    return new Limits(now);
  }

  private recent(map: Map<string, number[]>, address: string): number[] {
    const since = this.now() - MINUTE_MS;
    const held = (map.get(address) ?? []).filter((at) => at > since);
    if (map.size >= ADDRESSES_MAX && !map.has(address)) map.clear();
    map.set(address, held);
    return held;
  }

  /** Counts a request; false once the address has asked or erred too often. */
  admit(address: string): boolean {
    const asked = this.recent(this.all, address);
    if (asked.length >= PER_ADDRESS || this.recent(this.bad, address).length >= BAD_PER_ADDRESS) return false;
    asked.push(this.now());
    return true;
  }

  wrong(address: string): void {
    this.recent(this.bad, address).push(this.now());
  }
}

export interface Answered {
  status: 200 | 401 | 404 | 413 | 429 | 400;
  body: Record<string, unknown>;
  retryAfter?: number;
}

const refusal = (status: Answered["status"], code: string, message: string): Answered => ({ status, body: { error: { code, message } } });
const tooMany = (retryAfter: number): Answered => ({ ...refusal(429, "rate_limited", "too many requests"), retryAfter });

/** At most `HOOK_BYTES` of a body; null for more. */
async function bounded(body: ReadableStream<Uint8Array> | null): Promise<Buffer | null> {
  if (body === null) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.length;
    if (size > HOOK_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

const signed = (secret: string, raw: Buffer, said: string): boolean => {
  const want = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const got = Buffer.from(said);
  return got.length === want.length && timingSafeEqual(got, want);
};

/** How long until the trigger may accept again, in seconds; 0 for now. */
async function full(db: pg.PoolClient, triggerId: string, now: number): Promise<number> {
  const { rows } = await db.query("SELECT at FROM deliveries WHERE trigger_id = $1 AND status <> 'rejected' AND at > $2 ORDER BY at DESC LIMIT $3", [triggerId, now - MINUTE_MS, PER_TRIGGER]);
  return rows.length < PER_TRIGGER ? 0 : Math.max(1, Math.ceil((Number(rows[rows.length - 1].at) + MINUTE_MS - now) / 1_000));
}

interface Delivery {
  body: unknown;
  headers: Record<string, string>;
  key: string | null;
  replayOf: string | null;
  /** Who replays it; else the trigger's maker is who it runs for. */
  by?: string;
}

/** The delivery, its firing and what that starts, in this one write. */
async function deliver(unit: Unit, trigger: pg.QueryResultRow, autopilot: pg.QueryResultRow, sent: Delivery, env: Env): Promise<pg.QueryResultRow> {
  const event = clean(eventName(sent.body, sent.headers)).slice(0, PATH_MAX);
  let code: string | null = null;
  if (!trigger.enabled) code = "trigger_disabled";
  else if (autopilot.status === "paused") code = "autopilot_paused";
  else if (autopilot.status === "archived") code = "autopilot_archived";
  else code = filtered(trigger.filters, event, sent.body, sent.headers);
  let fireId: string | null = null;
  if (code === null) {
    const made = await fire(
      unit,
      autopilot,
      { source: "webhook", triggerId: trigger.id, initiator: sent.by ?? trigger.created_by, byPerson: sent.by !== undefined, plannedAt: null, zone: "UTC", payload: { event, data: cleanJson(sent.body) }, key: null, chain: 1 },
      env,
    );
    fireId = made?.id ?? null;
  }
  const { rows } = await unit.db.query(
    "INSERT INTO deliveries (id, workspace_id, autopilot_id, trigger_id, status, code, event, at, fire_id, replay_of, headers, body, key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *",
    [
      newId("dlv"),
      autopilot.workspace_id,
      autopilot.id,
      trigger.id,
      code === null ? "dispatched" : "ignored",
      code,
      event,
      unit.now(),
      fireId,
      sent.replayOf,
      JSON.stringify(sent.headers),
      // What fired nothing keeps no body.
      code === null ? JSON.stringify(cleanJson(sent.body)) : null,
      sent.key,
    ],
  );
  return rows[0];
}

const autopilotRow = async (db: pg.PoolClient, id: string): Promise<pg.QueryResultRow> => (await db.query("SELECT * FROM autopilots WHERE id = $1", [id])).rows[0] as pg.QueryResultRow;

/** Null where the server's key no longer opens it, so that nothing is accepted. */
function opened(vault: Vault, trigger: pg.QueryResultRow): string | null {
  try {
    return vault.open(trigger.workspace_id, trigger.id, "trigger_secret", trigger.secret) as string;
  } catch {
    // Unopenable says nothing more.
    return null;
  }
}

/** One request to a webhook's address, the checks in the contract's order; the answer goes once the write is in. */
export async function hook(feed: Feed, pool: pg.Pool, limits: Limits, key: string, address: string, request: Request, env: Env, vault: Vault): Promise<Answered> {
  if (!limits.admit(address)) return tooMany(60);
  const found = /^whk_[\w-]{43}$/.test(key) ? (await pool.query("SELECT id, workspace_id FROM triggers WHERE key = $1", [key])).rows[0] : undefined;
  const unknown = (): Answered => {
    limits.wrong(address);
    return refusal(404, "not_found", "not found");
  };
  if (found === undefined) return unknown();
  const raw = await bounded(request.body);
  if (raw === null) return refusal(413, "payload_too_large", "that body is too large");
  let body: unknown;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    // Said below, as for what is JSON and no object.
  }
  if (typeof body !== "object" || body === null) return refusal(400, "bad_request", "the body must be a JSON object or array");
  const headers: Record<string, string> = {};
  for (const one of KEPT_HEADERS) {
    const value = request.headers.get(one);
    if (value !== null) headers[one] = clean(value).slice(0, HEADER_MAX);
  }
  return feed.write(async (unit): Promise<Answered> => {
    await lockWorkspaces(unit.db, [found.workspace_id]);
    const trigger = (await unit.db.query("SELECT * FROM triggers WHERE id = $1 AND key = $2 FOR UPDATE", [found.id, key])).rows[0];
    if (trigger === undefined) return unknown();
    const wait = await full(unit.db, trigger.id, unit.now());
    if (wait > 0) return tooMany(wait);
    const said = request.headers.get("idempotency-key");
    const given = (trigger.source === "github" ? request.headers.get("x-github-delivery") : null) || said || null;
    if (given !== null && given.length > KEY_MAX) return refusal(400, "bad_request", `a delivery key is at most ${KEY_MAX} characters`);
    const deliveryKey = given === null ? null : clean(given);
    const autopilot = await autopilotRow(unit.db, trigger.autopilot_id);
    const signature = request.headers.get("x-hub-signature-256");
    const secret = trigger.secret === null ? null : opened(vault, trigger);
    if (trigger.secret !== null && (signature === null || secret === null || !signed(secret, raw, signature))) {
      limits.wrong(address);
      const code = signature === null ? "missing_signature" : "invalid_signature";
      // Past a minute's worth, a refusal is answered alike and not written down.
      const noted = await unit.db.query("SELECT count(*)::int AS n FROM deliveries WHERE trigger_id = $1 AND status = 'rejected' AND at > $2", [trigger.id, unit.now() - MINUTE_MS]);
      if (noted.rows[0].n >= PER_TRIGGER) return refusal(401, code, "the signature does not fit");
      await unit.db.query("INSERT INTO deliveries (id, workspace_id, autopilot_id, trigger_id, status, code, event, at, headers, key) VALUES ($1, $2, $3, $4, 'rejected', $5, $6, $7, $8, $9)", [
        newId("dlv"),
        autopilot.workspace_id,
        autopilot.id,
        trigger.id,
        // What the owner reads says why; the sender is answered as for any wrong signature.
        secret === null ? "secret_unreadable" : code,
        clean(eventName(body, headers)).slice(0, PATH_MAX),
        unit.now(),
        JSON.stringify(headers),
        deliveryKey,
      ]);
      return refusal(401, code, "the signature does not fit");
    }
    if (deliveryKey !== null) {
      const first = (await unit.db.query("SELECT id, fire_id FROM deliveries WHERE trigger_id = $1 AND key = $2 AND status IN ('dispatched', 'ignored')", [trigger.id, deliveryKey])).rows[0];
      if (first !== undefined) return { status: 200, body: { status: "duplicate", deliveryId: first.id, fireId: first.fire_id } };
    }
    // The signature covers the body alone, so a body taken before is not taken again under another id.
    if (trigger.source === "github" && trigger.secret !== null) {
      const first = (
        await unit.db.query(
          "SELECT d.id, d.fire_id, f.status FROM deliveries d LEFT JOIN firings f ON f.id = d.fire_id WHERE d.trigger_id = $1 AND d.status = 'dispatched' AND d.at > $2 AND d.body::jsonb = $3::jsonb ORDER BY d.at LIMIT 1",
          [trigger.id, unit.now() - SEEN_MS, JSON.stringify(cleanJson(body))],
        )
      ).rows[0];
      if (first !== undefined) return { status: 200, body: { status: first.status === "skipped" ? "skipped" : "accepted", deliveryId: first.id, fireId: first.fire_id } };
    }
    const row = await deliver(unit, trigger, autopilot, { body, headers, key: deliveryKey, replayOf: null }, env);
    if (row.status === "ignored") return { status: 200, body: { status: "ignored", code: row.code, deliveryId: row.id, fireId: null } };
    const firing = (await unit.db.query("SELECT status FROM firings WHERE id = $1", [row.fire_id])).rows[0];
    return { status: 200, body: { status: firing?.status === "skipped" ? "skipped" : "accepted", deliveryId: row.id, fireId: row.fire_id } };
  });
}

export const replay = (feed: Feed, workspaceId: string, actor: Actor, id: string, deliveryId: string, key: string | null, env: Env): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const autopilot = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, autopilot);
    const source = (await unit.db.query("SELECT * FROM deliveries WHERE id = $1 AND autopilot_id = $2", [deliveryId, id])).rows[0];
    if (source === undefined) throw notFound();
    if (source.status === "rejected") throw badRequest("a rejected delivery kept no body");
    if (source.body === null) throw new Refusal(409, "delivery_body_not_kept", "its body is not kept");
    await needStart(unit.db, sight, autopilot.agent_id, autopilot.project_id);
    const trigger = (await unit.db.query("SELECT * FROM triggers WHERE id = $1 FOR UPDATE", [source.trigger_id])).rows[0];
    if (trigger === undefined) throw notFound();
    if (!trigger.enabled) throw badRequest("that trigger is off");
    if (autopilot.status !== "active") throw badRequest("this autopilot is not active");
    if (key !== null && (key.length === 0 || key.length > KEY_MAX)) throw badRequest(`an idempotency key is 1 to ${KEY_MAX} characters`);
    const replayKey = key === null ? null : `replay:${clean(key)}`;
    if (replayKey !== null) {
      const first = (await unit.db.query("SELECT * FROM deliveries WHERE trigger_id = $1 AND key = $2 AND status IN ('dispatched', 'ignored')", [trigger.id, replayKey])).rows[0];
      if (first !== undefined) return deliveryOf(first, false);
    }
    if ((await full(unit.db, trigger.id, unit.now())) > 0) throw new Refusal(429 as never, "rate_limited", "this trigger has accepted too many in a minute");
    const row = await deliver(unit, trigger, autopilot, { body: source.body, headers: source.headers, key: replayKey, replayOf: source.id, by: sight.userId }, env);
    return deliveryOf(row, false);
  });
