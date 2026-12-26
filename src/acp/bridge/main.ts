import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";

import * as acp from "@agentclientprotocol/sdk";

import { moreAgent } from "../more.js";
import { DIALOGUE } from "./dialogue.js";
import type { Choice } from "./kind.js";
import { ONE_WAY } from "./oneway.js";
import { Collector, runProcess, TurnError, type Ended, type Spent } from "./run.js";
import { runService } from "./service.js";

/** `node main.ts <kind>`: an ACP agent over stdio for a CLI that has none, one process per session. */

const MODELS_TIMEOUT_MS = 10_000;
const DEFAULT = "default";

const name = process.argv[2] ?? "";
const agent = moreAgent(name);
const kind = ONE_WAY[name] ?? DIALOGUE[name];
const service = agent?.endpointEnv !== undefined;
if (agent === null || (kind === undefined && !service)) {
  process.stderr.write(`no bridge for ${JSON.stringify(name)}\n`);
  process.exit(2);
}

const cli = process.env["HARNESS_BRIDGE_CLI"] ?? agent.command;
const state = process.env["HARNESS_BRIDGE_STATE"] ?? join(tmpdir(), "harness-bridge", name);

interface Held {
  cwd: string;
  mcp: acp.McpServer[];
  model: string;
  effort: string;
}

const sessions = new Map<string, Held>();
const running = new Map<string, AbortController>();
const spent: Spent = { usd: 0 };
let listed: Promise<Choice[]> | null = null;

const file = (sessionId: string): string => join(state, `${sessionId.replace(/[^\w-]/g, "_")}.json`);

/** The CLI's id for a conversation, `null` before its first turn, `undefined` where nothing is kept. */
function held(sessionId: string): string | null | undefined {
  try {
    const read = JSON.parse(readFileSync(file(sessionId), "utf8")) as { cli?: unknown };
    return typeof read.cli === "string" ? read.cli : null;
  } catch {
    return undefined;
  }
}

function keep(sessionId: string, cliSession: string | null): void {
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(file(sessionId), JSON.stringify({ cli: cliSession }), { mode: 0o600 });
}

