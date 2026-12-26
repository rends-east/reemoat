import type { LinkState } from "../skills/types";

export type ServerKind = "command" | "remote";

/** `command`, `args` and `url` are there only for who may edit it, or is asked to accept it. No value of env or header ever is. */
export interface Server {
  id: string;
  name: string;
  kind: ServerKind | "app";
  agentId: string | null;
  content: number;
  agents: number;
  command?: string;
  args?: string[];
  envKeys?: string[];
  url?: string | null;
  headerKeys?: string[];
}

export interface ServerLink {
  agentId: string;
  serverId: string;
  name: string;
  enabled: boolean;
  state: LinkState;
  content: number;
  accepted: number | null;
  /** Of an app alone. */
  scope?: "personal" | "team";
  level?: "read" | "write";
}

export interface ServerBody {
  name?: string;
  kind?: ServerKind;
  agentId?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}
