/** The words and the addresses of programs connected from outside; no React, so the checks can run it. */
export type Access = "ro" | "rw";

export interface Asked {
  clientId: string;
  redirectUri: string;
  responseType: string;
  challenge: string;
  method: string;
  scope: string;
  state: string;
  resource: string;
}

export const CONSENT_PATH = "/oauth/authorize";

const PARAMS: Record<keyof Asked, string> = {
  clientId: "client_id",
  redirectUri: "redirect_uri",
  responseType: "response_type",
  challenge: "code_challenge",
  method: "code_challenge_method",
  scope: "scope",
  state: "state",
  resource: "resource",
};

/** Null on any other address; a parameter left out stays empty, for the server to refuse. */
export function readAsked(pathname: string, search: string): Asked | null {
  if (pathname.replace(/\/+$/, "") !== CONSENT_PATH) return null;
  const query = new URLSearchParams(search);
  return Object.fromEntries(Object.entries(PARAMS).map(([key, name]) => [key, query.get(name) ?? ""])) as unknown as Asked;
}

/** The request as the server's routes name it; an empty one is left out. */
export const askedFields = (asked: Asked): Record<string, string> =>
  Object.fromEntries(Object.entries(PARAMS).flatMap(([key, name]) => (asked[key as keyof Asked] === "" ? [] : [[name, asked[key as keyof Asked]]])));

export const ACCESS_WORDS: Record<Access, string> = { ro: "Read", rw: "Read and write" };

const NEVER = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:", "about:"]);

/** Whether the page may send the browser there; the server refuses the same kinds at registration. */
export function safeReturn(address: string): boolean {
  try {
    return !NEVER.has(new URL(address).protocol);
  } catch {
    return false;
  }
}

/** What a registration or a consent was refused for. */
export function consentRefusal(code: string, message: string): string {
  switch (code) {
    case "unknown_client":
      return "This server does not know the program. Start connecting again from the program.";
    case "invalid_redirect_uri":
      return "The program asked to be answered at an address it did not register, so nothing is sent there.";
    case "session_required":
      return "Sign in with your name and password to connect a program.";
    case "mcp_not_configured":
      return "This server has no public address set for programs outside.";
    default:
      return message;
  }
}

export interface Snippets {
  command: string;
  codex: string;
  cursor: string;
  json: string;
}

const file = (server: object): string => JSON.stringify({ mcpServers: { reemoat: server } }, null, 2);

export const snippets = (address: string): Snippets => ({
  command: `claude mcp add --transport http reemoat ${address}`,
  codex: `[mcp_servers.reemoat]\nurl = "${address}"`,
  cursor: file({ url: address }),
  json: file({ type: "http", url: address }),
});

/** A new key as it is used: the command line's two variables, or for the tools alone a set-up with the key in it. */
export function keyUse(everything: boolean, server: string, address: string, key: string): string {
  return everything ? `export REEMOAT_SERVER=${server}\nexport REEMOAT_API_KEY=${key}` : file({ type: "http", url: address, headers: { Authorization: `Bearer ${key}` } });
}

const TOOL_WORDS: Record<string, string> = {
  list_workspaces: "List workspaces", search: "Search", get_project: "Read a project", list_tasks: "List tasks", get_task: "Read a task",
  list_docs: "List documents", get_doc: "Read a document", list_agents: "List agents", list_members: "List members", create_task: "Create a task",
  update_task: "Change a task", add_comment: "Add a comment", create_doc: "Create a document", edit_doc: "Edit a document", "resources/read": "Read a resource",
};

/** What was asked, in words; a tool this page does not know keeps its own name. */
export const toolWords = (tool: string): string => TOOL_WORDS[tool] ?? tool;

export const callWords = (entry: { tool: string; outcome: string; write?: boolean }): string => `${toolWords(entry.tool)}${entry.outcome === "denied" ? " · refused" : entry.outcome === "error" ? " · failed" : ""}`;

export type LogShown = "all" | "writes" | "failed";
