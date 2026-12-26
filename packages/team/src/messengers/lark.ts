import { WebSocket, type RawData } from "ws";
import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Past, type Quote, type Signin, type SigninState, type Take } from "./types.js";

/** Lark and Feishu: an app made by a scanned code, events on a socket of protobuf frames. A socket address holds a ticket, so no error of `ws` is passed on. */

const CLOUDS = {
  feishu: { open: "https://open.feishu.cn", accounts: "https://accounts.feishu.cn", hosts: ".feishu.cn" },
  lark: { open: "https://open.larksuite.com", accounts: "https://accounts.larksuite.com", hosts: ".larksuite.com" },
};
type Region = keyof typeof CLOUDS;

const CALL_MS = 10_000;
const FILE_MS = 60_000;
const REPLY_MAX = 10 * 1024 * 1024;
const IMAGE_OUT_MAX = 10 * 1024 * 1024;
const FILE_OUT_MAX = 30 * 1024 * 1024;
const FILE_IN_MAX = 100 * 1024 * 1024;
/** An event unanswered for three seconds is sent again, so what is looked up for it has less. */
const LOOK_MS = 2_000;
const SILENCE_MS = 6 * 60_000;
const PING_S = 120;
const PARTS_MS = 5_000;
const TABLES = 4;
const BUNDLE = 100;

const TOKEN_GONE = new Set([99991661, 99991663, 99991665, 99991671]);
const TOO_OFTEN = new Set([99991400, 230020]);
/** The message to reply to is recalled, deleted, hidden or takes no thread. */
const NO_REPLY = new Set([230011, 230019, 230050, 230071, 230072, 230110]);
const BAD_CARD = new Set([230025, 230099]);

const regionOf = (keys: Record<string, string>): Region => (keys["region"] === "lark" ? "lark" : "feishu");
const baseOf = (api: string | null, region: Region, part: "open" | "accounts" = "open"): string => (api ?? CLOUDS[region][part]).replace(/\/+$/, "");

/** A code is read here to tell one refusal from another, and goes no further. */
class Refused extends Fault {
  constructor(readonly lark: number) {
    super("refused");
  }
}

async function capped(response: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (response.body as AsyncIterable<Uint8Array> | null) ?? []) {
    size += chunk.length;
    if (size > max) throw new Fault("too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function json(raw: Buffer | string): any {
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

async function request(url: string, init: RequestInit, ms: number, max = REPLY_MAX, signal?: AbortSignal): Promise<{ response: Response; raw: Buffer }> {
  const limit = AbortSignal.timeout(ms);
  try {
    const response = await fetch(url, { ...init, redirect: "error", signal: signal === undefined ? limit : AbortSignal.any([limit, signal]) });
    return { response, raw: await capped(response, max) };
  } catch (error) {
    throw error instanceof Fault ? error : new Fault("unknown");
  }
}

function failure(response: Response, read: any): Fault {
  const code = Number(read?.code);
  if (response.status === 429 || TOO_OFTEN.has(code)) return new Fault("rate_limited", Math.max(1, Number(response.headers.get("x-ogw-ratelimit-reset")) || 1) * 1_000);
  if (response.status >= 500) return new Fault("unknown");
  if (Number.isInteger(code) && code !== 0) return new Refused(code);
  return response.status >= 400 ? new Refused(response.status) : new Fault("garbage");
}

const tokens = new Map<string, { token: string; until: number }>();
const tokenKey = (api: string | null, keys: Record<string, string>): string => `${baseOf(api, regionOf(keys))}\n${keys["app_id"]}\n${keys["app_secret"]}`;

async function tokenOf(api: string | null, keys: Record<string, string>): Promise<string> {
  const key = tokenKey(api, keys);
  const held = tokens.get(key);
  if (held !== undefined && held.until > Date.now()) return held.token;
  const { response, raw } = await request(
    `${baseOf(api, regionOf(keys))}/open-apis/auth/v3/tenant_access_token/internal`,
    { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ app_id: keys["app_id"], app_secret: keys["app_secret"] }) },
    CALL_MS,
  );
  const read = json(raw);
  if (read?.code !== 0 || typeof read.tenant_access_token !== "string") {
    const fault = failure(response, read);
    throw fault instanceof Refused ? new Fault("keys_rejected") : fault;
  }
  if (tokens.size > 1_000) tokens.clear();
  tokens.set(key, { token: read.tenant_access_token, until: Date.now() + Math.max(60, (Number(read.expire) || 7_200) - 180) * 1_000 });
  return read.tenant_access_token;
}

