import type * as acp from "@agentclientprotocol/sdk";

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Out {
  session(id: string): void;
  text(text: unknown): void;
  thought(text: unknown): void;
  tool(id: unknown, name: unknown, input?: unknown): void;
  toolEnd(id: unknown, output?: unknown, failed?: boolean): void;
  usage(model: unknown, usage: Partial<Usage>, costUsd?: unknown): void;
  done(final?: boolean): void;
  fail(message: unknown): void;
  gone(): void;
  said(): boolean;
}

export interface Turn {
  prompt: string;
  cwd: string;
  session: string | null;
  fresh: string;
  model: string | null;
  effort: string | null;
  mcp: readonly acp.McpServer[];
}

export interface Reader {
  line(value: Record<string, any>): void;
  noise?(text: string): void;
  document?(text: string): void;
  start?(): void;
  stop?(): void;
}

export interface Launch {
  args: string[];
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

export function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  const read = record(error);
  return str(record(read["data"])["message"]) || str(read["message"]) || str(read["name"]) || JSON.stringify(error ?? "unknown error");
}

export function serverMap(servers: readonly acp.McpServer[], type = "http"): Record<string, unknown> {
  return Object.fromEntries(
    servers.flatMap((server) => ("url" in server ? [[server.name, { type, url: server.url, headers: Object.fromEntries(server.headers.map((one) => [one.name, one.value])) }]] : [])),
  );
}
