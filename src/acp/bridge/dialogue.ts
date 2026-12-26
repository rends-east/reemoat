import { errorText, list, record, serverMap, str, type BridgeKind, type Out, type Reader, type Turn } from "./kind.js";

/** Translators for CLIs with a protocol of their own over lines: the bridge writes to them as well as reading. */

const open = { dialogue: true } as const;

/** Request ids, and what to do with each answer. */
function rpc(out: Out, send: (message: unknown) => void, gone: (error: Record<string, any>) => boolean) {
  const waiting = new Map<number, (result: Record<string, any>) => void>();
  let next = 0;
  return {
    ask(method: string, params: unknown, then: (result: Record<string, any>) => void = () => {}): void {
      next += 1;
      waiting.set(next, then);
      send({ jsonrpc: "2.0", id: next, method, params });
    },
    /** True where the line was an answer. */
    answered(message: Record<string, any>): boolean {
      if (message["method"] !== undefined) return false;
      const then = waiting.get(message["id"]);
      if (then === undefined) return true;
      waiting.delete(message["id"]);
      if (message["error"] === undefined) then(record(message["result"]));
      else if (gone(record(message["error"]))) out.gone();
      else out.fail(errorText(message["error"]));
      return true;
    },
  };
}

const dsh: BridgeKind = {
  launch: (_turn, base) => ({ args: [...base], stdin: open }),
  reader(out, turn, send): Reader {
    const request = turn.fresh;
    return {
      line(event) {
        const type = event["type"];
        if (type === "ready") {
          if (event["v"] !== undefined && event["v"] !== 1) return out.fail(`dsh speaks protocol version ${String(event["v"])}, and this daemon speaks 1`);
          const [provider, ...rest] = (turn.model ?? "").split("/");
          send({
            v: 1, type: "execute", request_id: request, cwd: turn.cwd, prompt: turn.prompt,
            ...(turn.session === null ? {} : { resume_session_id: turn.session }),
            ...(rest.length === 0 ? {} : { model: { provider, id: rest.join("/") } }),
            ...(turn.effort === null ? {} : { reasoning_effort: turn.effort }),
            ...(turn.mcp.length === 0 ? {} : { mcp_servers: serverMap(turn.mcp) }),
          });
        } else if (type === "session") out.session(str(event["session_id"] ?? event["id"]));
        else if (type === "text") out.text(event["text"] ?? event["delta"]);
        else if (type === "thinking" || type === "reasoning") out.thought(event["text"] ?? event["delta"]);
        else if (type === "tool_call" || type === "tool_use") out.tool(event["id"] ?? event["call_id"], event["name"], event["arguments"] ?? event["input"]);
        else if (type === "tool_result") out.toolEnd(event["id"] ?? event["call_id"], event["output"] ?? event["content"], event["is_error"] === true);
        else if (type === "usage") out.usage(event["model"], { input: event["input_tokens"], output: event["output_tokens"], cacheRead: event["cache_read_tokens"], cacheWrite: event["cache_write_tokens"] });
        else if (type === "protocol_error") out.fail(errorText(event["message"] ?? event["error"]));
        else if (type === "result" || type === "completed" || type === "done") {
          if (event["status"] === "failed" || event["error"] !== undefined) out.fail(errorText(event["error"] ?? "dsh reported a failed turn"));
          else out.done();
        }
      },
      stop: () => send({ v: 1, type: "cancel", request_id: request }),
    };
  },
};

const LOST = /notFound|sessionNotFound|unknownSession|sessionGone/;

