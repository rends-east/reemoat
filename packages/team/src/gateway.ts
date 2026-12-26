import type pg from "pg";
import { cutToolResult, scrubbed, TEAM_TOOL_ANSWER_BYTES } from "@reemoat/protocol";
import type { Actor } from "./actor.js";
import { linkState } from "./consent.js";
import { Outside } from "./outside.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import { opened } from "./servers.js";
import type { Vault } from "./secrets.js";

/** A remote server, reached for a run: the machine is never told its address or its headers. */

const METHODS = new Set(["initialize", "ping", "notifications/initialized", "tools/list", "tools/call"]);
const CALL_MS = 60_000;
const SESSIONS_MAX = 5_000;
const AT_ONCE = 16;
/** A shorter value would take ordinary words out of every answer. */
const SECRET_MIN = 4;

type Rpc = Record<string, unknown>;

export interface GatewayAnswer {
  /** Null for a notification. */
  body: Rpc | null;
}

const isRecord = (value: unknown): value is Rpc => typeof value === "object" && value !== null && !Array.isArray(value);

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
  private readonly busy = new Map<string, number>();

  private constructor(
    private readonly pool: pg.Pool,
    private readonly vault: Vault,
    private readonly outside: Outside,
  ) {}

  static create(options: { pool: pg.Pool; vault: Vault; outside: Outside }): Gateway {
    return new Gateway(options.pool, options.vault, options.outside);
  }

  async call(actor: Actor, serverId: string, message: Rpc, signal: AbortSignal): Promise<GatewayAnswer> {
    const run = actor.run;
    if (run === null) throw new Refusal(403, "forbidden", "this is for a run alone");
    const { rows } = await this.pool.query(
      "SELECT s.*, l.enabled, l.accepted, l.accepted_by FROM agent_servers l JOIN servers s ON s.id = l.server_id WHERE l.agent_id = $1 AND l.server_id = $2 AND s.workspace_id = $3 AND s.kind = 'remote'",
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
    const failed = (): GatewayAnswer => {
      const words = "upstream_unavailable: the server did not answer as it should";
      if (method !== "tools/call" || id === undefined) return refused(-32000, words);
      return { body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: words }], isError: true } } };
    };
    const url = opened<string | null>(this.vault, row, "url", null);
    const headers = opened<Record<string, string>>(this.vault, row, "headers", {});
    if (url === null || headers === null) return failed();
    const held = this.busy.get(run.id) ?? 0;
    if (held >= AT_ONCE) return failed();
    this.busy.set(run.id, held + 1);
    try {
      const reply = await this.forward(`${run.id} ${serverId} ${row.content}`, url, headers, { jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(message["params"] === undefined ? {} : { params: message["params"] }) }, signal);
      if (id === undefined) return { body: null };
      if (reply === null) return failed();
      const clean = scrubbed(reply, secretsOf(url, headers));
      const error = clean["error"];
      if (error !== undefined) {
        const words = isRecord(error) && typeof error["message"] === "string" ? error["message"].slice(0, 2_000) : "the server refused";
        if (method !== "tools/call") return refused(-32000, words);
        return { body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: words }], isError: true } } };
      }
      const body = { jsonrpc: "2.0", id, result: method === "tools/call" ? cutToolResult(clean["result"]) : clean["result"] };
      return Buffer.byteLength(JSON.stringify(body)) > TEAM_TOOL_ANSWER_BYTES ? failed() : { body };
    } catch {
      // Its words may name the address: nothing of them is kept or said.
      return failed();
    } finally {
      const left = (this.busy.get(run.id) ?? 1) - 1;
      if (left === 0) this.busy.delete(run.id);
      else this.busy.set(run.id, left);
    }
  }

  private async forward(key: string, url: string, headers: Record<string, string>, message: Rpc, signal: AbortSignal): Promise<Rpc | null> {
    const kept = this.sessions.get(key);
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
        ...(kept?.version == null || message["method"] === "initialize" ? {} : { "mcp-protocol-version": kept.version }),
      },
      body: JSON.stringify(message),
      timeoutMs: CALL_MS,
      maxBytes: TEAM_TOOL_ANSWER_BYTES,
      signal,
      enough: (chunk, head) => {
        if (message["id"] === undefined || !/^text\/event-stream\b/i.test(head["content-type"] ?? "")) return false;
        buffered += decoder.decode(chunk, { stream: true });
        const events = buffered.split(/\r?\n\r?\n/);
        buffered = events.pop() ?? "";
        for (const event of events) found ??= answering(eventData(event), message["id"]);
        return found !== null;
      },
    });
    if (answer.status < 200 || answer.status > 299) {
      if (answer.status === 404) this.sessions.delete(key);
      throw new Error("refused");
    }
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