interface Sent {
  body?: unknown;
  form?: FormData;
  ms?: number;
  /** A file's bytes come back, not JSON. */
  max?: number;
}

/** One call with the app's token, made again once if the token had run out. */
async function call(api: string | null, keys: Record<string, string>, method: string, path: string, sent: Sent = {}): Promise<any> {
  for (let again = true; ; again = false) {
    const token = await tokenOf(api, keys);
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (sent.body !== undefined) headers["content-type"] = "application/json; charset=utf-8";
    const body = sent.form ?? (sent.body === undefined ? null : JSON.stringify(sent.body));
    const { response, raw } = await request(`${baseOf(api, regionOf(keys))}/open-apis/${path}`, { method, headers, body }, sent.ms ?? CALL_MS, sent.max);
    const binary = sent.max !== undefined && response.ok && !String(response.headers.get("content-type")).startsWith("application/json");
    if (binary) return raw;
    const read = json(raw);
    if (response.ok && read?.code === 0) return sent.max === undefined ? read : raw;
    if (again && TOKEN_GONE.has(Number(read?.code))) {
      tokens.delete(tokenKey(api, keys));
      continue;
    }
    // A file that is itself JSON has no `code` of ours.
    if (sent.max !== undefined && response.ok && read?.code === undefined) return raw;
    throw failure(response, read);
  }
}

interface Field {
  no: number;
  value: bigint | Buffer;
}

function varint(value: bigint): Buffer {
  const out: number[] = [];
  let left = BigInt.asUintN(64, value);
  do {
    out.push(Number(left & 127n) | (left > 127n ? 128 : 0));
    left >>= 7n;
  } while (left > 0n);
  return Buffer.from(out);
}

/** Protobuf as far as a frame needs it: varints and length-delimited fields. */
export function decode(bytes: Buffer): Field[] {
  let at = 0;
  const number = (): bigint => {
    let value = 0n;
    for (let shift = 0n; shift < 70n; shift += 7n) {
      const byte = bytes[at++];
      if (byte === undefined) break;
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
    throw new Fault("garbage");
  };
  const fields: Field[] = [];
  while (at < bytes.length) {
    const tag = number();
    const no = Number(tag >> 3n);
    const wire = Number(tag & 7n);
    if (wire === 0) fields.push({ no, value: number() });
    else if (wire === 2) {
      const length = Number(number());
      if (length > bytes.length - at) throw new Fault("garbage");
      fields.push({ no, value: bytes.subarray(at, (at += length)) });
    } else throw new Fault("garbage");
  }
  return fields;
}

export function encode(fields: Field[]): Buffer {
  return Buffer.concat(
    fields.flatMap(({ no, value }) => (typeof value === "bigint" ? [varint(BigInt(no << 3)), varint(value)] : [varint(BigInt((no << 3) | 2)), varint(BigInt(value.length)), value])),
  );
}

/** Frame: 1 SeqID, 2 LogID, 3 service, 4 method, 5 headers, 6..7 encoding and type, 8 payload, 9 LogIDNew. */
export const header = (key: string, value: string): Field => ({ no: 5, value: encode([{ no: 1, value: Buffer.from(key) }, { no: 2, value: Buffer.from(value) }]) });

export function headersOf(frame: Field[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const field of frame) {
    if (field.no !== 5 || typeof field.value === "bigint") continue;
    const pair = decode(field.value);
    out.set(String(pair.find((one) => one.no === 1)?.value ?? ""), String(pair.find((one) => one.no === 2)?.value ?? ""));
  }
  return out;
}

const numberIn = (frame: Field[], no: number): number => Number(frame.find((one) => one.no === no)?.value ?? 0n);
const bytesIn = (frame: Field[], no: number): Buffer => {
  const found = frame.find((one) => one.no === no)?.value;
  return Buffer.isBuffer(found) ? found : Buffer.alloc(0);
};

async function endpoint(bot: Bot, signal: AbortSignal): Promise<{ url: string; service: number; ping: number }> {
  const region = regionOf(bot.keys);
  const { response, raw } = await request(
    `${baseOf(bot.api, region)}/callback/ws/endpoint`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ AppID: bot.keys["app_id"], AppSecret: bot.keys["app_secret"], ClientAssertion: "" }) },
    CALL_MS,
    REPLY_MAX,
    signal,
  );
  const read = json(raw);
  if (read === null) throw new Fault(response.ok ? "garbage" : "unknown");
  if (read.code !== 0) {
    if (read.code === 403 || read.code === 514) throw new Fault("keys_rejected");
    throw new Fault(read.code === 1000040350 ? "conflict" : "unreachable");
  }
  let url: URL;
  try {
    url = new URL(String(read.data?.URL));
  } catch {
    throw new Fault("garbage");
  }
  // Only the messenger's own hosts over TLS; a test's stand-in is its own host.
  const known = bot.api === null ? url.protocol === "wss:" && url.hostname.endsWith(CLOUDS[region].hosts) : url.host === new URL(bot.api).host;
  if (!known) throw new Fault("refused");
  return { url: url.href, service: Number(url.searchParams.get("service_id")) || 0, ping: Number(read.data?.ClientConfig?.PingInterval) || PING_S };
}

