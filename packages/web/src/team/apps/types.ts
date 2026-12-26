import type { ServerLink } from "../tools/types";

export const APP_CLASSES = ["read", "write", "send", "delete", "share"] as const;
export type AppClass = (typeof APP_CLASSES)[number];
export type AppRules = Record<AppClass, "allow" | "block">;
export type AccountScope = "personal" | "team";
export type AppLevel = "read" | "write";

/** `url`, `clientId` and `clientSecretSet` come only to who may edit it or is asked to accept it. */
export interface App {
  id: string;
  name: string;
  kind: "app";
  content: number;
  agents: number;
  url?: string | null;
  clientId?: string | null;
  clientSecretSet?: boolean;
}

export interface AppBody {
  name?: string;
  url?: string;
  clientId?: string;
  clientSecret?: string;
}

/** `agents` and `rules` are left out of the workspace's own account for who is not its staff. */
export interface Account {
  id: string;
  serverId: string;
  scope: AccountScope;
  userId: string | null;
  state: "active" | "expired" | "revoked";
  connectedAt: number;
  agents?: string[];
  rules?: AppRules;
}

export interface AppCall {
  agentId: string;
  runId: string | null;
  server: string;
  tool: string;
  class: AppClass;
  outcome: "ok" | "error" | "blocked" | "rate_limited";
  at: number;
}

export type AppLink = ServerLink & { scope: AccountScope; level: AppLevel };

export interface TaskRequest {
  id: string;
  serverId: string;
  server: string;
  agentId: string;
  initiator: string;
  scope: AccountScope;
  note: string;
  state: "pending" | "approved" | "rejected" | "expired" | "cancelled";
  reason: string | null;
}
