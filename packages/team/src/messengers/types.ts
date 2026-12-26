/** What one messenger's file says of itself and does; every decision about people, chats and runs is the core's. */

export interface Caps {
  /** The size of one piece of an answer; null for a messenger that takes it whole. */
  limit: number | null;
  unit: "chars" | "bytes";
  /** Pieces say "(1/3)". */
  numbered: boolean;
  filesOut: boolean;
  /** The largest file taken in, images apart where they differ, and how many of one message. */
  filesIn: { max: number; image?: number; count?: number };
  saysRefused: boolean;
  saysAway: boolean;
  saysFailed: boolean;
  saysUnknown: boolean;
  saysUnsupported: boolean;
  saysFileFailed: boolean;
  /** How many times an explicit "too often" is waited out. */
  retryLimited: number;
  progress: boolean;
  /** How many steps a progress view holds, and whether only the machine's owner, in private, is shown it. */
  steps: number;
  stepsForOwner: boolean;
  /** A group's last words go with a question: those the bot saw, or those `history` fetches. */
  recent: "seen" | "fetched" | null;
  /** Writing over what was already sent cannot say it twice, so it may be tried again. */
  rewrites: boolean;
  /** An open sign has to be closed with words when there is no answer. */
  closing: boolean;
  keepsLinksOnNewBot: boolean;
  /** Saved keys do not prove events arrive: the bot waits for a first message and says so. */
  awaitsFirst?: boolean;
  /** `team:user` linked at one bot of a workspace is linked at its others. */
  sharedAccounts: boolean;
  /** The sign has to be shown again this often. */
  signEveryMs?: number;
}

export type FaultCode = "keys_rejected" | "unreachable" | "rate_limited" | "refused" | "unknown" | "expired" | "webhook_set" | "too_large" | "conflict" | "garbage";

/** The only error that leaves an adapter: a code, never an address, a key or a messenger's own words. */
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
  /** The adapter's own state: an offset, a buffer; `save` keeps it for the next start. */
  cursor: string | null;
  save(cursor: string): Promise<void>;
  /** The connection stands. */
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
  /** Written by the bot itself. */
  own: boolean;
  forwarded: boolean;
  /** The person picked words of it out. */
  picked: boolean;
}

export interface Incoming {
  id: string;
  conversation: string;
  thread: string | null;
  /** Opaque: what `send` needs to answer this message. */
  replyTo: string | null;
  group: boolean;
  account: string;
  accountName: string;
  fromBot: boolean;
  addressed: boolean;
  /** The person's own words, the bot's mention stripped. */
  text: string;
  quote?: Quote;
  files: FileRef[];
  unsupported?: string;
  /** Typed as the messenger's own command. */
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
  /** A sign or a progress message to write this into instead of sending anew. */
  into?: string | null;
  /** What was asked, for a messenger that quotes it above a group's answer. */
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
  /** Kept sealed beside the keys. */
  more?: Record<string, string>;
}

export interface SigninState {
  status: "waiting" | "scanned" | "done" | "error";
  keys?: Record<string, string>;
  /** Who scanned, where the messenger says: they are linked to whoever began. */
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
  /** Pasted keys that may be left out. */
  optional?: string[];
  /** Keys whose values are never to be seen again. */
  secret: string[];
  /** Who may connect and revoke besides the workspace's owner and admins: the agent's owner too. */
  agentOwnerConnects: boolean;
  caps: Caps;
  identify(keys: Record<string, string>, api: string | null): Promise<Identity>;
  /** Runs until `signal`; `take` returning is what may be acknowledged, its throwing is what may not. */
  listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void>;
  send(bot: Bot, to: Address, piece: Piece): Promise<string>;
  sendFile?(bot: Bot, to: Address, file: Upload): Promise<string>;
  /** A mark that work is under way; answers what takes it off again. */
  sign?(bot: Bot, to: Address, on: boolean, ref: string | null, done: boolean): Promise<string | null>;
  progress?(bot: Bot, to: Address, view: Progress, ref: string | null): Promise<string>;
  remove?(bot: Bot, to: Address, ref: string): Promise<void>;
  /** A name beside the bytes, where only the download tells it. */
  fetchFile(bot: Bot, ref: string, max: number): Promise<Buffer | { bytes: Buffer; name: string }>;
  signin?: (region: string | null, api: string | null) => Promise<Signin>;
  /** Where the messenger keeps a talk's past and the bot may read it. */
  history?(bot: Bot, at: { conversation: string; thread: string | null }, limit: number): Promise<Past[]>;
}