/** One socket from opening to its end; resolves only when asked to stop. */
function connected(bot: Bot, at: { url: string; service: number; ping: number }, take: (payload: Buffer) => Promise<void>, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(at.url, { followRedirects: false, handshakeTimeout: CALL_MS, maxPayload: REPLY_MAX });
    const parts = new Map<string, { found: Buffer[]; until: number }>();
    let every = at.ping;
    let pinging: NodeJS.Timeout | undefined;
    let silent: NodeJS.Timeout | undefined;
    let queue = Promise.resolve();
    let over = false;
    const end = (fault: Fault | null): void => {
      if (over) return;
      over = true;
      clearInterval(pinging);
      clearTimeout(silent);
      signal.removeEventListener("abort", stop);
      socket.terminate();
      if (fault === null) resolve();
      else reject(fault);
    };
    const stop = (): void => end(null);
    const heard = (): void => {
      clearTimeout(silent);
      silent = setTimeout(() => end(new Fault("unreachable")), Math.min(SILENCE_MS, every * 3_000));
    };
    const ping = (): void => {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send(encode([{ no: 1, value: 0n }, { no: 2, value: 0n }, { no: 3, value: BigInt(at.service) }, { no: 4, value: 0n }, header("type", "ping")]));
    };
    const pinged = (): void => {
      clearInterval(pinging);
      pinging = setInterval(ping, every * 1_000);
    };

    const event = async (frame: Field[], payload: Buffer): Promise<void> => {
      if (over) return;
      const from = Date.now();
      let code = 200;
      try {
        await take(payload);
      } catch {
        // Not acknowledged, so it comes again.
        code = 500;
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      const kept = frame.filter((one) => one.no !== 8);
      socket.send(encode([...kept, header("biz_rt", String(Date.now() - from)), { no: 8, value: Buffer.from(JSON.stringify({ code, headers: null, data: null })) }]));
    };

    const received = (data: RawData, binary: boolean): void => {
      if (!binary) throw new Fault("garbage");
      const frame = decode(data as Buffer);
      if (frame.every((one) => one.no !== 4)) throw new Fault("garbage");
      const headers = headersOf(frame);
      let payload = bytesIn(frame, 8);
      if (numberIn(frame, 4) === 0) {
        if (headers.get("type") !== "pong" || payload.length === 0) return;
        const wanted = Number(json(payload)?.PingInterval);
        if (wanted > 0 && wanted !== every) {
          every = wanted;
          pinged();
          heard();
        }
        return;
      }
      const sum = Number(headers.get("sum") ?? 1);
      if (sum > 1) {
        const seq = Number(headers.get("seq"));
        const id = headers.get("message_id") ?? "";
        if (!Number.isInteger(seq) || seq < 0 || seq >= sum || sum > 1_000) return;
        for (const [key, one] of parts) if (one.until < Date.now() || parts.size > 100) parts.delete(key);
        const held = parts.get(id) ?? { found: [], until: 0 };
        held.found[seq] = payload;
        held.until = Date.now() + PARTS_MS;
        parts.set(id, held);
        if (held.found.filter((one) => one !== undefined).length < sum || held.found.reduce((size, one) => size + one.length, 0) > REPLY_MAX) return;
        parts.delete(id);
        payload = Buffer.concat(held.found);
      }
      // What is no event is only acknowledged, so that it does not come again.
      const wanted = headers.get("type") === "event" ? payload : Buffer.alloc(0);
      queue = queue.then(() => event(frame, wanted)).catch(() => {});
    };

    socket.on("open", () => {
      bot.ready();
      ping();
      pinged();
      heard();
    });
    socket.on("message", (data, binary) => {
      heard();
      try {
        received(data, binary);
      } catch {
        end(new Fault("garbage"));
      }
    });
    socket.on("unexpected-response", (_request, response) => {
      const status = Number(response.headers["handshake-status"]) || response.statusCode;
      const why = Number(response.headers["handshake-autherrcode"]);
      end(new Fault(status === 403 ? "keys_rejected" : why === 1000040350 ? "conflict" : "unreachable"));
    });
    socket.on("error", () => end(new Fault("unreachable")));
    socket.on("close", () => end(new Fault("unreachable")));
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) stop();
  });
}

