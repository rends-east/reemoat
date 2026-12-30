import type pg from "pg";
import { cutToolResult, scrubbed, TEAM_TOOL_ANSWER_BYTES } from "@reemoat/protocol";
import type { Apps } from "./accounts.js";
import type { Actor } from "./actor.js";
import { classOf, hinted, type AppClass } from "./appclass.js";
import { RUN_PROJECT, usableAccount } from "./connects.js";
import { linkState } from "./consent.js";
import { transaction } from "./db.js";
import { mayStart } from "./dispatch.js";
import { Outside } from "./outside.js";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import { opened } from "./servers.js";
import type { Vault } from "./secrets.js";

/** A remote server or an app, reached for a run: the machine is never told its address, its headers or a token. */

const METHODS = new Set(["initialize", "ping", "notifications/initialized", "tools/list", "tools/call"]);
const CALL_MS = 60_000;
const SESSIONS_MAX = 5_000;
const LIST_PAGES = 5;
const TOOLS_KNOWN = 2_000;
const AT_ONCE = 16;
/** A shorter value would take ordinary words out of every answer. */
const SECRET_MIN = 4;
const PER_MINUTE = 30;
const MINUTE_MS = 60_000;
const TOOL_CHARS = 100;
const PROTOCOL = "2025-06-18";

type Rpc = Record<string, unknown>;

export interface GatewayAnswer {
  /** Null for a notification. */
  body: Rpc | null;
}

const isRecord = (value: unknown): value is Rpc => typeof value === "object" && value !== null && !Array.isArray(value);

class Refused extends Error {
  constructor(readonly status: number) {
    super("refused");
  }
}

interface Reach {
  url: string;
  headers: Record<string, string>;
  /** What else is taken out of whatever comes back. */
  secrets: string[];
  key: string;
}

/** What a link to an app lets this run do. */
interface App {
  accountId: string | null;
  personal: boolean;
  level: string;
  rules: Record<string, string>;
  missing: string;
}

const allows = (app: App, kind: AppClass): boolean => (app.level !== "read" || kind === "read") && app.rules[kind] !== "block";

function secretsOf(url: string, headers: Record<string, string>): string[] {
  const read = new URL(url);
  const values = [url, read.search.slice(1), ...read.searchParams.values(), ...read.search.slice(1).split("&").map((pair) => pair.slice(pair.indexOf("=") + 1))];
  for (const held of Object.values(headers)) values.push(held, held.replace(/^(bearer|token|basic)\s+/i, ""));
  return [...new Set(values.filter((value) => value.length >= SECRET_MIN))].sort((a, b) => b.length - a.length);
}

/** The message answering `id`, out of a JSON body or an event stream. */
function answering(text: string, id: unknown): Rpc | null {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    // Not JSON: an event that is none of ours.
    return null;
  }
  const found = (Array.isArray(read) ? read : [read]).find((one) => isRecord(one) && one["id"] === id && ("result" in one || "error" in one));
  return (found as Rpc | undefined) ?? null;
}

const eventData = (event: string): string =>
  event
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(line.startsWith("data: ") ? 6 : 5))
    .join("\n");

export class Gateway {
  private readonly sessions = new Map<string, { session: string | null; version: string | null }>();
  /** Sessions being opened again, so that several calls at once open one. */
  private readonly opening = new Map<string, Promise<void>>();
  private readonly busy = new Map<string, number>();
  /** What each tool of an account's app last said of itself. */
  private readonly hints = new Map<string, Map<string, unknown>>();
  /** When each account's calls of the last minute were. */
  private readonly recent = new Map<string, number[]>();

  private constructor(
    private readonly pool: pg.Pool,
    private readonly vault: Vault,
    private readonly outside: Outside,
    private readonly apps: Apps,
    private readonly now: () => number,
  ) {}

  static create(options: { pool: pg.Pool; vault: Vault; outside: Outside; apps: Apps; now: () => number }): Gateway {
    return new Gateway(options.pool, options.vault, options.outside, options.apps, options.now);
  }

