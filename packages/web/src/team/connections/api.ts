import { call } from "../api";
import { askedFields, type Access, type Asked } from "./model";

export interface ConsentScreen {
  client: { name: string };
  redirectUri: string;
  access: Access;
  workspaces: { id: string; slug: string; name: string }[];
  pinned: string | null;
  denyTo: string;
}

export interface Connection {
  id: string;
  client: string;
  access: Access;
  connectedAt: number;
  usedAt: number | null;
  workspace?: { id: string; slug: string; name: string };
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
  reason: string | null;
  targetId: string | null;
  workspaceId: string | null;
}

export interface CallPage {
  entries: CallEntry[];
  next: number | null;
  clients: string[];
}

export interface LogAsk {
  writes?: boolean;
  failed?: boolean;
  client?: string;
}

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