const cache = new Map<string, { value: string; until: number }>();

/** A name by its id, asked once in a while; `fallback` where the app may not read it. */
async function looked(bot: Bot, path: string, pick: (read: any) => unknown, fallback: string): Promise<string> {
  const key = `${tokenKey(bot.api, bot.keys)}\n${path}`;
  const held = cache.get(key);
  if (held !== undefined && held.until > Date.now()) return held.value;
  let value = fallback;
  let ms = 60 * 60_000;
  try {
    const found = pick(await call(bot.api, bot.keys, "GET", path, { ms: LOOK_MS }));
    if (typeof found === "string" && found !== "") value = found;
  } catch {
    // No right to read it, or no answer: the fallback stands for a while.
    ms = 10 * 60_000;
  }
  if (cache.size > 10_000) cache.clear();
  cache.set(key, { value, until: Date.now() + ms });
  return value;
}

const personName = (bot: Bot, id: string): Promise<string> =>
  looked(bot, `contact/v3/users/${encodeURIComponent(id)}?user_id_type=open_id`, (read) => read?.data?.user?.name, `User ${id.slice(-6)}`);
const chatName = (bot: Bot, id: string): Promise<string> => looked(bot, `im/v1/chats/${encodeURIComponent(id)}`, (read) => read?.data?.name, "");

interface Read {
  text: string;
  files: FileRef[];
  unsupported?: string;
}

/** The words of a card, whatever its shape. */
function cardText(value: any, out: string[] = [], depth = 0): string[] {
  if (depth > 12 || out.length > 200 || typeof value !== "object" || value === null) return out;
  if (value.tag === "button") return out;
  for (const [key, one] of Object.entries(value)) {
    if ((key === "content" || key === "text" || key === "title") && typeof one === "string") out.push(one);
    else cardText(one, out, depth + 1);
  }
  return out;
}

/** `named` answers what an `@_user_N` stands for. */
function contentOf(type: string, raw: unknown, messageId: string, named: (key: string) => string): Read {
  const content = json(typeof raw === "string" ? raw : "") ?? {};
  const files: FileRef[] = [];
  const file = (key: unknown, as: "image" | "file", name: string, kind: FileRef["kind"]): void => {
    if (typeof key === "string" && /^[\w-]{1,200}$/.test(key)) files.push({ ref: `${messageId}/${as}/${key}`, name, kind });
  };
  const mentioned = (text: string): string => text.replace(/@_user_\d+|@_all/g, (key) => (key === "@_all" ? "@all" : named(key)));
  const own = (name: unknown, fallback: string): string => (typeof name === "string" && name !== "" ? name : fallback);
  switch (type) {
    case "text":
      return { text: mentioned(String(content.text ?? "")), files };
    case "image":
      file(content.image_key, "image", "image.png", "image");
      return { text: "", files };
    case "file":
      file(content.file_key, "file", own(content.file_name, "file"), "file");
      return { text: "", files };
    case "audio":
      file(content.file_key, "file", "voice.opus", "audio");
      return { text: "", files };
    case "media":
      file(content.file_key, "file", own(content.file_name, "video.mp4"), "video");
      return { text: "", files };
    case "post": {
      const lines: string[] = typeof content.title === "string" && content.title !== "" ? [content.title] : [];
      for (const line of Array.isArray(content.content) ? content.content : []) {
        let words = "";
        for (const one of Array.isArray(line) ? line : []) {
          if (one?.tag === "text" || one?.tag === "md") words += String(one.text ?? "");
          else if (one?.tag === "a") words += `[${one.text ?? one.href}](${one.href})`;
          else if (one?.tag === "at") words += String(one.user_id).startsWith("@_") ? named(String(one.user_id)) : `@${one.user_name ?? "somebody"}`;
          else if (one?.tag === "code_block") words += `\`\`\`${one.language ?? ""}\n${one.text ?? ""}\n\`\`\``;
          else if (one?.tag === "img") file(one.image_key, "image", "image.png", "image");
          else if (one?.tag === "media") file(one.file_key, "file", "video.mp4", "video");
        }
        lines.push(words);
      }
      return { text: lines.join("\n"), files };
    }
    case "interactive":
      return { text: cardText(content).join("\n"), files };
    case "merge_forward":
      return { text: "", files };
    default:
      return { text: "", files, unsupported: type.slice(0, 40) };
  }
}

