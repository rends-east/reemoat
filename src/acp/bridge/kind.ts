import type * as acp from "@agentclientprotocol/sdk";

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** What a translator may say about a turn; the shared runner turns it into ACP. */
export interface Out {
  /** The CLI's own conversation id, which a later turn resumes. */
  session(id: string): void;
  text(text: unknown): void;
  thought(text: unknown): void;
  tool(id: unknown, name: unknown, input?: unknown): void;
  toolEnd(id: unknown, output?: unknown, failed?: boolean): void;
  usage(model: unknown, usage: Partial<Usage>, costUsd?: unknown): void;
  /** The CLI's final event; `false` takes it back where more work follows. */
  done(final?: boolean): void;
  /** The CLI or its provider said no, in their words. */
  fail(message: unknown): void;
  /** The CLI no longer has the conversation asked for. */
  gone(): void;
  said(): boolean;
}

export interface Turn {
  prompt: string;
  cwd: string;
  /** The CLI's id from an earlier turn. */
  session: string | null;
  /** An id to give a CLI that takes the caller's. */
  fresh: string;
  model: string | null;
  effort: string | null;
  mcp: readonly acp.McpServer[];
}

export interface Reader {
  line(value: Record<string, any>): void;
  /** A line that is not JSON. */
  noise?(text: string): void;
  /** For a CLI that writes one document and not lines. */
  document?(text: string): void;
  start?(): void;
  /** Ask the CLI to stop, before it is killed. */
  stop?(): void;
}

export interface Launch {
  args: string[];
  /** Written and closed; null closes at once; a dialogue keeps it open. */
  stdin: string | null | { dialogue: true };
  env?: Record<string, string>;
}

export interface Choice {
  value: string;
  name: string;
}

export interface BridgeKind {
  launch(turn: Turn, base: readonly string[]): Launch;
  reader(out: Out, turn: Turn, send: (message: unknown) => void): Reader;
  efforts?: readonly string[];
  models?: { args: string[]; parse(stdout: string): Choice[] };
}

export const str = (value: unknown): string => (typeof value === "string" ? value : "");

export const record = (value: unknown): Record<string, any> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, any>) : {});

export const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);

/** The words of an error, whatever shape it came in. */
export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  const read = record(error);
  return str(record(read["data"])["message"]) || str(read["message"]) || str(read["name"]) || JSON.stringify(error ?? "unknown error");
}

/** MCP servers as the map by name that several CLIs take. */
export function serverMap(servers: readonly acp.McpServer[], type = "http"): Record<string, unknown> {
  return Object.fromEntries(
    servers.flatMap((server) => ("url" in server ? [[server.name, { type, url: server.url, headers: Object.fromEntries(server.headers.map((one) => [one.name, one.value])) }]] : [])),
  );
}
