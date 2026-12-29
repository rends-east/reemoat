/** Tool servers in words, and what a form of one sends; no React, so the checks can run it. */
import { ApiError, errorText } from "../../http";
import type { Server, ServerBody, ServerKind } from "./types";

export const KIND_WORDS: Record<Server["kind"], string> = { command: "Command on the machine", remote: "Remote address", app: "App" };

export const usedWords = (agents: number): string => (agents === 0 ? "Given to no agent" : agents === 1 ? "Given to 1 agent" : `Given to ${agents} agents`);

export const RUNS_HERE = "It runs on the machine of the agent it is given to, as that machine's user, with no sandbox.";

export interface Value {
  key: number;
  name: string;
  value: string;
}

/** `replace` says the held names and values are all replaced by the rows; else they are left as they are. */
export interface Values {
  replace: boolean;
  rows: Value[];
}

export interface Form {
  name: string;
  kind: ServerKind;
  command: string;
  args: string;
  url: string;
  env: Values;
  headers: Values;
}

export function formOf(server: Server | null): Form {
  const none = (): Values => ({ replace: server === null, rows: [] });
  return {
    name: server?.name ?? "",
    kind: server?.kind === "remote" ? "remote" : "command",
    command: server?.command ?? "",
    args: (server?.args ?? []).join("\n"),
    url: server?.url ?? "",
    env: none(),
    headers: none(),
  };
}

export const untouched = (form: Form, server: Server | null): boolean => JSON.stringify(form) === JSON.stringify(formOf(server));

/** One a line, spaces kept; the empty lines at the end are the typing's, not arguments. */
export function argsOf(text: string): string[] {
  const lines = text.split("\n");
  while (lines.length > 0 && lines.at(-1) === "") lines.pop();
  return lines;
}

/** Every field's fault at once; a row's is keyed by its row. */
export interface Faults {
  name?: string;
  command?: string;
  url?: string;
  rows?: Record<number, string>;
}