const marks = (read: Read): string => [read.text, ...read.files.map((one) => `[${one.kind}: ${one.name}]`), ...(read.unsupported === undefined ? [] : [`[${read.unsupported}]`])].filter((part) => part !== "").join(" ");

const itemsOf = async (bot: Bot, id: string): Promise<any[]> => {
  const read = await call(bot.api, bot.keys, "GET", `im/v1/messages/${encodeURIComponent(id)}?user_id_type=open_id&card_msg_content_type=user_card_content`, { ms: LOOK_MS });
  return Array.isArray(read?.data?.items) ? read.data.items : [];
};

const isOwn = (bot: Bot, sender: any): boolean => sender?.sender_type === "app" && sender.id === bot.keys["app_id"];
const mentionNames = (item: any): ((key: string) => string) => (key) => `@${(Array.isArray(item?.mentions) ? item.mentions : []).find((one: any) => one?.key === key)?.name ?? "somebody"}`;

const senderName = async (bot: Bot, sender: any): Promise<string> =>
  isOwn(bot, sender) ? bot.name : sender?.sender_type === "user" && typeof sender.id === "string" ? await personName(bot, sender.id) : "a bot";

/** An item of the messages API as one line: who and what. */
async function line(bot: Bot, item: any): Promise<{ name: string; words: string; read: Read }> {
  const read = item.deleted === true ? { text: "[recalled]", files: [] } : contentOf(String(item.msg_type), item.body?.content, String(item.message_id), mentionNames(item));
  return { name: await senderName(bot, item.sender), words: marks(read), read };
}

async function bundle(bot: Bot, items: any[], id: string): Promise<Quote> {
  const inside = items.filter((one) => one?.message_id !== id);
  const lines: string[] = [];
  for (const item of inside.slice(0, BUNDLE)) {
    const one = await line(bot, item);
    lines.push(`${one.name}: ${one.words}`);
  }
  if (inside.length > BUNDLE) lines.push(`and ${inside.length - BUNDLE} more`);
  return { name: "a bundle of messages", account: null, text: lines.join("\n"), own: false, forwarded: true, picked: false };
}

const UNQUOTED: Quote = { name: "somebody", account: null, text: "[the quoted message is not available]", own: false, forwarded: false, picked: false };
/** Topics whose opening message was already quoted once. */
const opened = new Set<string>();

async function quotedOf(bot: Bot, parent: string): Promise<{ quote: Quote; files: FileRef[] }> {
  const items = await itemsOf(bot, parent);
  const item = items.find((one) => one?.message_id === parent) ?? items[0];
  if (item === undefined) return { quote: UNQUOTED, files: [] };
  if (item.msg_type === "merge_forward" && item.deleted !== true) return { quote: await bundle(bot, items, parent), files: [] };
  const one = await line(bot, item);
  const own = isOwn(bot, item.sender);
  const account = item.sender?.sender_type === "user" ? String(item.sender.id) : null;
  return { quote: { name: one.name, account, text: one.words, own, forwarded: false, picked: false }, files: one.read.files };
}

const late = <T>(work: Promise<T>, fallback: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), LOOK_MS);
    void work.catch(() => fallback).then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });

