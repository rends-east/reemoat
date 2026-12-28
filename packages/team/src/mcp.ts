import { readFileSync } from "node:fs";
import type pg from "pg";
import type { Person } from "./identity.js";
import { logCall } from "./mcpauth.js";
import { listResources, readResource, RESOURCE_TEMPLATES, TOOLS, ToolError, Tools, toolResult, type Inner } from "./mcptools.js";
import { Refusal } from "./refusal.js";

/** The protocol: JSON-RPC over one POST, answered whole. */

const VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
const OTHERWISE = "2025-03-26";
export const BATCH_MAX = 20;

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };

export interface Caller {
  person: Person;
  client: string;
  write: boolean;
  /** The one workspace the address or the consent holds it to; null for any of the person's. */
  workspaceId: string | null;
  /** Held there by a personal key, which names the refusal. */
  bound?: boolean;
  /** What the limit counts by. */
  key: string;
}

export interface Serving {
  inner: Inner;
  pool: pg.Pool;
  now(): number;
  /** Counts messages; the seconds to wait where there is no room. */
  admit(count: number): number | null;
  onWarning(message: string): void;
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const failure = (id: unknown, code: number, message: string): object => ({ jsonrpc: "2.0", id, error: { code, message } });
const json = (value: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export async function answerMcp(raw: string, caller: Caller, serving: Serving): Promise<Response> {
  let sent: unknown;
  try {
    sent = JSON.parse(raw);
  } catch {
    const wait = serving.admit(1);
    return wait === null ? json(failure(null, -32700, "that is not JSON"), 400) : slow(wait);
  }
  const batch = Array.isArray(sent);
  const messages = batch ? (sent as unknown[]) : [sent];
  const wait = serving.admit(Math.max(1, Math.min(messages.length, BATCH_MAX)));
  if (wait !== null) return slow(wait);
  if (messages.length < 1 || messages.length > BATCH_MAX) return json(failure(null, -32600, `a batch is 1 to ${BATCH_MAX} messages`), 400);

  const answers: object[] = [];
  for (const message of messages) {
    if (!object(message) || message["jsonrpc"] !== "2.0" || typeof message["method"] !== "string") {
      answers.push(failure(null, -32600, "that is not a request"));
      continue;
    }
    const id = message["id"];
    const asked = "id" in message;
    try {
      const result = await run(message["method"], message["params"], caller, serving);
      if (asked) answers.push({ jsonrpc: "2.0", id, result });
    } catch (error) {
      const known = error instanceof RpcError;
      if (!known) serving.onWarning(`mcp ${message["method"]}: ${String(error)}`);
      if (asked) answers.push(failure(id, known ? error.code : -32603, known ? error.message : "the request failed"));
    }
  }
  if (answers.length === 0) return new Response(null, { status: 202 });
  return json(batch ? answers : answers[0]);
}

const slow = (seconds: number): Response => json({ error: { code: "rate_limited", message: "too many requests", detail: null } }, 429, { "retry-after": String(seconds) });

async function run(method: string, params: unknown, caller: Caller, serving: Serving): Promise<unknown> {
  if (params !== undefined && !object(params)) throw new RpcError(-32602, "params must be an object");
  const given = params ?? {};
  const tools = Tools.create(serving.inner, caller.workspaceId, caller.person.id, caller.bound === true);
  const log = async (tool: string, write: boolean, outcome: "ok" | "error" | "denied", target: string | null, reason: string | null = null): Promise<void> => {
    await logCall(serving.pool, { userId: caller.person.id, workspaceId: tools.used, client: caller.client, tool, write, outcome, target, reason }, serving.now());
  };
  if (method.startsWith("notifications/")) return {};
  if (method === "initialize") {
    const wanted = given["protocolVersion"];
    return {
      protocolVersion: typeof wanted === "string" && VERSIONS.includes(wanted) ? wanted : OTHERWISE,
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: "reemoat", version },
    };
  }
  if (method === "ping") return {};
  if (method === "tools/list") {
    return {
      tools: TOOLS.filter((tool) => caller.write || !tool.write).map(({ name, description, input, write }) => ({ name, description, inputSchema: input, annotations: { readOnlyHint: !write } })),
    };
  }
  if (method === "resources/templates/list") return { resourceTemplates: RESOURCE_TEMPLATES };
  if (method === "resources/list") return { resources: await listResources(tools) };
  if (method === "resources/read") {
    const uri = given["uri"];
    if (typeof uri !== "string") throw new RpcError(-32602, "uri is required");
    try {
      const read = await readResource(tools, uri);
      await log("resources/read", false, "ok", read.target);
      return { contents: [{ uri, mimeType: "text/markdown", text: read.text }] };
    } catch (error) {
      if (!(error instanceof Refusal) && !(error instanceof ToolError)) throw error;
      await log("resources/read", false, error instanceof Refusal && error.status === 403 ? "denied" : "error", null, error.message);
      throw new RpcError(-32002, "there is no such resource");
    }
  }
  if (method !== "tools/call") throw new RpcError(-32601, "no such method");

  const tool = TOOLS.find((one) => one.name === given["name"]);
  if (tool === undefined) throw new RpcError(-32602, "no such tool");
  const args = given["arguments"] ?? {};
  if (!object(args)) throw new RpcError(-32602, "arguments must be an object");
  try {
    if (tool.write && !caller.write) throw new Refusal(403, "read_only", "this connection only reads");
    const done = await tool.run(tools, tools.checked(tool, args));
    const result = toolResult(done.value);
    await log(tool.name, tool.write, "ok", done.target);
    return result;
  } catch (error) {
    if (!(error instanceof Refusal) && !(error instanceof ToolError)) {
      await log(tool.name, tool.write, "error", null);
      throw error;
    }
    await log(tool.name, tool.write, error instanceof Refusal && error.status === 403 ? "denied" : "error", null, error.message);
    return toolResult({ error: { code: error.code, message: error.message, ...(error.detail === null ? {} : { detail: error.detail }) } }, true);
  }
}
