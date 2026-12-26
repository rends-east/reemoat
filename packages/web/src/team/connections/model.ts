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
  json: string;
}

export const snippets = (address: string): Snippets => ({
  command: `claude mcp add --transport http reemoat ${address}`,
  json: JSON.stringify({ mcpServers: { reemoat: { type: "http", url: address } } }, null, 2),
});

const OUTCOME: Record<string, string> = { ok: "done", error: "failed", denied: "refused" };

export const callWords = (entry: { tool: string; write: boolean; outcome: string }): string => `${entry.tool} · ${entry.write ? "write" : "read"} · ${OUTCOME[entry.outcome] ?? entry.outcome}`;