/** Null for what is not a person's new message. */
async function incoming(bot: Bot, payload: Buffer): Promise<Incoming | null> {
  const sent = json(payload);
  if (sent?.header?.event_type !== "im.message.receive_v1" || sent.header.app_id !== bot.keys["app_id"]) return null;
  const message = sent.event?.message;
  const account = sent.event?.sender?.sender_id?.open_id;
  if (typeof message?.message_id !== "string" || typeof message.chat_id !== "string" || typeof account !== "string") return null;
  const group = message.chat_type !== "p2p";
  const mentions: any[] = Array.isArray(message.mentions) ? message.mentions : [];
  const mine = (one: any): boolean => one?.id?.open_id === bot.keys["bot_open_id"];
  const addressed = !group || mentions.some(mine);
  const named = (key: string): string => {
    const found = mentions.find((one) => one?.key === key);
    return found === undefined || mine(found) ? "" : `@${found.name ?? "somebody"}`;
  };
  const type = String(message.message_type);
  const read = contentOf(type, message.content, message.message_id, named);
  const fromBot = sent.event.sender.sender_type !== "user";
  const thread = group && typeof message.thread_id === "string" && message.thread_id !== "" ? message.thread_id : null;
  let text = read.text.replace(/^[ \t]+|[ \t]+$/g, "");
  let quote: Quote | undefined;
  const files = [...read.files];
  let accountName = `User ${account.slice(-6)}`;
  let title = "";
  // Nothing is looked up for a bot, or for talk in a group that is not to us.
  if (!fromBot && addressed) {
    const parent = typeof message.parent_id === "string" && message.parent_id !== "" ? (message.parent_id as string) : null;
    const root = parent !== null && thread !== null && parent === message.root_id ? `${bot.id} ${thread}` : null;
    const repeated = root !== null && opened.has(root);
    if (root !== null) {
      if (opened.size > 5_000) opened.clear();
      opened.add(root);
    }
    let forwarded: Promise<Quote | undefined> = Promise.resolve(undefined);
    if (type === "merge_forward") forwarded = late(itemsOf(bot, message.message_id).then((items) => bundle(bot, items, message.message_id)), UNQUOTED);
    else if (type === "interactive") forwarded = Promise.resolve({ name: "a card", account: null, text, own: false, forwarded: true, picked: false });
    const [name, chat, replied, whole] = await Promise.all([
      late(personName(bot, account), accountName),
      group ? late(chatName(bot, message.chat_id), "") : Promise.resolve(""),
      parent === null || repeated ? Promise.resolve(undefined) : late(quotedOf(bot, parent), { quote: UNQUOTED, files: [] }),
      forwarded,
    ]);
    accountName = name;
    title = chat;
    if (replied !== undefined) {
      quote = replied.quote;
      files.push(...replied.files);
    }
    if (whole !== undefined) {
      quote = whole;
      text = "";
    }
  }
  return {
    id: message.message_id,
    conversation: message.chat_id,
    thread,
    replyTo: message.message_id,
    group,
    account,
    accountName,
    fromBot,
    addressed,
    text,
    files,
    ...(quote === undefined ? {} : { quote }),
    ...(read.unsupported === undefined ? {} : { unsupported: read.unsupported }),
    ...(title === "" ? {} : { title }),
  };
}

async function listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void> {
  const at = await endpoint(bot, signal);
  if (signal.aborted) return;
  await connected(
    bot,
    at,
    async (payload) => {
      const event = await incoming(bot, payload);
      if (event !== null) await take(event);
    },
    signal,
  );
}

/** Nothing written may call a whole chat by the messenger's own tag. */
const tagless = (text: string): string => text.replace(/<(?=\/?at\b)/gi, "<\u200b");

