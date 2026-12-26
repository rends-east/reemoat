import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { Outside, OutsideError } from "../outside.js";
import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Progress, type Quote, type Take, type Upload } from "./types.js";

/** WeCom's smart bot over its long connection: one socket a bot, which both listens and speaks. */

const SOCKET = "wss://openws.work.weixin.qq.com";
const PAGES = "https://work.weixin.qq.com";
const HOSTS = [".myqcloud.com", ".work.weixin.qq.com", ".qpic.cn"];
const CALL_MS = 10_000;
const ACK_MS = 4_000;
const STREAM_TRIES = 3;
/** How long a piece waits for the socket to come back before it is given up as not sent. */
const LIVE_MS = 8_000;
const PING_MS = 30_000;
const FILE_MS = 30_000;
const FRAME_MAX = 4 * 1024 * 1024;
const PIECE_MAX = 20_480;
const CHUNK = 512 * 1024;
const FILE_IN_MAX = 100 * 1024 * 1024;
const STREAM_MS = 9 * 60_000;
const STREAMS = 24;
const REPLY_MS = 24 * 60 * 60_000;
const PAINT_MS = 1_500;
const SIGNIN_MS = 5 * 60_000;
const REMEMBERED = 5_000;
const QUOTE_CHARS = 500;
const WAITING = "<think></think>";
const RATE = new Set([45009, 846607]);
/** A reply that can no longer be written: the words go as a message of their own. */
const GONE = new Set([846604, 846605, 846606, 846608]);

class Gone extends Fault {
  constructor() {
    super("refused");
  }
}

interface Session {
  request(cmd: string, req: string, body: unknown, ms?: number): Promise<any>;
}

interface Stream {
  id: string;
  since: number;
  count: number;
  wrote: number;
}

const sessions = new Map<string, Session>();
const streams = new Map<string, Stream>();
/** Callbacks this process took: true once something was said in reply. */
const callbacks = new Map<string, { at: number; used: boolean }>();

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.size >= REMEMBERED) map.delete(map.keys().next().value as string);
  map.set(key, value);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const faultOf = (errcode: number): Fault => {
  if (RATE.has(errcode)) return new Fault("rate_limited", 2_000);
  if (GONE.has(errcode)) return new Gone();
  return new Fault(errcode === 853000 ? "keys_rejected" : "refused");
};

const socketUrl = (api: string | null): string => (api === null ? SOCKET : api.replace(/^http/, "ws"));

/** Opens, subscribes and hands every frame that answers nothing to `callback`; `ended` is called once. */
function open(api: string | null, keys: Record<string, string>, callback: (frame: any) => void, ended: (fault: Fault | null) => void): { ready: Promise<Session>; close: (fault?: Fault) => void } {
  const socket = new WebSocket(socketUrl(api), { handshakeTimeout: CALL_MS, maxPayload: FRAME_MAX, followRedirects: false, perMessageDeflate: false });
  const pending = new Map<string, { resolve: (frame: any) => void; reject: (fault: Fault) => void }>();
  const chains = new Map<string, Promise<unknown>>();
  let over = false;
  let missed = 0;
  let refuse: (fault: Fault) => void = () => {};
  const close = (fault?: Fault): void => {
    if (over) return;
    over = true;
    clearInterval(beat);
    socket.terminate();
    for (const one of pending.values()) one.reject(new Fault("unknown"));
    pending.clear();
    refuse(fault ?? new Fault("unreachable"));
    ended(fault ?? null);
  };
  const exchange = (cmd: string, req: string, body: unknown, ms: number): Promise<any> =>
    new Promise((resolve, reject) => {
      if (over || socket.readyState !== WebSocket.OPEN) return reject(new Fault("refused"));
      const timer = setTimeout(() => {
        pending.delete(req);
        reject(new Fault("unknown"));
      }, ms);
      pending.set(req, {
        resolve: (frame) => {
          clearTimeout(timer);
          if (frame.errcode === 0) resolve(frame.body ?? {});
          else reject(faultOf(Number(frame.errcode)));
        },
        reject: (fault) => {
          clearTimeout(timer);
          reject(fault);
        },
      });
      socket.send(JSON.stringify({ cmd, headers: { req_id: req }, ...(body === undefined ? {} : { body }) }));
    });
  // One frame of a `req_id` waits for its answer before the next goes.
  const session: Session = {
    request(cmd, req, body, ms = CALL_MS) {
      const next = (chains.get(req) ?? Promise.resolve()).then(() => exchange(cmd, req, body, ms));
      const settled = next.catch(() => {});
      chains.set(req, settled);
      void settled.then(() => chains.get(req) === settled && chains.delete(req));
      return next;
    },
  };
  const ready = new Promise<Session>((resolve, reject) => {
    refuse = reject;
    socket.on("open", () => {
      session.request("aibot_subscribe", `aibot_subscribe_${randomUUID()}`, { bot_id: keys["bot_id"], secret: keys["secret"] }).then(
        () => resolve(session),
        (error: unknown) => {
          const fault = error instanceof Fault && error.code !== "unknown" ? error : new Fault("unreachable");
          close(fault.code === "refused" ? new Fault("keys_rejected") : fault);
        },
      );
    });
  });
  const beat = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (missed >= 2) return close(new Fault("unreachable"));
    missed += 1;
    session.request("ping", `ping_${randomUUID()}`, undefined).then(
      () => (missed = 0),
      () => {},
    );
  }, PING_MS);
  // A close follows.
  socket.on("error", () => {});
  socket.on("close", () => close());
  socket.on("message", (data) => {
    let frame: any;
    try {
      frame = JSON.parse(String(data).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""));
    } catch {
      return close(new Fault("garbage"));
    }
    if (typeof frame?.cmd === "string") return callback(frame);
    const waiting = pending.get(String(frame?.headers?.req_id));
    if (waiting === undefined) return;
    pending.delete(String(frame.headers.req_id));
    waiting.resolve(frame);
  });
  return { ready, close };
}

