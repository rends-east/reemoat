import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { Outside, OutsideError } from "../outside.js";
import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Signin, type SigninState, type Take, type Upload } from "./types.js";

/** WeChat's bot API over long polling. Each answer needs the permit that came with the person's last message. */

const API = "https://ilinkai.weixin.qq.com";
const CDN = "https://novac2c.cdn.weixin.qq.com/c2c";
const DOMAIN = ".weixin.qq.com";
/** The protocol version spoken, and the same as one number. */
const VERSION = "2.4.10";
const VERSION_NUMBER = String((2 << 16) | (4 << 8) | 10);
const CALL_MS = 10_000;
const FILE_MS = 60_000;
const POLL_MS = 35_000;
const POLL_MAX_MS = 60_000;
const QR_MS = 5 * 60_000;
const REPLY_MAX = 10 * 1024 * 1024;
const FILE_MAX = 20 * 1024 * 1024;
const STALE = -14;

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

/** An address WeChat handed us, kept inside its own domain; with a stand-in, inside its one host. */
function within(api: string | null, address: string): URL {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new Fault("garbage");
  }
  const fine = api === null ? url.protocol === "https:" && url.hostname.endsWith(DOMAIN) : url.host === new URL(api).host;
  if (!fine || url.username !== "" || url.password !== "") throw new Fault("refused");
  return url;
}

const rootOf = (api: string | null, held: string | undefined): string => (held === undefined || held === "" ? (api ?? API) : within(api, held).href).replace(/\/+$/, "");

/** A message's number is wider than a double holds. */
const parsed = (text: string): any => JSON.parse(text.replace(/("(?:message_id|msg_id|svr_id)"\s*:\s*)(\d{16,})/g, '$1"$2"'));

interface Asked {
  token?: string;
  body?: Record<string, unknown>;
  ms?: number;
  signal?: AbortSignal;
}

/** A POST where there is a body, else a GET. A `ret` or `errcode` that is not zero is a refusal. */
async function call(root: string, path: string, asked: Asked = {}): Promise<any> {
  const limit = AbortSignal.timeout(asked.ms ?? CALL_MS);
  const headers: Record<string, string> = { "iLink-App-Id": "bot", "iLink-App-ClientVersion": VERSION_NUMBER };
  if (asked.body !== undefined) {
    headers["content-type"] = "application/json";
    headers["AuthorizationType"] = "ilink_bot_token";
    headers["X-WECHAT-UIN"] = Buffer.from(String(randomBytes(4).readUInt32BE())).toString("base64");
    if (asked.token !== undefined) headers["authorization"] = `Bearer ${asked.token}`;
  }
  let status: number;
  let text: string;
  try {
    const response = await fetch(`${root}/ilink/bot/${path}`, {
      method: asked.body === undefined ? "GET" : "POST",
      headers,
      redirect: "error",
      signal: asked.signal === undefined ? limit : AbortSignal.any([limit, asked.signal]),
      ...(asked.body === undefined ? {} : { body: JSON.stringify(asked.body) }),
    });
    status = response.status;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body as AsyncIterable<Uint8Array> | null) ?? []) {
      size += chunk.length;
      if (size > REPLY_MAX) throw new Fault("too_large");
      chunks.push(chunk);
    }
    text = Buffer.concat(chunks).toString("utf8");
  } catch (error) {
    if (error instanceof Fault) throw error;
    // Its words would name the address.
    throw new Fault(limit.aborted ? "unreachable" : "unknown");
  }
  if (status === 401 || status === 403) throw new Fault("keys_rejected");
  if (status === 429) throw new Fault("rate_limited", 5_000);
  if (status >= 400) throw new Fault(status >= 500 ? "unknown" : "refused");
  let read: any;
  try {
    read = parsed(text);
  } catch {
    throw new Fault("garbage");
  }
  if (typeof read !== "object" || read === null) throw new Fault("garbage");
  if (read.ret === STALE || read.errcode === STALE) throw new Fault("expired");
  if ((read.ret ?? 0) !== 0 || (read.errcode ?? 0) !== 0) throw new Fault("refused");
  return read;
}

const baseInfo = { channel_version: VERSION, bot_agent: "reemoat" };

const post = (bot: Bot, path: string, body: Record<string, unknown>, more: Asked = {}): Promise<any> =>
  call(rootOf(bot.api, bot.keys["base_url"]), path, { ...more, token: bot.keys["bot_token"] as string, body: { ...body, base_info: baseInfo } });

