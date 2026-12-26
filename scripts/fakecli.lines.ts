import { appendFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";

import * as acp from "@agentclientprotocol/sdk";

/**
 * Stand-ins for the CLIs of src/acp/more.ts, one script per family, run as `<id> <the daemon's arguments>`.
 * The prompt picks the story: `fake:cut`, `fake:refuse`, `fake:empty`, `fake:hang`, else a whole turn.
 */

const [id = "", ...args] = process.argv.slice(2);
const after = (name: string): string | null => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? null) : null);
const out = (value: unknown): void => void process.stdout.write(`${JSON.stringify(value)}\n`);
const record = (text: string): void => {
  if (process.env["FAKE_LOG"] !== undefined) appendFileSync(process.env["FAKE_LOG"], `${text}\n`);
};

type Story = "whole" | "cut" | "refuse" | "empty" | "hang";
const storyOf = (prompt: string): Story => (/fake:(cut|refuse|empty|hang)/.exec(prompt)?.[1] as Story | undefined) ?? "whole";
const REFUSAL = "your plan does not include this model";

/** What the story says, in a family's own events. */
interface Family {
  begin(): void;
  text(text: string): void;
  thought(text: string): void;
  tool(callId: string, name: string, input: unknown, output: string): void;
  end(): void;
  refuse(): void;
}

function play(family: Family, story: Story, said: string): void {
  family.begin();
  if (story === "refuse") return family.refuse();
  if (story === "empty") return family.end();
  family.thought("let me look");
  family.text("looking. ");
  if (story === "hang") {
    record(`pid ${process.pid}`);
    setInterval(() => {}, 1000);
    return;
  }
  family.tool("t1", "bash", { command: "ls" }, "a.txt");
  family.text(said);
  if (story !== "cut") family.end();
}

const summary = (resumed: string | null, tools: number): string => `resumed=${resumed ?? "none"} tools=${tools}`;

const message: Family = {
  begin: () => out({ type: "system", subtype: "init", session_id: "cli-1" }),
  text: (text) => out({ type: "assistant", message: { content: [{ type: "text", text }] } }),
  thought: (thinking) => out({ type: "assistant", message: { content: [{ type: "thinking", thinking }] } }),
  tool: (callId, name, input, output) => {
    out({ type: "assistant", message: { content: [{ type: "tool_use", id: callId, name, input }] } });
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: callId, content: output }] } });
  },
  end: () => out({ type: "result", subtype: "success", usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3 } }),
  refuse: () => out({ type: "result", subtype: "error", is_error: true, result: REFUSAL }),
};

const step: Family = {
  begin: () => out({ type: "step_start", sessionID: "cli-1", part: {} }),
  text: (text) => out({ type: "text", sessionID: "cli-1", part: { text } }),
  thought: (text) => out({ type: "reasoning", part: { text } }),
  tool: (callID, tool, input, output) => {
    out({ type: "tool_use", part: { callID, tool, state: { status: "completed", input, output } } });
    out({ type: "step_finish", part: { reason: "tool-calls", tokens: { input: 4, output: 2 } } });
    out({ type: "step_start", part: {} });
  },
  end: () => out({ type: "step_finish", part: { reason: "stop", tokens: { input: 6, output: 3, cache: { read: 3 } } } }),
  refuse: () => out({ type: "error", error: { name: "APIError", data: { message: REFUSAL } } }),
};

const assistant = (stopReason: string, errorMessage?: string): unknown => ({ type: "message_end", message: { role: "assistant", model: "m1", stopReason, errorMessage, usage: { input: 10, output: 5, cacheRead: 3 } } });

const pi: Family = {
  begin: () => {
    out({ type: "session", id: "cli-1" });
    out({ type: "agent_start" });
  },
  text: (delta) => out({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta } }),
  thought: (delta) => out({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta } }),
  tool: (toolCallId, toolName, input, output) => {
    out({ type: "tool_execution_start", toolCallId, toolName, args: input });
    out({ type: "tool_execution_end", toolCallId, result: { content: [{ type: "text", text: output }] }, isError: false });
  },
  end: () => {
    out(assistant("stop"));
    out({ type: "agent_end", willRetry: false });
  },
  refuse: () => {
    out(assistant("error", REFUSAL));
    out({ type: "agent_end", willRetry: false });
  },
};

