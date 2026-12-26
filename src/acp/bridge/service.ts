import { errorText, list, record, str, type Turn } from "./kind.js";
import type { Collector, Ended } from "./run.js";

/** museapp is a service and not a program: a task is posted and its events polled. */

const POLL_MS = 500;
const REQUEST_MS = 30_000;

export async function runService(options: { endpoint: string; token: string | undefined; turn: Turn; out: Collector; signal: AbortSignal }): Promise<Ended> {
  const { turn, out, signal } = options;
  const root = options.endpoint.replace(/\/+$/, "");
  const call = async (path: string, body?: unknown): Promise<Record<string, any>> => {
    const answer = await fetch(`${root}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(REQUEST_MS),
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`the museapp service answered ${answer.status}: ${text.slice(0, 500)}`);
    return record(JSON.parse(text));
  };

  let task = "";
  let since = 0;
  const read = async (): Promise<void> => {
    const page = await call(`/v1/tasks/${encodeURIComponent(task)}/events?since=${since}`);
    for (const event of list(page["events"])) {
      since += 1;
      const type = str(event?.type);
      if (type === "text") out.text(event.text ?? event.delta);
      else if (type === "thinking" || type === "reasoning") out.thought(event.text ?? event.delta);
      else if (type === "tool_use" || type === "tool_call") out.tool(event.id, event.name, event.input);
      else if (type === "tool_result") out.toolEnd(event.id, event.output, event.is_error === true);
    }
  };

  try {
    const made = await call("/v1/execute", { prompt: turn.prompt, cwd: turn.cwd, ...(turn.session === null ? {} : { session_id: turn.session }) });
    task = str(made["task_id"]);
    if (task.length === 0) throw new Error("the museapp service named no task");
    while (!signal.aborted) {
      await read();
      const state = await call(`/v1/tasks/${encodeURIComponent(task)}`);
      out.session(str(state["session_id"]));
      const status = str(state["status"]);
      if (status === "completed" || status === "succeeded") {
        await read();
        if (!out.said()) out.text(state["result"] ?? state["output"]);
        out.done();
        break;
      }
      if (status === "failed" || status === "cancelled") {
        out.fail(errorText(state["error"] ?? `the service ${status} the task`));
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    if (signal.aborted) await call(`/v1/tasks/${encodeURIComponent(task)}/cancel`, {});
  } catch (error) {
    // A cancel that could not be delivered still ends the turn as cancelled.
    if (!signal.aborted) out.fail(error instanceof Error ? error.message : String(error));
  }
  return out.result(signal.aborted, null, "the museapp service ended the task without saying how");
}