/** What is kept between starts: where reading got to, and the permit to answer. */
function kept(bot: Bot): { buf: string; context: string } {
  try {
    const { b, c } = JSON.parse(bot.cursor ?? "{}");
    return { buf: String(b ?? ""), context: String(c ?? "") };
  } catch {
    return { buf: "", context: "" };
  }
}

const keep = (bot: Bot, buf: string, context: string): Promise<void> => bot.save(JSON.stringify({ b: buf, c: context }));

const mediaRef = (media: any, key: string | null): string | null => {
  const q = String(media?.encrypt_query_param ?? "");
  const u = String(media?.full_url ?? "");
  return q === "" && u === "" ? null : JSON.stringify({ q, u, k: key ?? String(media?.aes_key ?? "") });
};

const VOICES: Record<number, string> = { 1: "pcm", 2: "adpcm", 5: "amr", 6: "silk", 7: "mp3", 8: "ogg" };

/** Null for what is not a finished message of the one who scanned. */
function read(message: any, bot: Bot): Incoming | null {
  const account = message?.from_user_id;
  if (account !== bot.keys["user_id"] || message.message_type !== 1 || message.message_state === 1 || (message.group_id ?? "") !== "") return null;
  const words: string[] = [];
  const files: FileRef[] = [];
  let unsupported: string | undefined;
  const add = (ref: string | null, name: string, kind: FileRef["kind"], size?: number): void => {
    if (ref !== null) files.push({ ref, name, kind, ...(size === undefined || !Number.isFinite(size) ? {} : { size }) });
  };
  for (const item of Array.isArray(message.item_list) ? message.item_list : []) {
    if (item?.type === 1) words.push(String(item.text_item?.text ?? ""));
    else if (item?.type === 2) {
      const hex = String(item.image_item?.aeskey ?? "");
      add(mediaRef(item.image_item?.media, /^[0-9a-fA-F]{32}$/.test(hex) ? Buffer.from(hex, "hex").toString("base64") : null), "image.jpg", "image");
    } else if (item?.type === 3) {
      const said = String(item.voice_item?.text ?? "");
      if (said !== "") words.push(said);
      else add(mediaRef(item.voice_item?.media, null), `voice.${VOICES[item.voice_item?.encode_type] ?? "audio"}`, "audio");
    } else if (item?.type === 4) add(mediaRef(item.file_item?.media, null), String(item.file_item?.file_name ?? "file"), "file", Number(item.file_item?.len ?? NaN));
    else if (item?.type === 5) add(mediaRef(item.video_item?.media, null), "video.mp4", "video");
    else unsupported = "message";
  }
  const text = words.filter((part) => part !== "").join("\n");
  if (text === "" && files.length === 0 && unsupported === undefined) return null;
  const id = String(message.message_id ?? message.client_id ?? "");
  return {
    id,
    conversation: account,
    thread: null,
    replyTo: id,
    group: false,
    account,
    accountName: "WeChat",
    fromBot: false,
    addressed: true,
    text,
    files,
    ...(unsupported === undefined ? {} : { unsupported }),
  };
}

async function listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void> {
  // A call that answers at once, so that a working token shows at once and a dead one is known.
  try {
    await post(bot, "getconfig", { ilink_user_id: bot.keys["user_id"], context_token: kept(bot).context }, { signal });
    bot.ready();
  } catch (error) {
    if (!(error instanceof Fault) || error.code !== "refused") throw error;
  }
  let { buf, context } = kept(bot);
  let wait = POLL_MS;
  while (!signal.aborted) {
    let batch: any;
    try {
      batch = await post(bot, "getupdates", { get_updates_buf: buf }, { ms: wait + 5_000, signal });
    } catch (error) {
      if (signal.aborted) return;
      throw error;
    }
    bot.ready();
    if (batch.msgs !== undefined && !Array.isArray(batch.msgs)) throw new Fault("garbage");
    const asked = Number(batch.longpolling_timeout_ms);
    if (asked > 0) wait = Math.min(POLL_MAX_MS, asked);
    for (const message of batch.msgs ?? []) {
      if (signal.aborted) return;
      const event = read(message, bot);
      if (event === null) continue;
      if (typeof message.context_token === "string" && message.context_token !== "") context = message.context_token;
      // Before it is taken: what is said back at once needs this permit.
      await keep(bot, buf, context);
      await take(event);
    }
    const next = String(batch.get_updates_buf ?? "");
    if (next !== "" && next !== buf) {
      buf = next;
      await keep(bot, buf, context);
    } else if ((batch.msgs ?? []).length === 0) await sleep(250, signal);
  }
}

