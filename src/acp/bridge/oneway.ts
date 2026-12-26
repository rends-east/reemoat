import { errorText, list, record, serverMap, str, type BridgeKind, type Choice, type Out, type Reader, type Turn } from "./kind.js";

/** Translators for CLIs that write events one way and exit. */

const flag = (name: string, value: string | null): string[] => (value === null ? [] : [name, value]);

const lines = (stdout: string): string[] => stdout.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);

const names = (stdout: string): Choice[] => lines(stdout).filter((line) => /^[\w./:()-]+$/.test(line)).map((value) => ({ value, name: value }));

/** `provider model …` rows under a header, as `--list-models` prints. */
const table = (stdout: string): Choice[] =>
  lines(stdout).flatMap((line) => {
    const [provider, model] = line.split(/\s+/);
    if (provider === undefined || model === undefined || provider === "provider" || !/^[\w.-]+$/.test(provider) || !/^[\w./:-]+$/.test(model)) return [];
    return [{ value: `${provider}/${model}`, name: `${provider}/${model}` }];
  });

/** system, assistant, user and result events. */
function messageStream(out: Out): Reader {
  return {
    line(event) {
      if (event["session_id"]) out.session(str(event["session_id"]));
      const content = list(record(event["message"])["content"]);
      if (event["type"] === "assistant") {
        for (const block of content) {
          if (block?.type === "text") out.text(block.text);
          else if (block?.type === "thinking") out.thought(block.thinking);
          else if (block?.type === "tool_use") out.tool(block.id, block.name, block.input);
        }
      } else if (event["type"] === "user") {
        for (const block of content) if (block?.type === "tool_result") out.toolEnd(block.tool_use_id, block.content, block.is_error === true);
      } else if (event["type"] === "result") {
        const used = record(event["usage"]);
        out.usage(null, { input: used["input_tokens"], output: used["output_tokens"], cacheRead: used["cache_read_input_tokens"], cacheWrite: used["cache_creation_input_tokens"] }, event["total_cost_usd"]);
        if (event["is_error"] === true || (event["subtype"] !== undefined && event["subtype"] !== "success")) return out.fail(str(event["result"]) || errorText(event["error"] ?? event["subtype"]));
        if (!out.said()) out.text(event["result"]);
        out.done();
      }
    },
  };
}

/** step_start, text, tool_use, step_finish and error events; a turn is over when a step ends for a reason other than its tools. */
function stepStream(out: Out): Reader {
  return {
    line(event) {
      if (event["sessionID"]) out.session(str(event["sessionID"]));
      const part = record(event["part"]);
      if (event["type"] === "text") out.text(part["text"]);
      else if (event["type"] === "reasoning") out.thought(part["text"]);
      else if (event["type"] === "tool_use") {
        const state = record(part["state"]);
        out.tool(part["callID"] ?? part["id"], part["tool"], state["input"]);
        if (state["status"] === "completed" || state["status"] === "error") out.toolEnd(part["callID"] ?? part["id"], state["output"] ?? state["error"], state["status"] === "error");
      } else if (event["type"] === "step_start") out.done(false);
      else if (event["type"] === "step_finish") {
        const tokens = record(part["tokens"]);
        const cache = record(tokens["cache"]);
        out.usage(null, { input: tokens["input"], output: (Number(tokens["output"]) || 0) + (Number(tokens["reasoning"]) || 0), cacheRead: cache["read"], cacheWrite: cache["write"] }, part["cost"]);
        out.done(part["reason"] !== "tool-calls");
      } else if (event["type"] === "error") out.fail(errorText(event["error"]));
    },
  };
}

function stepKind(mcp: boolean, prompt: "stdin" | "argument"): BridgeKind {
  return {
    launch: (turn, base) => ({
      args: [...base, ...(prompt === "argument" ? ["--dir", turn.cwd] : []), ...flag("--model", turn.model), ...flag("--session", turn.session), ...(prompt === "argument" ? [turn.prompt] : [])],
      stdin: prompt === "stdin" ? turn.prompt : null,
      ...(mcp && turn.mcp.length > 0 ? { env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ mcp: serverMap(turn.mcp, "remote") }) } } : {}),
    }),
    reader: (out) => stepStream(out),
    models: { args: ["models"], parse: names },
  };
}