function openclaw(): Family {
  const payloads: { text: string }[] = [];
  const whole = (meta: object): void => void process.stdout.write(JSON.stringify({ payloads, meta }, null, 2));
  return {
    begin: () => {},
    text: (text) => void payloads.push({ text }),
    thought: () => {},
    tool: () => {},
    end: () => whole({ agentMeta: { model: "m1", usage: { input: 10, output: 5, cacheRead: 3 } } }),
    refuse: () => whole({ error: { message: REFUSAL } }),
  };
}

const antigravity: Family = {
  begin: () => out({ event: "init", init: { conversation_id: "cli-1" } }),
  text: (text) => out({ event: "step_update", step_update: { text } }),
  thought: (thinking) => out({ event: "step_update", step_update: { thinking } }),
  tool: (callId, name, input, output) => out({ event: "step_update", step_update: { tool_call: { id: callId, name, args: input, output } } }),
  end: () => out({ event: "result", result: { status: "SUCCESS", conversation_id: "cli-1", usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 3 } } }),
  refuse: () => out({ event: "result", result: { status: "ERROR", error: REFUSAL } }),
};

/** Each dialogue reads lines and, once it has its prompt, plays. */
function listen(on: (line: Record<string, any>) => void): void {
  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (data: string) => {
    buffer += data;
    for (let cut = buffer.indexOf("\n"); cut >= 0; cut = buffer.indexOf("\n")) {
      const line = JSON.parse(buffer.slice(0, cut)) as Record<string, any>;
      buffer = buffer.slice(cut + 1);
      on(line);
    }
  });
}

/** A process whose events are over leaves; a dialogue leaves when its input closes. */
function leaveAfter(): void {
  process.stdin.on("end", () => process.exit(0));
}

function dsh(): void {
  const family: Family = {
    begin: () => out({ type: "session", session_id: "cli-1" }),
    text: (text) => out({ type: "text", text }),
    thought: (text) => out({ type: "thinking", text }),
    tool: (callId, name, input, output) => {
      out({ type: "tool_call", id: callId, name, arguments: input });
      out({ type: "tool_result", id: callId, output });
    },
    end: () => {
      out({ type: "usage", model: "m1", input_tokens: 10, output_tokens: 5, cache_read_tokens: 3 });
      out({ type: "result" });
    },
    refuse: () => out({ type: "protocol_error", message: REFUSAL }),
  };
  leaveAfter();
  out({ type: "ready", v: 1 });
  listen((line) => {
    if (line["type"] !== "execute") return;
    const story = storyOf(line["prompt"]);
    play(family, story, summary(line["resume_session_id"] ?? null, Object.keys(line["mcp_servers"] ?? {}).length));
    if (story === "cut") process.stdout.write("", () => process.exit(0));
  });
}

function muse(): void {
  const note = (method: string, params: unknown): void => out({ jsonrpc: "2.0", method, params });
  const family: Family = {
    begin: () => note("item/started", { item: { id: "m1", type: "agentMessage" } }),
    text: (delta) => note("item/delta", { itemId: "m1", delta }),
    thought: (delta) => {
      note("item/started", { item: { id: "r1", type: "reasoning" } });
      note("item/delta", { itemId: "r1", delta });
    },
    tool: (callId, name, input, output) => {
      note("item/started", { item: { id: callId, type: "toolCall", name, input } });
      note("item/completed", { item: { id: callId, type: "toolCall", output } });
    },
    end: () => {
      note("session/tokenUsage", { usage: { model: "m1", inputTokens: 13, cachedInputTokens: 3, outputTokens: 5 } });
      note("turn/completed", { terminal: "completed" });
    },
    refuse: () => note("turn/completed", { terminal: "failed", error: { message: REFUSAL } }),
  };
  leaveAfter();
  let resumed: string | null = null;
  listen((line) => {
    const answer = (result: unknown): void => out({ jsonrpc: "2.0", id: line["id"], result });
    if (line["method"] === "session/resume") resumed = line["params"].sessionId;
    if (line["method"] === "session/start" || line["method"] === "session/resume") return answer({ sessionId: "cli-1" });
    if (line["id"] !== undefined) answer({});
    if (line["method"] !== "turn/start") return;
    const story = storyOf(line["params"].input[0].text);
    play(family, story, summary(resumed, 0));
    if (story === "cut") process.stdout.write("", () => process.exit(0));
  });
}