const fileOf = (kind: FileRef["kind"], name: string, one: any): FileRef[] => (typeof one?.url === "string" ? [{ ref: JSON.stringify({ u: one.url, k: String(one.aeskey ?? "") }), name, kind }] : []);

/** The words and files of one message or of what it quotes; null for a kind that cannot be read. */
function contents(body: any): { text: string; files: FileRef[] } | null {
  switch (body?.msgtype) {
    case "text":
      return { text: String(body.text?.content ?? ""), files: [] };
    case "voice":
      return typeof body.voice?.content === "string" && body.voice.content !== "" ? { text: body.voice.content, files: [] } : null;
    case "image":
      return { text: "", files: fileOf("image", "image.jpg", body.image) };
    case "file":
      return { text: "", files: fileOf("file", "file", body.file) };
    case "video":
      return { text: "", files: fileOf("video", "video.mp4", body.video) };
    case "mixed": {
      const items: any[] = Array.isArray(body.mixed?.msg_item) ? body.mixed.msg_item : [];
      const read = items.map((one) => contents(one)).filter((one) => one !== null);
      return { text: read.map((one) => one.text).filter((text) => text !== "").join("\n"), files: read.flatMap((one) => one.files) };
    }
    default:
      return null;
  }
}

/** A group's words begin with the bot's name; with no name given, a leading "@word" is taken for it. */
const unmentioned = (text: string, name: string): string => (name === "" ? text.replace(/^\s*@\S+/, "") : text.replaceAll(`@${name}`, "")).replace(/^[ \t\u2005]+|[ \t\u2005]+$/g, "");

function read(body: any, bot: Bot, req: string): Incoming | null {
  const group = body?.chattype === "group";
  const account = body?.from?.userid;
  const conversation = group ? body.chatid : account;
  if (typeof account !== "string" || typeof conversation !== "string" || typeof body.msgtype !== "string") return null;
  const found = contents(body);
  const files = found?.files ?? [];
  let quote: Quote | undefined;
  const quoted = body.quote === undefined ? null : contents(body.quote);
  if (quoted !== null) {
    files.push(...quoted.files);
    quote = { name: "a message", account: null, text: [...(quoted.text || quoted.files.map((file) => `[${file.kind}]`).join(" "))].slice(0, QUOTE_CHARS).join(""), own: false, forwarded: false, picked: false };
  }
  const text = found === null ? "" : group ? unmentioned(found.text, bot.keys["bot_name"] ?? "") : found.text;
  return {
    id: String(body.msgid ?? ""),
    conversation,
    thread: null,
    replyTo: req,
    group,
    account,
    accountName: account,
    fromBot: false,
    addressed: true,
    text,
    files,
    ...(quote === undefined ? {} : { quote }),
    ...(found === null ? { unsupported: body.msgtype } : {}),
  };
}

