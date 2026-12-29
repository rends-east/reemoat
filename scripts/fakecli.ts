import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";

import * as acp from "@agentclientprotocol/sdk";

const cancels = new Map<string, () => void>();
const folders = new Map<string, string>();
const servers = new Map<string, acp.McpServer[]>();

/** One MCP request to the server the session was given, as an agent's own client makes it. */
async function rpc(sessionId: string, method: string, params: Record<string, unknown> = {}): Promise<unknown> {
  const server = servers.get(sessionId)?.find((one) => "url" in one && one.name === "reemoat");
  if (server === undefined || !("url" in server)) return { error: "no reemoat server" };
  const headers = Object.fromEntries(server.headers.map((one) => [one.name, one.value.replace(/\$\{(\w+)\}/g, (_, name: string) => process.env[name] ?? "")]));
  const answer = await fetch(server.url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!answer.ok) return { status: answer.status };
  const read = (await answer.json()) as { result?: unknown; error?: unknown };
  return read.result ?? { error: read.error };
}
let stubborn = false;

const chosen: Record<string, string> = { model: "fake-default", effort: "medium" };
const option = (id: string, category: string, values: string[]): acp.SessionConfigOption => ({
  id,
  name: id,
  category,
  type: "select",
  currentValue: chosen[id] ?? "",
  options: values.map((value) => ({ value, name: value })),
});
const configOptions = (): acp.SessionConfigOption[] => [option("model", "model", ["fake-default", "fake-large"]), option("effort", "thought_level", ["low", "medium", "high"])];

const git = (dir: string, ...args: string[]): unknown => execFileSync("git", ["-c", "user.name=fake", "-c", "user.email=fake@example.com", ...args], { cwd: dir, stdio: "ignore" });

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Exits only after what was said has left the pipe. */
function leave(code: number): Promise<never> {
  setTimeout(() => process.stdout.write("", () => process.exit(code)), 50);
  return new Promise<never>(() => {});
}

async function turn(sessionId: string, prompt: string, client: acp.AgentContext): Promise<acp.PromptResponse> {
  const say = (text: string): Promise<void> =>
    client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } });
  let cancelled = false;
  const stopped = new Promise<void>((resolve) => {
    cancels.set(sessionId, () => {
      cancelled = true;
      resolve();
    });
  });
  const dir = folders.get(sessionId) ?? process.cwd();
  const back = /git checkout -B ([^`]+)`/.exec(prompt)?.[1];
  if (back !== undefined) {
    git(dir, "merge", "--no-edit", back);
    git(dir, "checkout", "-B", back);
    await say("put back");
    return { stopReason: "end_turn" };
  }
  const [, word, argument = ""] = /fake:(\w+)(?::(\S+))?/.exec(prompt) ?? [];
  switch (word) {
    case "spend":
      // A turn's tokens as an adapter names them, in the answer and by model.
      await say("spent");
      return {
        stopReason: "end_turn",
        usage: { totalTokens: 36, inputTokens: 20, cachedReadTokens: 6, outputTokens: 10 },
        _meta: { quota: { model_usage: [{ model: "fake-large", token_count: { inputTokens: 20, cachedInputTokens: 6, outputTokens: 10 } }] } },
      };
    case "steps":
      return { stopReason: "max_turn_requests" };
    case "rejected":
      throw acp.RequestError.internalError({ errorKind: argument }, "the provider refused the request");
    case "env":
      await say(process.env[argument] ?? "");
      break;
    case "sh": {
      // fake:sh:<a command as base64>: run by the agent's own shell, with its environment and in its folder.
      const ran = spawnSync("sh", ["-c", Buffer.from(argument, "base64").toString("utf8")], { cwd: dir, encoding: "utf8" });
      await say(`${ran.stdout}${ran.stderr}` || "nothing");
      break;
    }
    case "args":
      await say(JSON.stringify(process.argv.slice(2)));
      break;
    case "model":
      await say(JSON.stringify(chosen));
      break;
    case "drop": {
      // fake:drop:<NAME>: the variable's value said in two halves, and as a tool's input and output.
      const value = process.env[argument] ?? "";
      await say(value.slice(0, value.length / 2));
      await say(value.slice(value.length / 2));
      await client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: "tool_call", toolCallId: "t1", title: "read_thing", kind: "other", status: "pending", rawInput: { said: value } } });
      await client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ type: "content", content: { type: "text", text: `got ${value}` } }] } });
      break;
    }
    case "environment":
      await say(JSON.stringify(process.env));
      break;
    case "tool": {
      // fake:tool:<name>:<arguments as base64 JSON>, or fake:tool:list
      const [name = "", encoded = ""] = argument.split(":");
      const args: unknown = JSON.parse(Buffer.from(encoded, "base64").toString("utf8") || "{}");
      const got = name === "list" ? await rpc(sessionId, "tools/list") : await rpc(sessionId, "tools/call", { name, arguments: args });
      await say(JSON.stringify(got));
      break;
    }
    case "crash":
    case "vanish":
      await say("partial");
      return leave(word === "crash" ? 1 : 0);
    case "tooling":
      await client.notify(acp.methods.client.session.update, { sessionId, update: { sessionUpdate: "tool_call", toolCallId: "long", title: "build", kind: "execute", status: "in_progress" } });
      await stopped;
      break;
    case "deaf":
      await say("WORKING");
      await stopped;
      return { stopReason: "cancelled" };
    case "silent":
      await stopped;
      return { stopReason: "cancelled" };
    case "hold":
      await say(dir);
      while (!existsSync(argument) && !cancelled) await pause(20);
      break;
    case "where":
      await say(dir);
      break;
    case "write":
    case "writecrash":
    case "writehold":
      writeFileSync(join(dir, argument), "from the agent\n");
      await say("written");
      if (word === "writecrash") return leave(1);
      if (word === "writehold") await stopped;
      break;
    case "stray":
      git(dir, "checkout", "--detach");
      writeFileSync(join(dir, argument), "from the agent\n");
      git(dir, "add", "-A");
      git(dir, "commit", "-m", "strayed");
      break;
    case "stubborn": {
      stubborn = true;
      process.on("SIGTERM", () => {});
      process.on("SIGINT", () => {});
      const child = spawn("sleep", ["600"], { stdio: "ignore" });
      writeFileSync(argument, `${process.pid}\n${child.pid}\n`);
      return new Promise<never>(() => {});
    }
    case "drip":
      for (let i = 1; i <= Number(argument) && !cancelled; i += 1) {
        await say(`${i} `);
        await pause(20);
      }
      break;
    default:
      await say(`heard: ${prompt}`);
  }
  return { stopReason: cancelled ? "cancelled" : "end_turn" };
}