function zcode(): void {
  const event = (type: string, payload: object = {}): void => out({ jsonrpc: "2.0", method: "session/event", params: { sessionId: "cli-1", event: { type, payload } } });
  const family: Family = {
    begin: () => event("turn.started"),
    text: (delta) => event("model.streaming", { delta }),
    thought: (delta) => event("model.streaming", { delta, kind: "reasoning" }),
    tool: (toolCallId, name, input, output) => {
      event("tool.updated", { toolCallId, name, input, status: "running" });
      event("tool.updated", { toolCallId, name, input, status: "completed", output });
    },
    end: () => event("turn.completed", { usage: { model: "m1", inputTokens: 10, outputTokens: 5, cacheReadTokens: 3 } }),
    refuse: () => event("turn.failed", { error: { message: REFUSAL } }),
  };
  leaveAfter();
  let resumed: string | null = null;
  let tools = 0;
  listen((line) => {
    const answer = (result: unknown): void => out({ jsonrpc: "2.0", id: line["id"], result });
    if (line["method"] === "session/create" || line["method"] === "session/resume") {
      resumed = line["method"] === "session/resume" ? line["params"].sessionId : null;
      tools = line["params"].mcpServers.length;
      return answer({ sessionId: "cli-1" });
    }
    if (line["id"] !== undefined) answer({});
    if (line["method"] !== "session/send") return;
    const story = storyOf(line["params"].content[0].text);
    play(family, story, summary(resumed, tools));
    if (story === "cut") process.stdout.write("", () => process.exit(0));
  });
}

/** For the kinds that speak ACP themselves. */
function speakAcp(): void {
  let resumed: string | null = null;
  let tools = 0;
  let stop = (): void => {};
  acp
    .agent()
    .onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { sessionCapabilities: { resume: {} }, mcpCapabilities: { http: id !== "kiro" && id !== "zeroclaw" } }, authMethods: [] }))
    .onRequest(acp.methods.agent.session.new, (ctx) => {
      tools = ctx.params.mcpServers.length;
      return { sessionId: "cli-1" };
    })
    .onRequest(acp.methods.agent.session.resume, (ctx) => {
      resumed = ctx.params.sessionId;
      tools = ctx.params.mcpServers?.length ?? 0;
      return {};
    })
    .onRequest(acp.methods.agent.session.prompt, async (ctx): Promise<acp.PromptResponse> => {
      const { sessionId } = ctx.params;
      const story = storyOf(ctx.params.prompt.map((block) => (block.type === "text" ? block.text : "")).join(""));
      const say = (update: acp.SessionUpdate): Promise<void> => ctx.client.notify(acp.methods.client.session.update, { sessionId, update });
      const text = (value: string): Promise<void> => say({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: value } });
      if (story === "refuse") throw new acp.RequestError(-32603, REFUSAL);
      await text("looking. ");
      if (story === "cut") process.exit(0);
      if (story === "hang") {
        await new Promise<void>((resolve) => (stop = resolve));
        return { stopReason: "cancelled" };
      }
      await say({ sessionUpdate: "tool_call", toolCallId: "t1", title: "bash", status: "in_progress", rawInput: { command: "ls" } });
      await say({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" });
      await text(summary(resumed, tools));
      return { stopReason: "end_turn", usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
    })
    .onNotification(acp.methods.agent.session.cancel, () => stop())
    .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
}

const ONE_WAY: Record<string, Family | (() => Family)> = { amp: message, codearts: step, deveco: step, pi, openclaw, antigravity };

if (args.includes("--version") || args[0] === "version") process.stdout.write("99999.0.0\n");
else if (args.includes("--list-models")) process.stdout.write("provider model context\nacme small 8K\n");
else if (args[0] === "models") process.stdout.write("acme/small\nacme/large\n");
else {
  record(`argv ${JSON.stringify(args)}`);
  if (id === "dsh") dsh();
  else if (id === "muse") muse();
  else if (id === "zcode") zcode();
  else if (ONE_WAY[id] === undefined) speakAcp();
  else {
    const family = typeof ONE_WAY[id] === "function" ? (ONE_WAY[id] as () => Family)() : (ONE_WAY[id] as Family);
    const resumed = after("--session") ?? (id === "amp" ? after("continue") : null) ?? after("--conversation");
    const servers = process.env["OPENCODE_CONFIG_CONTENT"];
    const tools = servers === undefined ? 0 : Object.keys(JSON.parse(servers).mcp as object).length;
    const run = (prompt: string): void => play(family, storyOf(prompt), summary(id === "openclaw" ? after("--session-id") : resumed, tools));
    const given = id === "openclaw" ? after("--message") : id === "antigravity" ? after("-p") : id === "deveco" ? (args.at(-1) ?? "") : null;
    if (given !== null) run(given);
    else {
      let prompt = "";
      process.stdin.on("data", (data) => (prompt += String(data)));
      process.stdin.on("end", () => run(prompt));
    }
  }
}