/** What is wrong is said by the name alone: nothing typed as a value is ever in these words. */
function recordOf(values: Values, what: "variable" | "header", rows: Record<number, string>): Record<string, string> {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  const wrong = (key: number, words: string): void => void (rows[key] ??= words);
  for (const row of values.rows) {
    const name = row.name.trim();
    if (name === "" && row.value === "") continue;
    if (name === "") wrong(row.key, `Name each ${what}, or remove its row.`);
    else if (!(what === "variable" ? /^[A-Za-z_]\w{0,127}$/ : /^[!#$%&'*+.^`|~\w-]{1,100}$/).test(name)) wrong(row.key, `${name} is not a name a ${what} can have.`);
    else if (seen.has(what === "header" ? name.toLowerCase() : name)) wrong(row.key, `${name} is there twice.`);
    else if (row.value === "") wrong(row.key, `Type a value for ${name}, or remove its row.`);
    seen.add(what === "header" ? name.toLowerCase() : name);
    out.push([name, row.value]);
  }
  return Object.fromEntries(out);
}

/** A new server whole; of an old one only what was changed. */
export function bodyOf(form: Form, server: Server | null, agentId?: string): { body: ServerBody } | { error: string; faults: Faults } {
  const before = formOf(server);
  const body: ServerBody = {};
  const faults: Faults = {};
  const name = form.name.trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name) || name.toLowerCase() === "reemoat") faults.name = "A name is 1 to 40 letters, digits, - or _, and not reemoat.";
  if (server === null) {
    body.kind = form.kind;
    if (agentId !== undefined) body.agentId = agentId;
  }
  if (server === null || name !== server.name) body.name = name;
  const values = form.kind === "command" ? form.env : form.headers;
  const rows: Record<number, string> = {};
  const record = values.replace ? recordOf(values, form.kind === "command" ? "variable" : "header", rows) : null;
  if (Object.keys(rows).length > 0) faults.rows = rows;
  const sent = record !== null && (server !== null || Object.keys(record).length > 0) ? record : null;
  if (form.kind === "command") {
    if (form.command.trim() === "") faults.command = "Say which command to run.";
    if (server === null || form.command !== before.command) body.command = form.command.trim();
    if (server === null || form.args !== before.args) body.args = argsOf(form.args);
    if (sent !== null) body.env = sent;
  } else {
    if (form.url.trim() === "") faults.url = "Give the address.";
    if (server === null || form.url !== before.url) body.url = form.url.trim();
    if (sent !== null) body.headers = sent;
  }
  const first = faults.name ?? faults.rows?.[Number(Object.keys(faults.rows)[0])] ?? faults.command ?? faults.url;
  return first === undefined ? { body } : { error: first, faults };
}

/** One server as a configuration spells it. */
export interface Pasted {
  name: string;
  kind: ServerKind;
  command: string;
  args: string;
  url: string;
  values: [string, string][];
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const scalar = (value: unknown): value is string | number | boolean => ["string", "number", "boolean"].includes(typeof value);
const serverLike = (value: unknown): value is Record<string, unknown> => object(value) && (typeof value["command"] === "string" || typeof value["url"] === "string");

function pastedOne(name: string, held: Record<string, unknown>): Pasted | string {
  const remote = typeof held["url"] === "string";
  const args = held["args"] ?? [];
  if (!remote && (!Array.isArray(args) || !args.every(scalar))) return "args is a list of words.";
  const pairs = (remote ? held["headers"] : held["env"]) ?? {};
  if (!object(pairs) || !Object.values(pairs).every(scalar)) return "The values have to be text.";
  return {
    name,
    kind: remote ? "remote" : "command",
    command: remote ? "" : String(held["command"]),
    args: remote ? "" : (args as unknown[]).map(String).join("\n"),
    url: remote ? String(held["url"]) : "",
    values: Object.entries(pairs).map(([key, value]) => [key, String(value)]),
  };
}

/** A bare server, a named one, or the `mcpServers` wrapper; a string says what is wrong. Nothing typed is in the words. */
export function pastedOf(text: string): Pasted[] | string {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return "That is not JSON.";
  }
  if (!object(read)) return "That is not a server's configuration.";
  const wrapped = read["mcpServers"] ?? read["servers"];
  const held: [string, unknown][] = object(wrapped) ? Object.entries(wrapped) : serverLike(read) ? [["", read]] : Object.entries(read);
  if (held.length === 0 || !held.every(([, one]) => serverLike(one))) return "No command or address in it.";
  const out: Pasted[] = [];
  for (const [name, one] of held) {
    const made = pastedOne(name, one as Record<string, unknown>);
    if (typeof made === "string") return made;
    out.push(made);
  }
  return out;
}

const host = (url: string): string | null => {
  try {
    return new URL(url.trim()).host;
  } catch {
    // Still being typed.
    return null;
  }
};

/** The held headers go nowhere else, so a new host loses them unless they are typed again. */
export function dropsHeaders(form: Form, server: Server | null): boolean {
  if (server === null || form.headers.replace || (server.headerKeys ?? []).length === 0) return false;
  const next = host(form.url);
  return next !== null && next !== host(server.url ?? "");
}

export function refusalWords(cause: unknown): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  if (cause.code === "secrets_not_configured") return "This team server has no key to keep secrets under, so no address or value can be saved. Whoever runs it has to set one.";
  if (cause.code === "address_not_allowed") return "That address is not allowed. It has to be a public https address that the team server can reach.";
  if (cause.code === "name_taken") return "Another server here has that name. Choose another one.";
  if (cause.code === "too_many_servers") return "No more fit: an agent takes 10 servers, and a workspace's library 500.";
  if (cause.code === "revision_conflict") return "It has changed since you read it.";
  if (cause.code === "not_found") return "It is not there any more.";
  if (cause.code === "forbidden" && cause.message.includes("secrets")) return "This one holds secrets and runs on the machine, so only the workspace's owner or an admin may give it.";
  return errorText(cause);
}