process.stdin.on("end", () => {
  if (!stubborn) process.exit(0);
});

acp
  .agent()
  .onRequest(acp.methods.agent.initialize, () => ({
    ...(process.env["FAKECLI_STEERS"] === "1" ? { _meta: { steering: { supported: true } } } : {}),
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { sessionCapabilities: { resume: {}, close: {} }, mcpCapabilities: { http: true } },
    authMethods: [],
  }))
  .onRequest(acp.methods.agent.session.new, (ctx) => {
    const sessionId = `fake_${randomBytes(8).toString("hex")}`;
    folders.set(sessionId, ctx.params.cwd);
    servers.set(sessionId, ctx.params.mcpServers ?? []);
    return { sessionId, configOptions: configOptions() };
  })
  .onRequest(acp.methods.agent.session.resume, (ctx) => {
    folders.set(ctx.params.sessionId, ctx.params.cwd);
    servers.set(ctx.params.sessionId, ctx.params.mcpServers ?? []);
    return { configOptions: configOptions() };
  })
  .onRequest(acp.methods.agent.session.setConfigOption, (ctx) => {
    chosen[ctx.params.configId] = String(ctx.params.value);
    return { configOptions: configOptions() };
  })
  .onRequest(acp.methods.agent.session.close, () => ({}))
  .onRequest(
    "_session/steering",
    (params) => params as { sessionId: string; prompt: { type: string; text?: string }[] },
    async (ctx) => {
      const text = ctx.params.prompt.map((block) => block.text ?? "").join("");
      await ctx.client.notify(acp.methods.client.session.update, { sessionId: ctx.params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `HEARD ${text}` } } });
      return { outcome: "injected" };
    },
  )
  .onRequest(acp.methods.agent.session.prompt, (ctx) =>
    turn(ctx.params.sessionId, ctx.params.prompt.map((block) => (block.type === "text" ? block.text : "")).join(""), ctx.client),
  )
  .onNotification(acp.methods.agent.session.cancel, (ctx) => cancels.get(ctx.params.sessionId)?.())
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