const MARKDOWN = /(^|\n)[ \t]*(#{1,6} |[-*+] |\d+\. |>|```|\|.*\|)|\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])/;

/** A card shows four tables; the rest stay as typed. A picture by address is refused, so it is a link. */
export function cardMarkdown(markdown: string): string {
  const lines = markdown.replace(/!\[([^\]\n]*)\]\(/g, (_all, label: string) => `[${label || "image"}](`).split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  let tables = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const one = lines[i] as string;
    const mark = /^\s*(`{3,}|~{3,})/.exec(one)?.[1];
    if (mark !== undefined) fence = fence === null ? mark : mark.startsWith(fence) ? null : fence;
    const next = lines[i + 1] ?? "";
    if (fence !== null || !one.trimStart().startsWith("|") || !/^[\s|:-]+$/.test(next) || !next.includes("-")) {
      out.push(one);
      continue;
    }
    const table = [one];
    while (i + 1 < lines.length && (lines[i + 1] as string).trimStart().startsWith("|")) table.push(lines[++i] as string);
    tables += 1;
    out.push(...(tables > TABLES ? ["```", ...table, "```"] : table));
  }
  return out.join("\n");
}

/** A reply where there is something to reply to; into the chat where that is gone. */
async function post(bot: Bot, to: Address, type: string, content: unknown): Promise<string> {
  const body = { msg_type: type, content: JSON.stringify(content) };
  // Into a topic only as a reply: a message of its own would show to the whole group.
  if (to.thread !== null && to.replyTo === null) throw new Fault("refused");
  if (to.replyTo !== null) {
    try {
      const read = await call(bot.api, bot.keys, "POST", `im/v1/messages/${encodeURIComponent(to.replyTo)}/reply`, { body: { ...body, reply_in_thread: to.thread !== null } });
      return String(read.data?.message_id ?? "");
    } catch (error) {
      if (!(error instanceof Refused && NO_REPLY.has(error.lark))) throw error;
    }
  }
  const kind = to.conversation.startsWith("ou_") ? "open_id" : "chat_id";
  const read = await call(bot.api, bot.keys, "POST", `im/v1/messages?receive_id_type=${kind}`, { body: { receive_id: to.conversation, ...body } });
  return String(read.data?.message_id ?? "");
}

async function send(bot: Bot, to: Address, text: string): Promise<string> {
  const plain = tagless(text);
  if (!MARKDOWN.test(plain)) return post(bot, to, "text", { text: plain });
  try {
    return await post(bot, to, "interactive", { schema: "2.0", body: { elements: [{ tag: "markdown", content: cardMarkdown(plain) }] } });
  } catch (error) {
    if (!(error instanceof Refused && BAD_CARD.has(error.lark))) throw error;
    return post(bot, to, "text", { text: plain });
  }
}

/** The scanned code's flow: the person's cloud makes an app and hands its keys over. */
async function signin(region: string | null, api: string | null): Promise<Signin> {
  if (region !== null && region !== "feishu" && region !== "lark") throw new Fault("refused");
  let cloud: Region = region === "lark" ? "lark" : "feishu";
  const ask = async (fields: Record<string, string>, signal?: AbortSignal): Promise<any> => {
    const { response, raw } = await request(
      `${baseOf(api, cloud, "accounts")}/oauth/v1/app/registration`,
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() },
      CALL_MS,
      REPLY_MAX,
      signal,
    );
    // A refusal to go on comes with an error status and says why in the body.
    const read = json(raw);
    if (read === null) throw new Fault(response.ok ? "garbage" : "unknown");
    return read;
  };
  const began = await ask({ action: "begin", archetype: "PersonalAgent", auth_method: "client_secret", request_user_info: "open_id" });
  if (typeof began.device_code !== "string" || typeof began.verification_uri_complete !== "string") throw new Fault("garbage");
  const qr = new URL(began.verification_uri_complete);
  qr.searchParams.set("from", "sdk");
  qr.searchParams.set("tp", "sdk");
  qr.searchParams.set("source", "reemoat");
  const expiresAt = Date.now() + (Number(began.expire_in) || 600) * 1_000;
  let interval = Number(began.interval) || 5;
  let next = 0;

  const poll = async (signal: AbortSignal): Promise<SigninState> => {
    if (Date.now() >= expiresAt) return { status: "error", error: "expired" };
    if (Date.now() < next) return { status: "waiting" };
    next = Date.now() + interval * 1_000;
    const read = await ask({ action: "poll", device_code: began.device_code }, signal);
    // A scan by the other cloud's account is finished there.
    if (read.user_info?.tenant_brand === "lark" && cloud !== "lark") {
      cloud = "lark";
      next = 0;
      return poll(signal);
    }
    if (typeof read.client_id === "string" && read.client_id !== "" && typeof read.client_secret === "string" && read.client_secret !== "") {
      const keys = { app_id: read.client_id as string, app_secret: read.client_secret as string, region: cloud };
      const who = typeof read.user_info?.open_id === "string" ? (read.user_info.open_id as string) : "";
      if (who === "") return { status: "done", keys };
      const installer = { id: "", botKey: keys.app_id, name: "", handle: "", keys, api, cursor: null, save: async () => {}, ready: () => {} };
      return { status: "done", keys, account: { account: who, address: who, name: await late(personName(installer, who), `User ${who.slice(-6)}`) } };
    }
    if (read.error === "slow_down") interval += 5;
    if (read.error === undefined || read.error === "" || read.error === "authorization_pending" || read.error === "slow_down") return { status: "waiting" };
    if (read.error === "access_denied") return { status: "error", error: "access_denied" };
    return { status: "error", error: read.error === "expired_token" ? "expired" : "lark_protocol_error" };
  };

  return { qr: qr.href, expiresAt, poll };
}

const OUT_TYPES: Record<string, string> = { pdf: "pdf", doc: "doc", docx: "doc", xls: "xls", xlsx: "xls", ppt: "ppt", pptx: "ppt" };

export const lark: Adapter = {
  kind: "lark",
  connect: "qr",
  keys: [],
  secret: ["app_secret"],
  agentOwnerConnects: true,
  caps: {
    limit: null,
    unit: "chars",
    numbered: false,
    filesOut: true,
    filesIn: { max: FILE_IN_MAX },
    saysRefused: false,
    saysAway: false,
    saysFailed: true,
    saysUnknown: false,
    saysUnsupported: false,
    saysFileFailed: false,
    retryLimited: 0,
    progress: false,
    steps: 0,
    stepsForOwner: false,
    recent: "fetched",
    awaitsFirst: true,
    rewrites: false,
    closing: false,
    keepsLinksOnNewBot: false,
    sharedAccounts: false,
  },

  async identify(keys, api) {
    if (!/^[\w-]{1,100}$/.test(keys["app_id"] ?? "") || (keys["app_secret"] ?? "") === "") throw new Fault("keys_rejected");
    try {
      const read = await call(api, keys, "GET", "bot/v3/info");
      const open = read.bot?.open_id;
      if (typeof open !== "string" || open === "") throw new Fault("garbage");
      return { botKey: keys["app_id"] as string, name: String(read.bot.app_name ?? "bot"), handle: keys["app_id"] as string, more: { bot_open_id: open } };
    } catch (error) {
      throw error instanceof Refused ? new Fault("keys_rejected") : error;
    }
  },

  listen,

  send: (bot, to, piece) => send(bot, to, piece.text),

  async sendFile(bot, to, file) {
    const image = /^image\/(jpeg|png|gif|webp)$/.test(file.type) && file.bytes.length <= IMAGE_OUT_MAX;
    if (file.bytes.length > FILE_OUT_MAX) throw new Fault("too_large");
    const form = new FormData();
    if (image) form.set("image_type", "message");
    else {
      form.set("file_type", OUT_TYPES[/\.(\w+)$/.exec(file.name)?.[1]?.toLowerCase() ?? ""] ?? "stream");
      form.set("file_name", file.name);
    }
    form.set(image ? "image" : "file", new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    const read = await call(bot.api, bot.keys, "POST", image ? "im/v1/images" : "im/v1/files", { form, ms: FILE_MS });
    return post(bot, to, image ? "image" : "file", image ? { image_key: read.data?.image_key } : { file_key: read.data?.file_key });
  },

  async sign(bot, to, on, ref) {
    if (to.replyTo === null) return null;
    const path = `im/v1/messages/${encodeURIComponent(to.replyTo)}/reactions`;
    if (on) {
      if (ref !== null) return ref;
      const read = await call(bot.api, bot.keys, "POST", path, { body: { reaction_type: { emoji_type: "Typing" } } });
      return typeof read.data?.reaction_id === "string" ? read.data.reaction_id : null;
    }
    if (ref !== null) await call(bot.api, bot.keys, "DELETE", `${path}/${encodeURIComponent(ref)}`);
    return null;
  },

  async fetchFile(bot, ref, max) {
    const [message = "", type = "", key = ""] = ref.split("/");
    const path = `im/v1/messages/${encodeURIComponent(message)}/resources/${encodeURIComponent(key)}?type=${type === "image" ? "image" : "file"}`;
    return call(bot.api, bot.keys, "GET", path, { ms: FILE_MS, max: Math.min(max, FILE_IN_MAX) });
  },

  signin,

  async history(bot, at, limit): Promise<Past[]> {
    const query = new URLSearchParams({
      container_id_type: at.thread === null ? "chat" : "thread",
      container_id: at.thread ?? at.conversation,
      sort_type: "ByCreateTimeDesc",
      page_size: String(Math.min(50, limit)),
      card_msg_content_type: "user_card_content",
    });
    const read = await call(bot.api, bot.keys, "GET", `im/v1/messages?${query}`);
    const items: any[] = Array.isArray(read.data?.items) ? read.data.items.slice(0, limit).reverse() : [];
    return Promise.all(
      items.map(async (item) => {
        const one = await line(bot, item);
        const own = isOwn(bot, item.sender);
        return { id: String(item.message_id), account: own ? bot.botKey : String(item.sender?.id ?? ""), name: one.name, text: one.words, own, at: Number(item.create_time) || 0 };
      }),
    );
  },
};