/** A bot that is stopped here leaves its open replies as they are. */
function forget(botId: string): void {
  for (const map of [streams, callbacks]) for (const key of map.keys()) if (key.startsWith(`${botId} `)) map.delete(key);
}

async function listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void> {
  let chain: Promise<unknown> = Promise.resolve();
  let session: Session | null = null;
  await new Promise<void>((resolve, reject) => {
    const connection = open(
      bot.api,
      bot.keys,
      (frame) => {
        if (frame.cmd === "aibot_event_callback") {
          // Subscribed from elsewhere: this socket is told so and hears nothing more.
          if (frame.body?.event?.eventtype === "disconnected_event") connection.close(new Fault("conflict"));
          return;
        }
        const req = frame.headers?.req_id;
        if (frame.cmd !== "aibot_msg_callback" || typeof req !== "string") return;
        chain = chain.then(async () => {
          const event = read(frame.body, bot, req);
          if (event === null || signal.aborted) return;
          remember(callbacks, `${bot.id} ${req}`, { at: Date.now(), used: false });
          // Nothing is acknowledged here: a message that cannot be recorded breaks the connection.
          await take(event).catch(() => connection.close(new Fault("unknown")));
        });
      },
      (fault) => {
        signal.removeEventListener("abort", stop);
        if (sessions.get(bot.id) === session) sessions.delete(bot.id);
        if (signal.aborted) {
          forget(bot.id);
          resolve();
        } else reject(fault ?? new Fault("unreachable"));
      },
    );
    const stop = (): void => connection.close();
    signal.addEventListener("abort", stop, { once: true });
    connection.ready.then(
      (opened) => {
        session = opened;
        sessions.set(bot.id, opened);
        bot.ready();
      },
      () => {},
    );
    if (signal.aborted) stop();
  });
}

async function live(botId: string): Promise<Session> {
  for (const until = Date.now() + LIVE_MS; ; await sleep(100)) {
    const found = sessions.get(botId);
    if (found !== undefined) return found;
    if (Date.now() >= until) throw new Fault("refused");
  }
}

/** Writes the whole of an open reply anew, which cannot say it twice, so a silence is tried again. */
async function stream(botId: string, req: string, id: string, content: string, finish: boolean): Promise<void> {
  for (let tries = 1; ; tries += 1) {
    try {
      await (await live(botId)).request("aibot_respond_msg", req, { msgtype: "stream", stream: { id, finish, content } }, ACK_MS);
      return;
    } catch (error) {
      if (!(error instanceof Fault) || error.code !== "unknown" || tries >= STREAM_TRIES) throw error;
    }
  }
}

const unused = (botId: string, req: string): boolean => {
  const found = callbacks.get(`${botId} ${req}`);
  return found !== undefined && !found.used && Date.now() - found.at < REPLY_MS;
};

const used = (botId: string, req: string): void => {
  const found = callbacks.get(`${botId} ${req}`);
  if (found !== undefined) found.used = true;
};

const chatOf = (to: Address): Record<string, unknown> => ({ chatid: to.conversation, chat_type: to.group ? 2 : 1 });

async function send(bot: Bot, to: Address, text: string, into: string | null): Promise<string> {
  const req = into ?? (to.replyTo !== null && unused(bot.id, to.replyTo) && !streams.has(`${bot.id} ${to.replyTo}`) ? to.replyTo : null);
  const open = into === null ? undefined : streams.get(`${bot.id} ${into}`);
  if (req !== null && (into === null || open !== undefined)) {
    used(bot.id, req);
    try {
      await stream(bot.id, req, open?.id ?? randomUUID(), text, true);
      streams.delete(`${bot.id} ${req}`);
      return "";
    } catch (error) {
      if (!(error instanceof Gone)) throw error;
      streams.delete(`${bot.id} ${req}`);
    }
  }
  await (await live(bot.id)).request("aibot_send_msg", `aibot_send_msg_${randomUUID()}`, { ...chatOf(to), msgtype: "markdown", markdown: { content: text } });
  return "";
}

