import { call } from "../api";
import { askedFields, type Access, type Asked } from "./model";

export interface ConsentScreen {
  client: { name: string };
  redirectUri: string;
  /** What the program asked for, which is what is preset. */
  access: Access;
  workspaces: { id: string; slug: string; name: string }[];
  /** The one workspace the program came for, by its address. */
  pinned: string | null;
  denyTo: string;
}

export interface Connection {
  id: string;
  client: string;
  access: Access;
  connectedAt: number;
  usedAt: number | null;
  /** On one's own list. */
  workspace?: { id: string; slug: string; name: string };
  /** On the workspace's list. */
  person?: { id: string; name: string };
}

export interface CallEntry {
  id: number;
  at: number;
  person: { id: string; name: string };
  client: string;
  tool: string;
  write: boolean;
  outcome: "ok" | "error" | "denied";
  /** Why it failed or was refused, where the server knows. */
  reason: string | null;
  targetId: string | null;
  workspaceId: string | null;
}

export interface CallPage {
  entries: CallEntry[];
  next: number | null;
  /** The programs of the whole window, whatever is filtered. */
  clients: string[];
}

export interface LogAsk {
  writes?: boolean;
  failed?: boolean;
  client?: string;
}

/** `w` null is one's own; otherwise the workspace's, for its owner and admins. */
export interface ConnectionsApi {
  screen(asked: Asked): Promise<ConsentScreen>;
  allow(asked: Asked, workspace: string, access: Access): Promise<{ redirectTo: string }>;
  list(w: string | null): Promise<{ address: string | null; connections: Connection[] }>;
  end(w: string | null, id: string): Promise<void>;
  log(w: string | null, before: number | null, only?: LogAsk): Promise<CallPage>;
}

const enc = encodeURIComponent;

export function realConnections(): ConnectionsApi {
  const at = (w: string | null, rest = ""): string => `${w === null ? "" : `/workspaces/${enc(w)}`}/connections${rest}`;
  return {
    screen: (asked) => call("GET", `/oauth/authorize?${new URLSearchParams(askedFields(asked)).toString()}`),
    allow: (asked, workspace, access) => call("POST", "/oauth/authorize", { ...askedFields(asked), workspace, access }),
    list: async (w) => ({ address: null, ...(await call<{ address?: string | null; connections: Connection[] }>("GET", at(w))) }),
    end: (w, id) => call("DELETE", at(w, `/${enc(id)}`)),
    log: (w, before, only = {}) => {
      const query = new URLSearchParams({
        ...(before !== null && { before: String(before) }),
        ...(only.writes === true && { action: "write" }),
        ...(only.failed === true && { outcome: "failed" }),
        ...(only.client !== undefined && { client: only.client }),
      }).toString();
      return call("GET", at(w, `/log${query === "" ? "" : `?${query}`}`));
    },
  };
}