function piStream(out: Out): Reader {
  let failed: string | null = null;
  return {
    line(event) {
      const type = event["type"];
      if (type === "session") out.session(str(event["id"]));
      else if (type === "message_update") {
        const delta = record(event["assistantMessageEvent"]);
        if (delta["type"] === "text_delta") out.text(delta["delta"]);
        else if (delta["type"] === "thinking_delta") out.thought(delta["delta"]);
      } else if (type === "tool_execution_start") out.tool(event["toolCallId"], event["toolName"], event["args"]);
      else if (type === "tool_execution_end") out.toolEnd(event["toolCallId"], record(event["result"])["content"] ?? event["result"], event["isError"] === true);
      else if (type === "message_end") {
        const message = record(event["message"]);
        if (message["role"] !== "assistant") return;
        const used = record(message["usage"]);
        out.usage(message["model"], { input: used["input"], output: used["output"], cacheRead: used["cacheRead"], cacheWrite: used["cacheWrite"] }, record(used["cost"])["total"]);
        const reason = message["stopReason"];
        if (reason === "error" || reason === "aborted") failed = str(message["errorMessage"]) || `the model stopped with ${String(reason)}`;
        else failed = reason === "length" ? "the answer was cut off at the model's length limit" : null;
      } else if (type === "auto_retry_end" && event["success"] === false) failed = str(event["finalError"]) || failed;
      else if (type === "error") out.fail(errorText(event["error"] ?? event["message"]));
      else if (type === "agent_start") out.done(false);
      else if ((type === "agent_end" && event["willRetry"] !== true) || type === "agent_settled") {
        if (failed !== null) out.fail(failed);
        else out.done();
      }
    },
  };
}

const pi: BridgeKind = {
  launch: (turn, base) => ({ args: [...base, ...flag("--model", turn.model), ...flag("--thinking", turn.effort), ...flag("--session", turn.session)], stdin: turn.prompt }),
  reader: (out) => piStream(out),
  efforts: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
  models: { args: ["--list-models"], parse: table },
};

/** One JSON document at the end. */
const openclaw: BridgeKind = {
  launch: (turn, base) => ({ args: [...base, "--session-id", turn.session ?? turn.fresh, ...flag("--model", turn.model), "--message", turn.prompt], stdin: null }),
  reader: (out, turn) => ({
    start: () => out.session(turn.session ?? turn.fresh),
    line: () => {},
    document(text) {
      const from = text.indexOf("{");
      let body: Record<string, any>;
      try {
        body = record(JSON.parse(text.slice(from)));
      } catch {
        // Words and no document are the answer; a document cut short is not.
        if (from < 0 && text.trim().length > 0) {
          out.text(text.trim());
          out.done();
        }
        return;
      }
      const result = body["payloads"] === undefined ? record(body["result"]) : body;
      for (const payload of list(result["payloads"])) out.text(payload?.text);
      const meta = record(result["meta"]);
      const agent = record(meta["agentMeta"]);
      const used = record(agent["usage"]);
      out.usage(agent["model"], { input: used["input"], output: used["output"], cacheRead: used["cacheRead"], cacheWrite: used["cacheWrite"] });
      if (meta["aborted"] === true || meta["error"] !== undefined || body["status"] === "error") return out.fail(errorText(meta["error"] ?? body["error"] ?? "the turn was aborted"));
      if (result["payloads"] !== undefined) out.done();
    },
  }),
};

const amp: BridgeKind = {
  launch: (turn, base) => ({ args: [...(turn.session === null ? [] : ["threads", "continue", turn.session]), ...base], stdin: turn.prompt }),
  reader: (out) => messageStream(out),
};

function antigravityStream(out: Out): Reader {
  return {
    line(line) {
      // `{"event":<name>,<name>:{…}}`, as measured on a refused sign-in.
      const type = str(line["event"] ?? line["type"]);
      const event = record(line[type] ?? line);
      const id = str(event["conversation_id"]) || str(event["session_id"]);
      if (id) out.session(id);
      if (type === "step_update") {
        const step = record(event["step"] ?? event);
        out.thought(step["thinking"]);
        out.text(step["text"] ?? step["delta"]);
        for (const call of list(step["tool_calls"] ?? (step["tool_call"] === undefined ? [] : [step["tool_call"]]))) {
          out.tool(call?.id, call?.name, call?.args ?? call?.input);
          if (call?.output !== undefined || call?.error !== undefined) out.toolEnd(call?.id, call.output ?? call.error, call.error !== undefined);
        }
      } else if (type === "result") {
        const used = record(event["usage"]);
        out.usage(event["model"], { input: used["input_tokens"], output: (Number(used["output_tokens"]) || 0) + (Number(used["thinking_tokens"]) || 0), cacheRead: used["cache_read_tokens"] });
        const status = str(event["status"]).toUpperCase();
        if (status !== "SUCCESS" && status !== "COMPLETED") return out.fail(errorText(event["error"] || `the turn ended ${status || "without a status"}`));
        if (!out.said()) out.text(event["response"] ?? event["text"]);
        out.done();
      }
    },
    noise: (text) => out.text(`${text}\n`),
  };
}

const antigravity: BridgeKind = {
  launch: (turn: Turn, base) => ({ args: ["-p", turn.prompt, ...base, "--add-dir", turn.cwd, ...flag("--model", turn.model), ...flag("--conversation", turn.session)], stdin: null }),
  reader: (out) => antigravityStream(out),
  models: { args: ["models"], parse: names },
};

export const ONE_WAY: Readonly<Record<string, BridgeKind>> = { codearts: stepKind(true, "stdin"), deveco: stepKind(false, "argument"), pi, openclaw, amp, antigravity };