const muse: BridgeKind = {
  launch: (_turn, base) => ({ args: [...base], stdin: open }),
  reader(out, turn, send): Reader {
    const calls = rpc(out, send, (error) => LOST.test(JSON.stringify(error)));
    const kinds = new Map<string, string>();
    const streamed = new Set<string>();
    let session = turn.session ?? "";
    const begin = (): void => {
      calls.ask("session/setApprovalMode", { sessionId: session, approvalMode: "allowAll" });
      if (turn.session !== null && turn.model !== null) calls.ask("session/setModel", { sessionId: session, modelId: turn.model });
      calls.ask("turn/start", { sessionId: session, input: [{ type: "text", text: turn.prompt }], displayText: turn.prompt, ...(turn.effort === null ? {} : { reasoningEffort: turn.effort }) });
    };
    return {
      start() {
        calls.ask("initialize", { clientInfo: { name: "reemoat", version: "0.0.0" } }, () => {
          send({ jsonrpc: "2.0", method: "initialized", params: {} });
          const params = turn.session === null ? { workspaceRoot: turn.cwd, approvalMode: "allowAll", ...(turn.model === null ? {} : { modelId: turn.model }) } : { sessionId: turn.session };
          calls.ask(turn.session === null ? "session/start" : "session/resume", params, (result) => {
            session = str(result["sessionId"]) || str(record(result["session"])["id"]) || session;
            out.session(session);
            begin();
          });
        });
      },
      line(message) {
        if (calls.answered(message)) return;
        // A request of the CLI's own gets an empty answer.
        if (message["id"] !== undefined) return send({ jsonrpc: "2.0", id: message["id"], result: {} });
        const params = record(message["params"]);
        const item = record(params["item"]);
        const id = str(item["id"] ?? params["itemId"]);
        if (message["method"] === "item/started") {
          kinds.set(id, str(item["type"]));
          if (/tool|command|fileChange/i.test(str(item["type"]))) out.tool(id, item["name"] ?? item["type"], item["input"] ?? item["arguments"] ?? item["command"]);
        } else if (message["method"] === "item/delta") {
          streamed.add(id);
          if (/reason/i.test(kinds.get(id) ?? "")) out.thought(params["delta"]);
          else if (!/tool|command|fileChange/i.test(kinds.get(id) ?? "")) out.text(params["delta"]);
        } else if (message["method"] === "item/completed") {
          const type = str(item["type"]) || (kinds.get(id) ?? "");
          if (/tool|command|fileChange/i.test(type)) out.toolEnd(id, item["output"] ?? item["result"], item["status"] === "failed");
          else if (!streamed.has(id) && /message/i.test(type) && !/user/i.test(type)) out.text(item["text"]);
        } else if (message["method"] === "session/tokenUsage") {
          const used = record(params["usage"] ?? params);
          const cached = Number(used["cachedInputTokens"]) || 0;
          out.usage(used["model"], { input: (Number(used["inputTokens"]) || 0) - cached, output: used["outputTokens"], cacheRead: cached });
        } else if (params["terminal"] !== undefined) {
          const ended = str(record(params["terminal"])["status"]) || str(params["terminal"]);
          if (ended !== "completed") out.fail(errorText(params["error"] ?? record(params["terminal"])["error"] ?? `muse ${ended} the turn`));
          else if (!out.said()) out.fail("muse reported success and no final message");
          else out.done();
        }
      },
      stop: () => calls.ask("turn/interrupt", { sessionId: session }),
    };
  },
  efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"],
};

const zcode: BridgeKind = {
  launch: (_turn, base) => ({ args: [...base], stdin: open }),
  reader(out, turn: Turn, send): Reader {
    const calls = rpc(out, send, (error) => error["code"] === -32004);
    let session = turn.session ?? "";
    let started = false;
    const subscribe = (): void => {
      calls.ask("session/subscribe", { sessionId: session }, () => calls.ask("session/send", { sessionId: session, content: [{ type: "text", text: turn.prompt }] }));
    };
    return {
      start() {
        const chosen = { ...(turn.model === null ? {} : { model: turn.model }), ...(turn.effort === null ? {} : { thoughtLevel: turn.effort }) };
        const params = { cwd: turn.cwd, mode: "yolo", mcpServers: list(turn.mcp), ...chosen, ...(turn.session === null ? {} : { sessionId: turn.session }) };
        calls.ask(turn.session === null ? "session/create" : "session/resume", params, (result) => {
          session = str(result["sessionId"]) || str(record(result["session"])["sessionId"]) || session;
          out.session(session);
          subscribe();
        });
      },
      line(message) {
        if (calls.answered(message)) return;
        const method = str(message["method"]);
        if (message["id"] !== undefined) {
          const result = method === "session/requestRuntimePreferences" ? { memory: false, search: false, autoResolveQuestions: true } : { decision: "deny" };
          return send({ jsonrpc: "2.0", id: message["id"], result });
        }
        if (method !== "session/event") return;
        const params = record(message["params"]);
        const event = record(params["event"] ?? params);
        const body = record(event["payload"] ?? event);
        if (event["type"] === "turn.started") started = true;
        // Anything before this turn's start is the conversation replayed.
        if (!started) return;
        if (event["type"] === "model.streaming") {
          if (body["kind"] === "reasoning" || body["kind"] === "thinking") out.thought(body["delta"]);
          else out.text(body["delta"]);
        } else if (event["type"] === "tool.updated") {
          out.tool(body["toolCallId"], body["name"] ?? body["toolName"], body["input"]);
          if (body["status"] === "completed" || body["status"] === "failed") out.toolEnd(body["toolCallId"], body["output"] ?? body["error"], body["status"] === "failed");
        } else if (event["type"] === "turn.completed") {
          const used = record(body["usage"]);
          out.usage(used["model"] ?? turn.model, { input: used["inputTokens"], output: used["outputTokens"], cacheRead: used["cacheReadTokens"], cacheWrite: used["cacheWriteTokens"] });
          if (!out.said()) out.text(body["response"]);
          out.done();
        } else if (event["type"] === "turn.failed") out.fail(errorText(body["error"] ?? body));
      },
      stop: () => calls.ask("session/stop", { sessionId: session }),
    };
  },
};

export const DIALOGUE: Readonly<Record<string, BridgeKind>> = { dsh, muse, zcode };