/** Nothing can be said before the person has written. */
function permit(bot: Bot): string {
  const { context } = kept(bot);
  if (context === "") throw new Fault("refused");
  return context;
}

async function item(bot: Bot, to: Address, one: Record<string, unknown>): Promise<string> {
  const context = permit(bot);
  const sent = await post(bot, "sendmessage", {
    msg: { from_user_id: "", to_user_id: to.conversation, client_id: `reemoat:${randomUUID()}`, message_type: 2, message_state: 2, item_list: [one], context_token: context },
  });
  return String(sent.message_id ?? "");
}

const padded = (size: number): number => (Math.floor(size / 16) + 1) * 16;

async function sendFile(bot: Bot, to: Address, file: Upload): Promise<string> {
  const size = file.bytes.length;
  if (size > FILE_MAX) throw new Fault("too_large");
  permit(bot);
  const image = /^image\/(jpeg|png|gif|webp)$/.test(file.type);
  const video = file.type === "video/mp4";
  const key = randomBytes(16);
  const filekey = randomBytes(16).toString("hex");
  const place = await post(bot, "getuploadurl", {
    filekey,
    media_type: image ? 1 : video ? 2 : 3,
    to_user_id: to.conversation,
    rawsize: size,
    rawfilemd5: createHash("md5").update(file.bytes).digest("hex"),
    filesize: padded(size),
    no_need_thumb: true,
    aeskey: key.toString("hex"),
  });
  const cdn = bot.api === null ? CDN : `${bot.api}/c2c`;
  const full = String(place.upload_full_url ?? "");
  if (full === "" && typeof place.upload_param !== "string") throw new Fault("garbage");
  const url = within(bot.api, full !== "" ? full : `${cdn}/upload?encrypted_query_param=${encodeURIComponent(place.upload_param)}&filekey=${filekey}`);
  const cipher = createCipheriv("aes-128-ecb", key, null);
  let stored: string | null;
  try {
    const response = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(FILE_MS), headers: { "content-type": "application/octet-stream" }, body: new Uint8Array(Buffer.concat([cipher.update(file.bytes), cipher.final()])) });
    await response.body?.cancel();
    if (!response.ok) throw new Fault(response.status >= 500 ? "unknown" : "refused");
    stored = response.headers.get("x-encrypted-param");
  } catch (error) {
    throw error instanceof Fault ? error : new Fault("unknown");
  }
  if (stored === null) throw new Fault("garbage");
  const media = { encrypt_query_param: stored, aes_key: Buffer.from(key.toString("hex")).toString("base64"), encrypt_type: 1 };
  if (image) return item(bot, to, { type: 2, image_item: { media, mid_size: padded(size) } });
  if (video) return item(bot, to, { type: 5, video_item: { media, video_size: padded(size) } });
  return item(bot, to, { type: 4, file_item: { media, file_name: file.name, len: String(size) } });
}

/** Sixteen bytes, given raw or as thirty-two characters of hex, in base64 either way. */
function keyOf(encoded: string): Buffer {
  const bytes = Buffer.from(encoded, "base64");
  const key = bytes.length === 32 && /^[0-9a-fA-F]{32}$/.test(bytes.toString("latin1")) ? Buffer.from(bytes.toString("latin1"), "hex") : bytes;
  if (key.length !== 16) throw new Fault("garbage");
  return key;
}

async function fetchFile(bot: Bot, ref: string, max: number): Promise<Buffer> {
  const { q, u, k } = JSON.parse(ref) as { q: string; u: string; k: string };
  const cdn = bot.api === null ? CDN : `${bot.api}/c2c`;
  const url = within(bot.api, u !== "" ? u : `${cdn}/download?encrypted_query_param=${encodeURIComponent(q)}`);
  try {
    const answer = await Outside.create(bot.api === null ? {} : { hooks: { allow: () => true } }).send(url.href, { timeoutMs: FILE_MS, maxBytes: padded(Math.min(max, FILE_MAX)), hosts: [url.hostname] });
    if (answer.status !== 200) throw new Fault("refused");
    if (k === "") return answer.body;
    const decipher = createDecipheriv("aes-128-ecb", keyOf(k), null);
    return Buffer.concat([decipher.update(answer.body), decipher.final()]);
  } catch (error) {
    if (error instanceof Fault) throw error;
    if (error instanceof OutsideError) throw new Fault(error.code === "too_large" ? "too_large" : "unknown");
    throw new Fault("garbage");
  }
}

