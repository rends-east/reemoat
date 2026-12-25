import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";

import * as acp from "@agentclientprotocol/sdk";

const cancels = new Map<string, () => void>();
let stubborn = false;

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
  const [, word, argument = ""] = /fake:(\w+)(?::(\S+))?/.exec(prompt) ?? [];
  switch (word) {
    case "crash":
    case "vanish":
      await say("partial");
      return leave(word === "crash" ? 1 : 0);
    case "silent":
      await stopped;
      return { stopReason: "cancelled" };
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
    protocolVersion: acp.PROTOCOL_VERSION,
    agentCapabilities: { sessionCapabilities: { resume: {}, close: {} }, mcpCapabilities: { http: true } },
    authMethods: [],
  }))
  .onRequest(acp.methods.agent.session.new, () => ({ sessionId: `fake_${randomBytes(8).toString("hex")}` }))
  .onRequest(acp.methods.agent.session.resume, () => ({}))
  .onRequest(acp.methods.agent.session.close, () => ({}))
  .onRequest(acp.methods.agent.session.prompt, (ctx) =>
    turn(ctx.params.sessionId, ctx.params.prompt.map((block) => (block.type === "text" ? block.text : "")).join(""), ctx.client),
  )
  .onNotification(acp.methods.agent.session.cancel, (ctx) => cancels.get(ctx.params.sessionId)?.())
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