/** The waiting reply: opened on the person's message, renewed before WeCom ends it, closed if no answer does. */
async function sign(bot: Bot, to: Address, on: boolean, ref: string | null): Promise<string | null> {
  const req = ref ?? to.replyTo;
  if (req === null) return null;
  const key = `${bot.id} ${req}`;
  const held = streams.get(key);
  try {
    if (!on) {
      if (held === undefined) return null;
      streams.delete(key);
      await stream(bot.id, req, held.id, "See reemoat.", true);
    } else if (ref === null) {
      if (!unused(bot.id, req)) return null;
      used(bot.id, req);
      const made = { id: randomUUID(), since: Date.now(), count: 1, wrote: 0 };
      streams.set(key, made);
      await stream(bot.id, req, made.id, WAITING, false);
      return req;
    } else if (held !== undefined && Date.now() - held.since >= STREAM_MS) {
      const last = held.count >= STREAMS;
      await stream(bot.id, req, held.id, last ? "Still working. The answer will come as a new message." : "Still working, longer than usual.", true);
      if (last) streams.delete(key);
      else {
        Object.assign(held, { id: randomUUID(), since: Date.now(), count: held.count + 1 });
        await stream(bot.id, req, held.id, WAITING, false);
      }
    }
  } catch (error) {
    streams.delete(key);
    throw error;
  }
  return null;
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function tail(text: string, max: number): string {
  const bytes = Buffer.from(text);
  return bytes.length <= max ? text : `…${bytes.subarray(bytes.length - max + 3).toString("utf8").replace(/^\ufffd+/, "")}`;
}

async function progress(bot: Bot, to: Address, view: Progress, ref: string | null): Promise<string> {
  const req = ref ?? to.replyTo;
  const held = req === null ? undefined : streams.get(`${bot.id} ${req}`);
  if (req === null || held === undefined) throw new Fault("refused");
  if (Date.now() - held.wrote < PAINT_MS) return req;
  held.wrote = Date.now();
  const steps = [...view.steps.map((step) => `· ${step}`), `⏱ ${clock(view.seconds)}`].join("\n");
  const shown = [tail(view.text, PIECE_MAX - Buffer.byteLength(steps) - 2), steps].filter((part) => part !== "").join("\n\n");
  await stream(bot.id, req, held.id, shown, false);
  return req;
}

const KINDS: { kind: string; type: RegExp; max: number }[] = [
  { kind: "image", type: /^image\/(png|jpeg|gif)$/, max: 10 * 1024 * 1024 },
  { kind: "video", type: /^video\/mp4$/, max: 10 * 1024 * 1024 },
  { kind: "voice", type: /^audio\/amr$/, max: 2 * 1024 * 1024 },
  { kind: "file", type: /./, max: 20 * 1024 * 1024 },
];

async function sendFile(bot: Bot, to: Address, file: Upload): Promise<string> {
  const size = file.bytes.length;
  const kind = KINDS.find((one) => (one.kind === "file" || one.type.test(file.type)) && size <= one.max)?.kind;
  if (kind === undefined) throw new Fault("too_large");
  // WeCom takes nothing under five bytes.
  if (size < 5) throw new Fault("refused");
  const session = await live(bot.id);
  const ask = (cmd: string, body: unknown): Promise<any> => session.request(cmd, `${cmd}_${randomUUID()}`, body);
  const chunks = Math.ceil(size / CHUNK);
  const begun = await ask("aibot_upload_media_init", { type: kind, filename: tail(file.name, 250), total_size: size, total_chunks: chunks, md5: createHash("md5").update(file.bytes).digest("hex") });
  for (let i = 0; i < chunks; i += 1) await ask("aibot_upload_media_chunk", { upload_id: begun.upload_id, chunk_index: i, base64_data: file.bytes.subarray(i * CHUNK, (i + 1) * CHUNK).toString("base64") });
  const done = await ask("aibot_upload_media_finish", { upload_id: begun.upload_id });
  if (typeof done.media_id !== "string") throw new Fault("garbage");
  await ask("aibot_send_msg", { ...chatOf(to), msgtype: kind, [kind]: { media_id: done.media_id, ...(kind === "video" ? { title: tail(file.name, 60) } : {}) } });
  return "";
}

function nameIn(disposition: string): string {
  const found = /filename\*=UTF-8''([^;\s]+)/i.exec(disposition)?.[1] ?? /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? "";
  try {
    return decodeURIComponent(found);
  } catch {
    return found;
  }
}

function decrypted(bytes: Buffer, aeskey: string): Buffer {
  const key = Buffer.from(aeskey, "base64");
  if (key.length !== 32 || bytes.length === 0 || bytes.length % 16 !== 0) throw new Fault("garbage");
  const decipher = createDecipheriv("aes-256-cbc", key, key.subarray(0, 16));
  decipher.setAutoPadding(false);
  const plain = Buffer.concat([decipher.update(bytes), decipher.final()]);
  // PKCS#7 to 32 bytes, not the cipher's 16.
  const pad = plain.at(-1) as number;
  if (pad < 1 || pad > 32 || pad > plain.length || !plain.subarray(plain.length - pad).every((byte) => byte === pad)) throw new Fault("garbage");
  return plain.subarray(0, plain.length - pad);
}

async function fetchFile(bot: Bot, ref: string, max: number): Promise<{ bytes: Buffer; name: string }> {
  const { u, k } = JSON.parse(ref) as { u: string; k: string };
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    throw new Fault("garbage");
  }
  const fine = bot.api === null ? url.protocol === "https:" && HOSTS.some((end) => url.hostname.endsWith(end)) : url.host === new URL(bot.api).host;
  if (!fine) throw new Fault("refused");
  try {
    const answer = await Outside.create(bot.api === null ? {} : { hooks: { allow: () => true } }).send(url.href, { timeoutMs: FILE_MS, maxBytes: Math.min(max, FILE_IN_MAX) + 32, hosts: [url.hostname] });
    if (answer.status !== 200) throw new Fault("refused");
    const name = nameIn(String(answer.headers["content-disposition"] ?? ""));
    const bytes = k === "" ? answer.body : decrypted(answer.body, k);
    return { bytes, name: name === "" ? `file-${createHash("sha256").update(u).digest("hex").slice(0, 8)}` : name };
  } catch (error) {
    if (error instanceof Fault) throw error;
    throw new Fault(error instanceof OutsideError && error.code === "too_large" ? "too_large" : "unknown");
  }
}

