import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
import type { AgentId, AgentLaunchConfig } from "../src/acp/agents.js";
import { askPastOwnTurn, KIMI_SAID_NOTHING, kimiFailureIn, kimiSessionDir, kimiTurnFailure } from "../src/acp/kimi.js";
import { LocalRuntime } from "../src/runtime/local.js";
import { Session } from "../src/session.js";
import { check } from "./daemoncheck.env.js";
import { stubAgentConfig } from "./daemoncheck.fixtures.js";
import { tmp } from "./tmp.js";

process.stdout.write("\na turn kimi calls finished and that its provider refused\n");
{
  const home = tmp("kimi-home-");
  const dir = join(home, "sessions", "wd_x", "session_1");
  mkdirSync(join(dir, "logs"), { recursive: true });
  const index = [
    JSON.stringify({ sessionId: "session_10", sessionDir: "/elsewhere", workDir: "/w" }),
    JSON.stringify({ sessionId: "session_1", sessionDir: "/old", workDir: "/w" }),
    JSON.stringify({ sessionId: "session_1", sessionDir: dir, workDir: "/w" }),
    '{"sessionId":"session_1","sessi',
  ].join("\n");
  writeFileSync(join(home, "session_index.jsonl"), index, "utf8");
  check("its folder is the newest its index gives that exact id", kimiSessionDir(index, "session_1"), dir);
  check("and nobody's where the index has no such id", kimiSessionDir(index, "session_"), null);

  // The line as 0.29.2 writes it, with the words of a real refusal shortened.
  const failed = (at: string, message: string): string =>
    `${at} WARN  acp: turn ended with failed reason  error=${JSON.stringify(JSON.stringify({ code: "provider.api_error", message, name: "APIStatusError", details: { statusCode: 403 }, retryable: false }))}`;
  const at = Date.parse("2026-12-23T10:00:00.000Z");
  const log = [
    failed("2026-12-23T09:00:00.000Z", "403 an earlier turn"),
    "2026-12-23T10:00:01.000Z INFO  llm request  turnStep=0.1",
    failed("2026-12-23T10:00:02.000Z", '403 You\'ve reached your "monthly" usage limit'),
    "    at process.processTicksAndRejections (node:internal)",
  ].join("\n");
  check("the reason is this turn's, quotes and all", kimiFailureIn(log, at), '403 You\'ve reached your "monthly" usage limit');
  check("an earlier turn's is not this one's", kimiFailureIn(log, at + 60_000), null);
  check("and a line of another shape says nothing", kimiFailureIn("2026-12-23T10:00:02.000Z WARN  acp: turn ended with failed reason  error=oops", at), null);

  check("no log and a turn that spoke is a turn that ended", await kimiTurnFailure("session_9", at, false, home), null);
  check("no log and a turn that said nothing is said to have failed", await kimiTurnFailure("session_9", at, true, home), KIMI_SAID_NOTHING);
  writeFileSync(join(dir, "logs", "kimi-code.log"), log, "utf8");
  check("a turn that spoke first and then failed is still a failure", await kimiTurnFailure("session_1", at, false, home), '403 You\'ve reached your "monthly" usage limit');

  // Through a session: a stub that answers as kimi does, first silently, then in words, then busy with a turn of its own.
  const toAgent = new PassThrough();
  const toClient = new PassThrough();
  const send = (message: unknown): void => void toClient.write(`${JSON.stringify(message)}\n`);
  let prompts = 0;
  let cancels = 0;
  let mode: "silent" | "words" | "busy" = "silent";
  let buffer = "";
  toAgent.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8");
    for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (line.trim() === "") continue;
      const message = JSON.parse(line) as Record<string, any>;
      const id = message["id"];
      switch (message["method"]) {
        case acp.methods.agent.initialize:
          send({ jsonrpc: "2.0", id, result: { protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: {}, authMethods: [] } });
          break;
        case acp.methods.agent.session.new:
          send({ jsonrpc: "2.0", id, result: { sessionId: "session_1" } });
          break;
        case acp.methods.agent.session.cancel:
          cancels += 1;
          break;
        case acp.methods.agent.session.prompt:
          prompts += 1;
          if (mode === "busy") {
            send({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request: another turn is active", data: { code: "turn.agent_busy", details: {} } } });
            break;
          }
          if (mode === "words") {
            send({ jsonrpc: "2.0", method: acp.methods.client.session.update, params: { sessionId: "session_1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hello" } } } });
          } else writeFileSync(join(dir, "logs", "kimi-code.log"), failed(new Date().toISOString(), "403 no access right now"), "utf8");
          send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
          break;
        default:
          if (id !== undefined) send({ jsonrpc: "2.0", id, result: {} });
      }
    }
  });
  class PipeRuntime extends LocalRuntime {
    override describe(agent: AgentId): AgentLaunchConfig {
      return stubAgentConfig(agent);
    }
    override async launch(): Promise<any> {
      return {
        stdin: toAgent,
        stdout: toClient,
        stderr: new PassThrough(),
        handle: null,
        onceStartError: () => () => {},
        onceExit: () => () => {},
        hasExited: false,
        waitForExit: async () => true,
        endStdin: () => toAgent.end(),
        kill: async () => {},
      };
    }
  }
  const kept = process.env["KIMI_CODE_HOME"];
  process.env["KIMI_CODE_HOME"] = home;
  try {
    const session = await Session.start({ agent: "kimi", cwd: process.cwd(), runtime: new PipeRuntime() });
    const turn = async (): Promise<string[]> => {
      const said: string[] = [];
      for await (const event of session.prompt("hi")) {
        if (event.type === "error") said.push(`error: ${event.message}`);
        else if (event.type === "turn_end") said.push(`end: ${event.stopReason}`);
        else if (event.type === "text") said.push(event.text);
      }
      return said;
    };
    check("a refused turn ends as an error, with the provider's words", await turn(), ["error: 403 no access right now"]);
    mode = "words";
    check("and an answered one ends as it always did", await turn(), ["hello", "end: end_turn"]);

    // kimi is busy with a turn it began itself: the message waits instead of failing, and a Stop still ends the wait.
    mode = "busy";
    prompts = 0;
    const waiting = turn();
    await new Promise((resolve) => setTimeout(resolve, 150));
    check("a message kimi refuses because it is busy is not an error", prompts, 1);
    void session.cancelTurn();
    check("and Stop ends it", await waiting, ["end: cancelled"]);
    check("having told kimi so", cancels, 1);
    await session.dispose().catch(() => {});
  } finally {
    if (kept === undefined) delete process.env["KIMI_CODE_HOME"];
    else process.env["KIMI_CODE_HOME"] = kept;
  }
}

process.stdout.write("\na message kimi will not take while it works on its own\n");
{
  const busy = new acp.RequestError(-32600, "another turn is active", { code: "turn.agent_busy", details: {} });
  const waits: number[] = [];
  const pause = async (ms: number): Promise<void> => void waits.push(ms);
  let asked = 0;
  const answer = await askPastOwnTurn(
    async () => {
      asked += 1;
      if (asked < 4) throw busy;
      return { stopReason: "end_turn" };
    },
    () => false,
    pause,
  );
  check("it is asked again until the agent takes it", [asked, answer.stopReason], [4, "end_turn"]);
  check("two, four and eight seconds apart", waits.reduce((a, b) => a + b, 0), 14_000);
  const other = await askPastOwnTurn(async () => { throw new acp.RequestError(-32600, "no", { code: "auth.required" }); }, () => false, pause).then(() => "answered", (error: Error) => error.message);
  check("any other refusal is thrown at once", other, "no");
  let left = 3;
  const stopped = await askPastOwnTurn(async () => { throw busy; }, () => (left -= 1) < 0, pause);
  check("and a stop ends the asking as a cancel", stopped.stopReason, "cancelled");
}