  async call(actor: Actor, serverId: string, message: Rpc, signal: AbortSignal): Promise<GatewayAnswer> {
    const run = actor.run;
    if (run === null) throw new Refusal(403, "forbidden", "this is for a run alone");
    const { rows } = await this.pool.query(
      "SELECT s.*, l.enabled, l.accepted, l.accepted_by, l.scope, l.level FROM agent_servers l JOIN servers s ON s.id = l.server_id WHERE l.agent_id = $1 AND l.server_id = $2 AND s.workspace_id = $3 AND s.kind IN ('remote', 'app')",
      [run.agentId, serverId, run.workspaceId],
    );
    const row = rows[0];
    if (row === undefined || linkState(row, run.ownerId) !== "active") throw notFound();
    const method = message["method"];
    const id = message["id"];
    if (typeof method !== "string") throw badRequest("one JSON-RPC message, with a method");
    if (id !== undefined && typeof id !== "string" && typeof id !== "number") throw badRequest("a JSON-RPC id is a string or a number");
    const refused = (code: number, words: string): GatewayAnswer => ({ body: id === undefined ? null : { jsonrpc: "2.0", id, error: { code, message: words } } });
    if (!METHODS.has(method)) return refused(-32601, "method not found");
    const told = (words: string): GatewayAnswer => {
      if (method !== "tools/call" || id === undefined) return refused(-32000, words);
      return { body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: words }], isError: true } } };
    };
    const failed = (): GatewayAnswer => told("upstream_unavailable: the server did not answer as it should");
    const app = row.kind === "app" ? await this.appOf(actor, row) : null;
    const params = message["params"];
    const tool = method === "tools/call" && isRecord(params) && typeof params["name"] === "string" ? params["name"] : null;
    let kind: AppClass = classOf(tool ?? "", isRecord(params) ? params["arguments"] : undefined);
    const note = (outcome: "ok" | "error" | "blocked" | "rate_limited"): Promise<unknown> =>
      app === null || method !== "tools/call"
        ? Promise.resolve()
        : this.pool.query(
            "INSERT INTO app_calls (workspace_id, account_id, run_id, task_id, agent_id, server, tool, class, outcome, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
            [run.workspaceId, app.accountId, run.id, run.taskId, run.agentId, row.name, clean(tool ?? "").slice(0, TOOL_CHARS), kind, outcome, this.now()],
          );
    if (app !== null) {
      if (app.accountId === null) {
        if (id === undefined) return { body: null };
        const said = (result: Rpc): GatewayAnswer => ({ body: { jsonrpc: "2.0", id, result } });
        if (method === "initialize") {
          const asked = isRecord(params) && typeof params["protocolVersion"] === "string" ? params["protocolVersion"] : PROTOCOL;
          return said({ protocolVersion: asked, capabilities: { tools: {} }, serverInfo: { name: row.name, version: "0" }, instructions: app.missing });
        }
        if (method === "ping") return said({});
        if (method === "tools/list") return said({ tools: [] });
        await note("error");
        return told(app.missing);
      }
      if (method === "tools/call") {
        if (tool === null) return refused(-32602, "a tool call names its tool");
        if (!allows(app, kind)) {
          await note("blocked");
          return told(`blocked: this agent may not ${kind} through this account`);
        }
        if (!this.counted(app.accountId)) {
          await note("rate_limited");
          return told("rate_limited: too many calls through this account; wait a minute");
        }
      }
    }
    const url = opened<string | null>(this.vault, row, "url", null);
    const headers = app === null ? opened<Record<string, string>>(this.vault, row, "headers", {}) : {};
    if (url === null || headers === null) return failed();
    const held = this.busy.get(run.id) ?? 0;
    if (held >= AT_ONCE) return failed();
    this.busy.set(run.id, held + 1);
    try {
      const sent = { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params === undefined ? {} : { params }) };
      let reach: Reach = { url, headers, secrets: [], key: `${run.id} ${serverId} ${row.content}` };
      let reply: Rpc | null;
      if (app === null) reply = await this.forward(reach, sent, signal);
      else {
        const signed = async (refusedToken?: string): Promise<{ access: string; reach: Reach } | null> => {
          const token = await this.apps.token(app.accountId!, refusedToken);
          return token === null
            ? null
            : { access: token.access, reach: { url, headers: { authorization: `Bearer ${token.access}` }, secrets: [...token.secrets, ...reach.secrets], key: `${run.id} ${serverId} ${row.content} ${app.accountId}` } };
        };
        let now = await signed();
        if (now === null) {
          await note("error");
          return told(app.missing);
        }
        if (app.personal) await this.pool.query("UPDATE runs SET personal = true WHERE id = $1 AND NOT personal", [run.id]);
        reach = now.reach;
        /** Undefined where the account can no longer be signed in with. */
        const over = async (message: Rpc): Promise<Rpc | null | undefined> => {
          try {
            return await this.forward(reach, message, signal);
          } catch (error) {
            if (!(error instanceof Refused) || error.status !== 401) throw error;
            now = await signed(now!.access);
            if (now === null) return undefined;
            reach = now.reach;
            try {
              return await this.forward(reach, message, signal);
            } catch (again) {
              if (again instanceof Refused && again.status === 401) await this.apps.expire(app.accountId!);
              throw again;
            }
          }
        };
        const missing = async (): Promise<GatewayAnswer> => {
          await note("error");
          return told(app.missing);
        };
        const listed = `${serverId} ${app.accountId}`;
        if (method === "tools/call" && tool !== null && kind === "read") {
          // Asked only where the answer decides: the app's list is read once, then remembered.
          if (!allows(app, "write") && this.hints.get(listed)?.has(tool) !== true) {
            let cursor: unknown;
            for (let page = 0; page < LIST_PAGES; page += 1) {
              const read = await over({ jsonrpc: "2.0", id: `hints-${page}`, method: "tools/list", params: cursor === undefined ? {} : { cursor } });
              if (read === undefined) return missing();
              const result = read?.["result"];
              this.learn(listed, result);
              cursor = isRecord(result) ? result["nextCursor"] : undefined;
              if (typeof cursor !== "string" || this.hints.get(listed)?.has(tool) === true) break;
            }
          }
          kind = hinted(kind, this.hints.get(listed)?.get(tool));
          if (!allows(app, kind)) {
            await note("blocked");
            return told(`blocked: this agent may not ${kind} through this account`);
          }
        }
        const said = await over(sent);
        if (said === undefined) return missing();
        reply = said;
      }
      if (id === undefined) return { body: null };
      if (reply === null) {
        await note("error");
        return failed();
      }
      const shown = scrubbed(reply, [...new Set([...secretsOf(url, reach.headers), ...reach.secrets])].sort((a, b) => b.length - a.length));
      const error = shown["error"];
      if (error !== undefined) {
        await note("error");
        const words = isRecord(error) && typeof error["message"] === "string" ? error["message"].slice(0, 2_000) : "the server refused";
        return told(words);
      }
      let result = method === "tools/call" ? cutToolResult(shown["result"]) : shown["result"];
      if (app !== null && method === "tools/list" && isRecord(result) && Array.isArray(result["tools"])) {
        this.learn(`${serverId} ${app.accountId}`, result);
        result = { ...result, tools: result["tools"].filter((one) => isRecord(one) && typeof one["name"] === "string" && allows(app, hinted(classOf(one["name"]), one["annotations"]))) };
      }
      const body = { jsonrpc: "2.0", id, result };
      const large = Buffer.byteLength(JSON.stringify(body)) > TEAM_TOOL_ANSWER_BYTES;
      await note(large || (isRecord(result) && result["isError"] === true) ? "error" : "ok");
      return large ? failed() : { body };
    } catch {
      // Its words may name the address: nothing of them is kept or said.
      await note("error");
      return failed();
    } finally {
      const left = (this.busy.get(run.id) ?? 1) - 1;
      if (left === 0) this.busy.delete(run.id);
      else this.busy.set(run.id, left);
    }
  }

  private learn(listed: string, result: unknown): void {
    if (!isRecord(result) || !Array.isArray(result["tools"])) return;
    const known = this.hints.get(listed) ?? new Map<string, unknown>();
    for (const one of result["tools"]) if (isRecord(one) && typeof one["name"] === "string" && known.size < TOOLS_KNOWN) known.set(one["name"], one["annotations"]);
    if (!this.hints.has(listed) && this.hints.size >= SESSIONS_MAX) this.hints.delete(this.hints.keys().next().value!);
    this.hints.set(listed, known);
  }

  /** Who the run acts for must still be able to start the agent; then whose account the link names, if it may be used. */
  private async appOf(actor: Actor, row: pg.QueryResultRow): Promise<App> {
    const run = actor.run!;
    this.apps.requireKey();
    const scope = (row.scope as string | null) ?? "personal";
    let open = false;
    const account = await transaction(this.pool, async (db) => {
      const project = (await db.query(RUN_PROJECT, [run.id])).rows[0]?.project_id ?? null;
      if ("reason" in (await mayStart(db, run.workspaceId, run.agentId, actor.userId, project))) {
        throw new Refusal(401, "invocation_not_allowed", "whoever this run is for may no longer start the agent");
      }
      // What a personal account shows would be read by everyone in the group the answer goes to.
      open = scope === "personal" && (await db.query("SELECT 1 FROM runs r JOIN bot_turns t ON t.message_id = r.message_id WHERE r.id = $1 AND t.grp", [run.id])).rowCount !== 0;
      if (open) return null;
      return usableAccount(db, { serverId: row.id, scope, initiator: actor.userId, agentId: run.agentId, ownerId: run.ownerId });
    });
    return {
      accountId: account?.id ?? null,
      personal: scope === "personal",
      level: (row.level as string | null) ?? "write",
      rules: account?.rules ?? {},
      missing: open ? `blocked: the app "${row.name}" is used by a personal account, and this conversation is a group's. Say that it can be asked for in a private chat.` : `not_connected: the app "${row.name}" is not connected. Ask for it with team_connect_request, serverId ${row.id}, then end your turn.`,
    };
  }

  /** Counts a call against the account's minute; false when it is full. */
  private counted(accountId: string): boolean {
    const now = this.now();
    const times = (this.recent.get(accountId) ?? []).filter((at) => at > now - MINUTE_MS);
    const room = times.length < PER_MINUTE;
    if (room) times.push(now);
    this.recent.set(accountId, times);
    return room;
  }

  /** The run's agent never hears of a session, so one that is gone is opened again here and the message sent once more. */
  private async forward(reach: Reach, message: Rpc, signal: AbortSignal): Promise<Rpc | null> {
    const { key } = reach;
    const kept = this.sessions.get(key);
    try {
      return await this.send(reach, message, signal);
    } catch (error) {
      // 404 is a session the server ended, 400 one it was not told: either way the message was not taken.
      const lost = error instanceof Refused && (kept === undefined ? error.status === 400 : kept.session !== null && error.status === 404);
      if (!lost || message["method"] === "initialize") throw error;
    }
    if (this.sessions.get(key) === kept) {
      this.sessions.delete(key);
      let opening = this.opening.get(key);
      if (opening === undefined) this.opening.set(key, (opening = this.reopen(reach).finally(() => this.opening.delete(key))));
      await opening;
    } else await this.opening.get(key);
    return this.send(reach, message, signal);
  }

  private async reopen(reach: Reach): Promise<void> {
    const params = { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "reemoat", version: "0" } };
    await this.send(reach, { jsonrpc: "2.0", id: "reopen", method: "initialize", params });
    await this.send(reach, { jsonrpc: "2.0", method: "notifications/initialized" });
  }

  private async send(reach: Reach, message: Rpc, signal?: AbortSignal): Promise<Rpc | null> {
    const { key, url, headers } = reach;
    // An `initialize` begins a session and names none.
    const kept = message["method"] === "initialize" ? undefined : this.sessions.get(key);
    let buffered = "";
    let found: Rpc | null = null;
    const decoder = new TextDecoder();
    const answer = await this.outside.send(url, {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(kept?.session == null ? {} : { "mcp-session-id": kept.session }),
        ...(kept?.version == null ? {} : { "mcp-protocol-version": kept.version }),
      },
      body: JSON.stringify(message),
      timeoutMs: CALL_MS,
      maxBytes: TEAM_TOOL_ANSWER_BYTES,
      ...(signal === undefined ? {} : { signal }),
      enough: (chunk, head) => {
        if (message["id"] === undefined || !/^text\/event-stream\b/i.test(head["content-type"] ?? "")) return false;
        buffered += decoder.decode(chunk, { stream: true });
        const events = buffered.split(/\r?\n\r?\n/);
        buffered = events.pop() ?? "";
        for (const event of events) found ??= answering(eventData(event), message["id"]);
        return found !== null;
      },
    });
    if (answer.status < 200 || answer.status > 299) throw new Refused(answer.status);
    if (message["id"] === undefined) return null;
    const reply = found ?? (/^text\/event-stream\b/i.test(answer.headers["content-type"] ?? "") ? answering(eventData(buffered), message["id"]) : answering(answer.body.toString("utf8"), message["id"]));
    if (message["method"] === "initialize" && reply !== null) {
      const session = answer.headers["mcp-session-id"];
      const result = reply["result"];
      const version = isRecord(result) ? result["protocolVersion"] : null;
      if (this.sessions.size >= SESSIONS_MAX) this.sessions.delete(this.sessions.keys().next().value!);
      this.sessions.set(key, {
        session: typeof session === "string" && /^[\x21-\x7e]{1,512}$/.test(session) ? session : null,
        version: typeof version === "string" && /^[\w.-]{1,40}$/.test(version) ? version : null,
      });
    }
    return reply;
  }
}
