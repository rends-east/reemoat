export interface KindOffer {
  kind: string;
  connect: "keys" | "qr" | "both";
  keys: string[];
  filesOut: boolean;
}

export interface Bot {
  id: string;
  kind: string;
  agentId: string;
  name: string;
  handle: string;
  status: "active" | "revoked" | "expired";
  groups: boolean;
  link: "connected" | "connecting" | "failing";
  problem: string | null;
  installedBy: string;
  linked: boolean;
  may: { remove: boolean; groups: boolean };
  /** Null until a first message came through it. */
  firstMessageAt?: number | null;
  waitingFirstMessage?: boolean;
}

export interface Messengers {
  configured: boolean;
  kinds: KindOffer[];
  bots: Bot[];
}

export interface AccountLink {
  id: string;
  botId: string;
  accountName: string;
  at: number;
}

export interface Conversation {
  id: string;
  title: string;
  group: boolean;
  count: number;
  lastAt: number;
}

export interface SigninStart {
  signinId: string;
  qr: string;
  expiresAt: number;
}

export interface SigninState {
  status: "waiting" | "scanned" | "done" | "error";
  botId?: string;
  error?: string;
}

export interface Channel {
  kind: string;
  botId: string;
  group: boolean;
  /** False once the messenger's talk has moved on to a newer chat. */
  current: boolean;
}