async function asked(url: string, signal?: AbortSignal): Promise<any> {
  const limit = AbortSignal.timeout(CALL_MS);
  const response = await fetch(url, { redirect: "error", signal: signal === undefined ? limit : AbortSignal.any([limit, signal]) });
  if (!response.ok) throw new Fault("unreachable");
  return ((await response.json()) as any)?.data;
}

export const wecom: Adapter = {
  kind: "wecom",
  connect: "both",
  keys: ["bot_id", "secret", "bot_name"],
  optional: ["bot_name"],
  secret: ["secret"],
  agentOwnerConnects: false,
  caps: {
    limit: PIECE_MAX,
    unit: "bytes",
    numbered: true,
    filesOut: true,
    filesIn: { max: FILE_IN_MAX },
    saysRefused: true,
    saysAway: false,
    saysFailed: true,
    saysUnknown: true,
    saysUnsupported: true,
    saysFileFailed: true,
    retryLimited: 1,
    progress: true,
    steps: 8,
    stepsForOwner: true,
    recent: null,
    rewrites: false,
    closing: true,
    keepsLinksOnNewBot: false,
    sharedAccounts: false,
    linkBy: "code",
    signEveryMs: 5_000,
  },

  async identify(keys, api) {
    const id = keys["bot_id"] ?? "";
    if (!/^[\w-]{1,128}$/.test(id) || !/^\S{1,256}$/.test(keys["secret"] ?? "")) throw new Fault("keys_rejected");
    // A trial: WeCom hands the bot to the newest socket, so one already listening comes back by itself.
    const trial = open(api, keys, () => {}, () => {});
    try {
      await trial.ready;
    } finally {
      trial.close();
    }
    return { botKey: id, name: keys["bot_name"] || "WeCom bot", handle: keys["bot_name"] ?? "" };
  },

  listen,

  send: (bot, to, piece) => send(bot, to, piece.text, piece.into ?? null),

  sendFile,
  sign,
  progress,
  fetchFile,

  async signin(_region, api) {
    const base = api ?? PAGES;
    const found = await asked(`${base}/ai/qc/generate?source=reemoat&plat=3`);
    const { scode, auth_url: qr } = found ?? {};
    if (typeof scode !== "string" || typeof qr !== "string") throw new Fault("garbage");
    const expiresAt = Date.now() + SIGNIN_MS;
    return {
      qr,
      expiresAt,
      async poll(signal) {
        if (Date.now() > expiresAt) return { status: "error", error: "expired" };
        const state = await asked(`${base}/ai/qc/query_result?scode=${encodeURIComponent(scode)}`, signal);
        const { botid, secret } = state?.bot_info ?? {};
        if (state?.status !== "success") return { status: "waiting" };
        if (typeof botid !== "string" || typeof secret !== "string") return { status: "error", error: "failed" };
        return { status: "done", keys: { bot_id: botid, secret } };
      },
    };
  },
};
