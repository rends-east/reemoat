export interface Caps {
  limit: number | null;
  unit: "chars" | "bytes";
  numbered: boolean;
  filesOut: boolean;
  filesIn: { max: number; image?: number; count?: number };
  saysRefused: boolean;
  saysAway: boolean;
  saysFailed: boolean;
  saysUnknown: boolean;
  saysUnsupported: boolean;
  saysFileFailed: boolean;
  retryLimited: number;
  progress: boolean;
  steps: number;
  stepsForOwner: boolean;
  recent: "seen" | "fetched" | null;
  rewrites: boolean;
  closing: boolean;
  keepsLinksOnNewBot: boolean;
  awaitsFirst?: boolean;
  sharedAccounts: boolean;
  signEveryMs?: number;
}

export type FaultCode = "keys_rejected" | "unreachable" | "rate_limited" | "refused" | "unknown" | "expired" | "webhook_set" | "too_large" | "conflict" | "garbage";

export class Fault extends Error {
  constructor(
    readonly code: FaultCode,
    readonly retryAfterMs = 0,
  ) {
    super(`a messenger: ${code}`);
  }
}

export interface Bot {
  id: string;
  botKey: string;
  name: string;
  handle: string;
  keys: Record<string, string>;
  api: string | null;
  cursor: string | null;
  save(cursor: string): Promise<void>;
  ready(): void;
}

export interface FileRef {
  ref: string;
  name: string;
  kind: "image" | "file" | "audio" | "video";
  size?: number;
}

export interface Quote {
  name: string;
  account: string | null;
  text: string;
  own: boolean;
  forwarded: boolean;
  picked: boolean;
}

export interface Incoming {
  id: string;
  conversation: string;
  thread: string | null;
  replyTo: string | null;
  group: boolean;
  account: string;
  accountName: string;
  fromBot: boolean;
  addressed: boolean;
  text: string;
  quote?: Quote;
  files: FileRef[];
  unsupported?: string;
  slash?: boolean;
  title?: string;
}

export type Event = Incoming | { moved: { from: string; to: string } };

export type Take = (event: Event) => Promise<void>;

export interface Address {
  conversation: string;
  thread: string | null;
  replyTo: string | null;
  group: boolean;
}

export interface Piece {
  text: string;
  into?: string | null;
  asked?: { name: string; text: string };
}

export interface Upload {
  name: string;
  type: string;
  bytes: Buffer;
}

export interface Progress {
  text: string;
  steps: string[];
  seconds: number;
}

export interface Identity {
  botKey: string;
  name: string;
  handle: string;
  more?: Record<string, string>;
}

export interface SigninState {
  status: "waiting" | "scanned" | "done" | "error";
  keys?: Record<string, string>;
  account?: { account: string; address: string; name: string };
  error?: string;
}

export interface Signin {
  qr: string;
  expiresAt: number;
  poll(signal: AbortSignal): Promise<SigninState>;
}

export interface Past {
  account: string;
  name: string;
  text: string;
  own: boolean;
  at: number;
}

export interface Adapter {
  kind: string;
  connect: "keys" | "qr" | "both";
  keys: string[];
  optional?: string[];
  secret: string[];
  agentOwnerConnects: boolean;
  caps: Caps;
  identify(keys: Record<string, string>, api: string | null): Promise<Identity>;
  listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void>;
  send(bot: Bot, to: Address, piece: Piece): Promise<string>;
  sendFile?(bot: Bot, to: Address, file: Upload): Promise<string>;
  sign?(bot: Bot, to: Address, on: boolean, ref: string | null, done: boolean): Promise<string | null>;
  progress?(bot: Bot, to: Address, view: Progress, ref: string | null): Promise<string>;
  remove?(bot: Bot, to: Address, ref: string): Promise<void>;
  fetchFile(bot: Bot, ref: string, max: number): Promise<Buffer | { bytes: Buffer; name: string }>;
  signin?: (region: string | null, api: string | null) => Promise<Signin>;
  history?(bot: Bot, at: { conversation: string; thread: string | null }, limit: number): Promise<Past[]>;
}
