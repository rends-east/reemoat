import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

/** For programs that start only local tool servers: each line of JSON-RPC goes to the server's address, its answer comes back. */

export interface BridgeOptions {
  server: string;
  apiKey: string;
  /** An address pins the workspace; an id only names it where a call names none. */
  workspace?: string;
  input: Readable;
  output: Writable;
  fetch?: typeof fetch;
}

const LINE_BYTES = 2 * 1024 * 1024;
const WAIT_MS = 60_000;

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const failure = (id: unknown, message: string): object => ({ jsonrpc: "2.0", id, error: { code: -32000, message } });

export async function bridge(options: BridgeOptions): Promise<void> {
  const base = options.server.replace(/\/+$/, "");
  const named = options.workspace;
  const byId = named !== undefined && /^w_[0-9a-f]+$/.test(named);
  const url = named === undefined || byId ? `${base}/mcp` : `${base}/w/${encodeURIComponent(named)}/mcp`;
  const send = options.fetch ?? fetch;
  const write = (value: unknown): void => void options.output.write(`${JSON.stringify(value)}\n`);

  const defaulted = (message: unknown): unknown => {
    if (!byId || !object(message) || message["method"] !== "tools/call" || !object(message["params"])) return message;
    const params = message["params"];
    if (params["name"] === "list_workspaces") return message;
    const args = object(params["arguments"]) ? params["arguments"] : {};
    return { ...message, params: { ...params, arguments: { workspace: named, ...args } } };
  };

  const forward = async (line: string): Promise<void> => {
    if (Buffer.byteLength(line) > LINE_BYTES) return write(failure(null, "that message is too large"));
    let sent: unknown;
    try {
      sent = JSON.parse(line);
    } catch {
      return write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "that is not JSON" } });
    }
    const messages = Array.isArray(sent) ? sent : [sent];
    const refused = (why: string): void => {
      const failures = messages.filter((one) => object(one) && "id" in one).map((one) => failure((one as Record<string, unknown>)["id"], why));
      if (failures.length > 0) write(Array.isArray(sent) ? failures : failures[0]);
    };
    let status: number;
    let text: string;
    try {
      const response = await send(url, {
        method: "POST",
        headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(Array.isArray(sent) ? sent.map(defaulted) : defaulted(sent)),
        // A redirect would take the key elsewhere.
        redirect: "error",
        signal: AbortSignal.timeout(WAIT_MS),
      });
      status = response.status;
      text = await response.text();
    } catch (error) {
      return refused((error as { name?: unknown }).name === "TimeoutError" ? "the server did not answer in time" : "the server could not be reached");
    }
    if (status === 202) return;
    let answer: unknown;
    try {
      answer = JSON.parse(text);
    } catch {
      return refused(`the server answered ${status} with no JSON`);
    }
    if (Array.isArray(answer) || (object(answer) && answer["jsonrpc"] === "2.0")) return write(answer);
    const said = object(answer) && object(answer["error"]) ? `${String(answer["error"]["code"])}: ${String(answer["error"]["message"])}` : "refused";
    refused(`the server answered ${status}, ${said}`);
  };

  // One at a time, so that answers come in the order asked.
  for await (const line of createInterface({ input: options.input, crlfDelay: Infinity })) {
    if (line.trim() !== "") await forward(line);
  }
}