/** A CLI that will not list its models offers its default only. */
function models(): Promise<Choice[]> {
  const how = kind?.models;
  listed ??=
    how === undefined
      ? Promise.resolve([])
      : new Promise((resolve) => {
          const child = execFile(cli, how.args, { timeout: MODELS_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (error, stdout) => resolve(error === null ? how.parse(stdout) : []));
          child.stdin?.end();
        });
  return listed;
}

async function options(one: Held): Promise<acp.SessionConfigOption[]> {
  const select = (id: string, category: string, label: string, current: string, choices: Choice[]): acp.SessionConfigOption => ({
    id,
    name: label,
    category,
    type: "select",
    currentValue: current,
    options: [{ value: DEFAULT, name: "Default" }, ...choices],
  });
  const found = await models();
  return [
    ...(found.length === 0 ? [] : [select("model", "model", "Model", one.model, found)]),
    ...(kind?.efforts === undefined ? [] : [select("effort", "thought_level", "Effort", one.effort, kind.efforts.map((value) => ({ value, name: value })))]),
  ];
}

async function open(sessionId: string, cwd: string, mcp: acp.McpServer[]): Promise<acp.SessionConfigOption[]> {
  const one: Held = { cwd, mcp: agent!.mcp === "bridge" ? mcp : [], model: DEFAULT, effort: DEFAULT };
  sessions.set(sessionId, one);
  return options(one);
}

function reopen(params: { sessionId: string; cwd: string; mcpServers?: acp.McpServer[] }): Promise<acp.SessionConfigOption[]> {
  if (held(params.sessionId) === undefined) throw new acp.RequestError(-32002, "this conversation is not kept here any more");
  return open(params.sessionId, params.cwd, params.mcpServers ?? []);
}

async function prompt(sessionId: string, blocks: acp.ContentBlock[], client: acp.AgentContext): Promise<acp.PromptResponse> {
  const one = sessions.get(sessionId);
  if (one === undefined) throw new acp.RequestError(-32002, "no such session");
  const text = blocks
    .map((block) => (block.type === "text" ? block.text : block.type === "resource_link" ? block.uri : ""))
    .filter((part) => part.length > 0)
    .join("\n");
  const stop = new AbortController();
  running.set(sessionId, stop);
  let sent: Promise<unknown> = Promise.resolve();
  const out = new Collector((update) => {
    sent = sent.then(() => client.notify(acp.methods.client.session.update, { sessionId, update }));
  }, spent);
  const turn = {
    prompt: text,
    cwd: one.cwd,
    session: held(sessionId) ?? null,
    fresh: randomUUID(),
    model: one.model === DEFAULT ? null : one.model,
    effort: one.effort === DEFAULT ? null : one.effort,
    mcp: one.mcp,
  };
  const settle = async (ended: Ended): Promise<void> => {
    if (ended.gone) rmSync(file(sessionId), { force: true });
    else if (ended.session !== null) keep(sessionId, ended.session);
    await sent;
  };
  try {
    const ended = service
      ? await runService({ endpoint: process.env["HARNESS_BRIDGE_ENDPOINT"] ?? "", token: process.env["HARNESS_BRIDGE_TOKEN"], turn, out, signal: stop.signal })
      : await runProcess({ command: cli, kind: kind!, base: agent!.args, turn, out, signal: stop.signal, log: (line) => void process.stderr.write(line) });
    await settle(ended);
    return answer(ended);
  } catch (error) {
    if (error instanceof TurnError) await settle(error.ended);
    throw new acp.RequestError(-32603, `${agent!.name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    running.delete(sessionId);
  }
}

function answer(ended: Ended): acp.PromptResponse {
  const rows = Object.entries(ended.usage);
  if (rows.length === 0) return { stopReason: ended.stopReason };
  const sum = (field: "input" | "output" | "cacheRead" | "cacheWrite"): number => rows.reduce((all, [, row]) => all + row[field], 0);
  const usage = { inputTokens: sum("input"), outputTokens: sum("output"), cachedReadTokens: sum("cacheRead"), cachedWriteTokens: sum("cacheWrite") };
  const model_usage = rows.map(([model, row]) => ({ model, token_count: { inputTokens: row.input, outputTokens: row.output, cachedInputTokens: row.cacheRead, cachedWriteTokens: row.cacheWrite } }));
  return {
    stopReason: ended.stopReason,
    usage: { ...usage, totalTokens: usage.inputTokens + usage.outputTokens + usage.cachedReadTokens + usage.cachedWriteTokens },
    _meta: { quota: { model_usage } },
  };
}

const leave = (): void => process.exit(0);
process.on("SIGTERM", leave);
process.on("SIGINT", leave);
process.on("SIGHUP", leave);
process.stdin.on("end", leave);

acp
  .agent()
  .onRequest(acp.methods.agent.initialize, () => ({
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {} }, mcpCapabilities: { http: agent.mcp === "bridge", sse: false } },
    authMethods: [],
  }))
  .onRequest(acp.methods.agent.session.new, async (ctx) => {
    const sessionId = randomUUID();
    keep(sessionId, null);
    return { sessionId, configOptions: await open(sessionId, ctx.params.cwd, ctx.params.mcpServers ?? []) };
  })
  .onRequest(acp.methods.agent.session.resume, async (ctx) => ({ configOptions: await reopen(ctx.params) }))
  .onRequest(acp.methods.agent.session.load, async (ctx) => ({ configOptions: await reopen(ctx.params) }))
  .onRequest(acp.methods.agent.session.setConfigOption, async (ctx) => {
    const one = sessions.get(ctx.params.sessionId);
    if (one === undefined) throw new acp.RequestError(-32002, "no such session");
    const { configId } = ctx.params;
    const value = String(ctx.params.value);
    if (configId === "model") one.model = value;
    else if (configId === "effort") one.effort = value;
    return { configOptions: await options(one) };
  })
  .onRequest(acp.methods.agent.session.close, () => ({}))
  .onRequest(acp.methods.agent.session.prompt, (ctx) => prompt(ctx.params.sessionId, ctx.params.prompt, ctx.client))
  .onNotification(acp.methods.agent.session.cancel, (ctx) => running.get(ctx.params.sessionId)?.abort())
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