/** The "typing" mark: shown again while the run lives, taken off after. */
async function sign(bot: Bot, to: Address, on: boolean): Promise<string | null> {
  const user = to.conversation;
  const found = await post(bot, "getconfig", { ilink_user_id: user, context_token: kept(bot).context });
  if (typeof found.typing_ticket !== "string") return null;
  await post(bot, "sendtyping", { ilink_user_id: user, typing_ticket: found.typing_ticket, status: on ? 1 : 2 });
  return "typing";
}

async function signin(_region: string | null, api: string | null): Promise<Signin> {
  let root = (api ?? API).replace(/\/+$/, "");
  const made = await call(root, "get_bot_qrcode?bot_type=3", { body: { local_token_list: [] } });
  const { qrcode, qrcode_img_content: qr } = made;
  if (typeof qrcode !== "string" || typeof qr !== "string") throw new Fault("garbage");
  const expiresAt = Date.now() + QR_MS;
  let code = "";
  let asked = false;
  const poll = async (signal: AbortSignal): Promise<SigninState> => {
    if (Date.now() > expiresAt) return { status: "error", error: "expired" };
    const sent = code;
    const state = await call(root, `get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}${sent === "" ? "" : `&verify_code=${sent}`}`, { ms: POLL_MS, signal });
    switch (state.status) {
      case "wait":
        return { status: asked ? "need_code" : "waiting" };
      case "scaned":
        code = "";
        asked = false;
        return { status: "scanned" };
      case "need_verifycode":
        // Asked again after a code: that one was wrong.
        if (code === sent) code = "";
        asked = true;
        return { status: "need_code" };
      case "scaned_but_redirect":
        root = within(api, `${api === null ? "https:" : new URL(api).protocol}//${String(state.redirect_host)}`).href.replace(/\/+$/, "");
        return { status: "scanned" };
      case "expired":
        return { status: "error", error: "expired" };
      case "verify_code_blocked":
        return { status: "error", error: "code_blocked" };
      case "binded_redirect":
        return { status: "error", error: "already_bound" };
      case "confirmed": {
        const { bot_token: token, ilink_bot_id: id, ilink_user_id: user, baseurl } = state;
        if (typeof token !== "string" || typeof id !== "string" || typeof user !== "string") return { status: "error", error: "failed" };
        const base = typeof baseurl === "string" && baseurl !== "" ? within(api, baseurl).href : "";
        return { status: "done", keys: { bot_token: token, bot_id: id, user_id: user, base_url: base }, account: { account: user, address: user, name: "WeChat" } };
      }
      default:
        return { status: "waiting" };
    }
  };
  return {
    qr,
    expiresAt,
    poll,
    async verify(digits) {
      code = digits;
      asked = false;
    },
  };
}

export const weixin: Adapter = {
  kind: "weixin",
  connect: "qr",
  keys: [],
  secret: ["bot_token"],
  agentOwnerConnects: true,
  caps: {
    limit: 4_000,
    unit: "chars",
    numbered: false,
    filesOut: true,
    filesIn: { max: FILE_MAX },
    saysRefused: true,
    saysAway: false,
    saysFailed: true,
    saysUnknown: false,
    saysUnsupported: false,
    saysFileFailed: false,
    retryLimited: 0,
    progress: false,
    steps: 0,
    stepsForOwner: false,
    recent: null,
    rewrites: false,
    closing: false,
    keepsLinksOnNewBot: false,
    sharedAccounts: false,
    linkBy: "scan",
    signEveryMs: 5_000,
  },

  /** The keys come from a scan alone, just now issued: there is nothing to try them on. */
  async identify(keys) {
    const { bot_id: id, bot_token: token, user_id: user } = keys;
    if (!id || !token || !user) throw new Fault("keys_rejected");
    return { botKey: id, name: "WeChat", handle: "" };
  },

  listen,
  send: (bot, to, piece) => item(bot, to, { type: 1, text_item: { text: piece.text } }),
  sendFile,
  sign,
  fetchFile,
  signin,
};
