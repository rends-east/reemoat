import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Progress, type Quote, type Take } from "./types.js";

/** Telegram's Bot API by long polling. The token is in every address, so nothing `fetch` says is passed on. */

const API = "https://api.telegram.org";
const POLL_S = 50;
const CALL_MS = 10_000;
const FILE_MS = 60_000;
const REPLY_MAX = 10 * 1024 * 1024;
const PHOTO_MAX = 10 * 1024 * 1024;
const FILE_OUT_MAX = 50 * 1024 * 1024;
const FILE_IN_MAX = 20 * 1024 * 1024;
/** Past a week without updates Telegram picks the next id at random. */
const OFFSET_AGE_MS = 6 * 24 * 60 * 60_000;
const TOKEN = /^\d{1,20}:[A-Za-z0-9_-]{1,100}$/;

async function capped(response: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array> | null ?? []) {
    size += chunk.length;
    if (size > max) throw new Fault("too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A description is read here to tell one refusal from another, and goes no further. */
class Refused extends Fault {
  constructor(readonly why: string) {
    super("refused");
  }
}

async function call(api: string, token: string, method: string, body: unknown, ms = CALL_MS, signal?: AbortSignal): Promise<any> {
  const limit = AbortSignal.timeout(ms);
  let response: Response;
  let raw: Buffer;
  try {
    response = await fetch(`${api}/bot${token}/${method}`, {
      method: "POST",
      redirect: "error",
      signal: signal === undefined ? limit : AbortSignal.any([limit, signal]),
      ...(body instanceof FormData ? { body } : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    raw = await capped(response, REPLY_MAX);
  } catch (error) {
    // Its words would name the address.
    throw error instanceof Fault ? error : new Fault("unknown");
  }
  let read: any;
  try {
    read = JSON.parse(raw.toString("utf8"));
  } catch {
    read = null;
  }
  if (read?.ok === true) return read.result;
  const code = Number(read?.error_code ?? response.status);
  if (code === 429) throw new Fault("rate_limited", Math.max(1, Number(read?.parameters?.retry_after) || 1) * 1_000);
  if (code === 401 || code === 404) throw new Fault("keys_rejected");
  if (code === 409) throw new Fault("conflict");
  if (code >= 400 && code < 500) throw new Refused(String(read?.description ?? ""));
  throw new Fault(code >= 500 ? "unknown" : "garbage");
}

const base = (api: string | null): string => (api ?? API).replace(/\/+$/, "");

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function inline(line: string): string {
  const kept: string[] = [];
  const keep = (html: string): string => `\u0001${kept.push(html) - 1}\u0001`;
  let out = line.replaceAll("\u0001", "").replace(/`([^`\n]+)`/g, (_all, code: string) => keep(`<code>${escaped(code)}</code>`));
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_all, label: string, url: string) => keep(`<a href="${escaped(url)}">${escaped(label)}</a>`));
  out = escaped(out)
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/~~([^~\n]+)~~/g, "<s>$1</s>")
    .replace(/(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])/g, "<i>$1</i>");
  return out.replace(/\u0001(\d+)\u0001/g, (_all, index: string) => kept[Number(index)] ?? "");
}

/** The agent's markdown as the tags Telegram takes; a table stays as typed, in a fixed width. */
export function html(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    const fence = /^\s*(`{3,})\s*([\w+-]*)/.exec(line);
    if (fence !== null) {
      const code: string[] = [];
      for (i += 1; i < lines.length && !(lines[i] as string).trim().startsWith(fence[1] as string); i += 1) code.push(lines[i] as string);
      const language = fence[2] ? ` class="language-${fence[2]}"` : "";
      out.push(`<pre><code${language}>${escaped(code.join("\n"))}</code></pre>`);
    } else if (line.trimStart().startsWith("|")) {
      const table = [line];
      while (i + 1 < lines.length && (lines[i + 1] as string).trimStart().startsWith("|")) table.push(lines[++i] as string);
      out.push(`<pre>${escaped(table.join("\n"))}</pre>`);
    } else if (line.startsWith(">")) {
      const quoted = [line];
      while (i + 1 < lines.length && (lines[i + 1] as string).startsWith(">")) quoted.push(lines[++i] as string);
      out.push(`<blockquote>${quoted.map((one) => inline(one.replace(/^>\s?/, ""))).join("\n")}</blockquote>`);
    } else {
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      out.push(heading === null ? inline(line) : `<b>${inline((heading[1] as string).replaceAll("**", ""))}</b>`);
    }
  }
  return out.join("\n");
}

const target = (to: Address): Record<string, unknown> => ({ chat_id: Number(to.conversation), ...(to.thread === null ? {} : { message_thread_id: Number(to.thread) }) });
const replying = (to: Address): Record<string, unknown> => (to.replyTo === null ? {} : { reply_parameters: { message_id: Number(to.replyTo), allow_sending_without_reply: true } });
const preview = { link_preview_options: { is_disabled: true } };

/** Markup Telegram cannot read is sent again as plain words. */
async function written(bot: Bot, method: string, fields: Record<string, unknown>, markup: string, plain: string): Promise<any> {
  const api = base(bot.api);
  const token = bot.keys["bot_token"] as string;
  try {
    return await call(api, token, method, { ...fields, ...preview, text: markup, parse_mode: "HTML" });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    if (/not modified/i.test(error.why)) return null;
    if (!/pars|entit|too long/i.test(error.why)) throw new Fault("refused");
    return await call(api, token, method, { ...fields, ...preview, text: plain.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1 ($2)").slice(0, 4096) });
  }
}

const named = (from: any): string => [from?.first_name, from?.last_name].filter(Boolean).join(" ") || String(from?.username ?? from?.title ?? "somebody");

function filesOf(message: any): FileRef[] {
  const found: FileRef[] = [];
  const add = (one: any, name: string, kind: FileRef["kind"]): void => {
    if (typeof one?.file_id === "string") found.push({ ref: one.file_id, name: typeof one.file_name === "string" ? one.file_name : name, kind, ...(typeof one.file_size === "number" ? { size: one.file_size } : {}) });
  };
  if (Array.isArray(message?.photo)) add(message.photo.at(-1), "photo.jpg", "image");
  // An animation comes as a document too.
  if (message?.animation !== undefined) add(message.animation, "animation.mp4", "video");
  else add(message?.document, "file", "file");
  add(message?.video, "video.mp4", "video");
  add(message?.video_note, "video-note.mp4", "video");
  add(message?.voice, "voice.ogg", "audio");
  add(message?.audio, "audio.mp3", "audio");
  return found;
}

const UNSUPPORTED = ["sticker", "location", "venue", "contact", "poll", "dice", "game", "story", "checklist", "paid_media"];

function originName(origin: any): string {
  return origin?.sender_user !== undefined ? named(origin.sender_user) : String(origin?.sender_user_name ?? origin?.sender_chat?.title ?? origin?.chat?.title ?? "somebody");
}

/** Null for what is not a person's new message. */
function read(message: any, bot: Bot): Incoming | { moved: { from: string; to: string } } | null {
  const chat = message?.chat;
  if (typeof chat?.id !== "number" || typeof message.message_id !== "number") return null;
  if (typeof message.migrate_to_chat_id === "number") return { moved: { from: String(chat.id), to: String(message.migrate_to_chat_id) } };
  if (!["private", "group", "supergroup"].includes(chat.type) || typeof message.from?.id !== "number") return null;
  const group = chat.type !== "private";
  const files = filesOf(message);
  let text = String(message.text ?? message.caption ?? "");
  const unsupported = UNSUPPORTED.find((one) => message[one] !== undefined);
  if (text === "" && files.length === 0 && unsupported === undefined) return null;
  const me = bot.handle.toLowerCase();
  const reply = message.reply_to_message;
  // In a forum every message of a topic "replies" to the one that opened it.
  const replied = reply !== undefined && reply.forum_topic_created === undefined ? reply : undefined;
  let addressed = !group || String(replied?.from?.id ?? "") === bot.botKey;
  const cuts: [number, number][] = [];
  const entities: any[] = message.entities ?? message.caption_entities ?? [];
  for (const entity of Array.isArray(entities) ? entities : []) {
    const { offset, length } = entity ?? {};
    if (typeof offset !== "number" || typeof length !== "number") continue;
    const part = text.slice(offset, offset + length);
    if ((entity.type === "mention" && part.toLowerCase() === `@${me}`) || (entity.type === "text_mention" && String(entity.user?.id) === bot.botKey)) {
      addressed = true;
      cuts.push([offset, offset + length]);
    } else if (entity.type === "bot_command" && part.toLowerCase().endsWith(`@${me}`)) {
      addressed = true;
      cuts.push([offset + part.lastIndexOf("@"), offset + length]);
    }
  }
  for (const [from, to] of cuts.sort((a, b) => b[0] - a[0])) text = text.slice(0, from) + text.slice(to);
  text = text.replace(/^[ \t]+|[ \t]+$/g, "").replace(/^\/start$/, "/help");

  let quote: Quote | undefined;
  const picked = typeof message.quote?.text === "string" ? (message.quote.text as string) : null;
  if (message.forward_origin !== undefined) {
    const from = message.forward_origin.sender_user;
    quote = { name: originName(message.forward_origin), account: from === undefined ? null : String(from.id), text, own: String(from?.id) === bot.botKey, forwarded: true, picked: false };
    text = "";
  } else if (replied !== undefined || message.external_reply !== undefined) {
    const source = replied ?? message.external_reply;
    const from = source.from ?? source.origin?.sender_user;
    const quoted = filesOf(source);
    files.push(...quoted);
    quote = {
      name: replied === undefined ? originName(source.origin) : named(from),
      account: from === undefined ? null : String(from.id),
      text: picked ?? String(source.text ?? source.caption ?? quoted.map((one) => `[${one.kind}]`).join(" ")),
      own: String(from?.id) === bot.botKey,
      forwarded: false,
      picked: picked !== null,
    };
  }
  return {
    id: `${chat.id}:${message.message_id}`,
    conversation: String(chat.id),
    thread: group && message.is_topic_message === true && typeof message.message_thread_id === "number" ? String(message.message_thread_id) : null,
    replyTo: String(message.message_id),
    group,
    account: String(message.from.id),
    accountName: named(message.from),
    fromBot: message.from.is_bot === true,
    addressed,
    text,
    files,
    ...(quote === undefined ? {} : { quote }),
    ...(unsupported === undefined ? {} : { unsupported }),
    ...(typeof chat.title === "string" ? { title: chat.title } : {}),
  };
}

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

/** An album's parts come as messages of their own: they are gathered before any is taken. */
async function gathered(api: string, token: string, batch: any[], offset: number | undefined, signal: AbortSignal): Promise<any[]> {
  let found = batch;
  for (let waits = 0; waits < 3 && found.length < 100 && found.at(-1)?.message?.media_group_id !== undefined; waits += 1) {
    await sleep(1_000, signal);
    const again = await call(api, token, "getUpdates", { ...(offset === undefined ? {} : { offset }), timeout: 0, allowed_updates: ["message"] }, CALL_MS, signal);
    if (!Array.isArray(again) || again.length <= found.length) break;
    found = again;
  }
  return found;
}

function albums(events: { update: number; album: string | undefined; event: Incoming | { moved: { from: string; to: string } } | null }[]): typeof events {
  const merged: typeof events = [];
  for (const one of events) {
    const last = merged.at(-1);
    const event = one.event;
    if (one.album !== undefined && last?.album === one.album && last.event !== null && event !== null && "files" in last.event && "files" in event) {
      const first = last.event;
      const text = [first.text, event.text].filter((part) => part !== "").join("\n");
      merged[merged.length - 1] = { update: one.update, album: one.album, event: { ...first, text, addressed: first.addressed || event.addressed, files: [...first.files, ...event.files], replyTo: event.replyTo } };
    } else merged.push(one);
  }
  return merged;
}

async function listen(bot: Bot, take: Take, signal: AbortSignal): Promise<void> {
  const api = base(bot.api);
  const token = bot.keys["bot_token"] as string;
  const [kept, at] = (bot.cursor ?? "").split(":").map(Number);
  let offset = kept && at && Date.now() - at < OFFSET_AGE_MS ? kept : undefined;
  let first = true;
  while (!signal.aborted) {
    // The first ask does not wait, so that a working key shows at once.
    let batch = await call(api, token, "getUpdates", { ...(offset === undefined ? {} : { offset }), timeout: first ? 0 : POLL_S, allowed_updates: ["message"] }, (POLL_S + 10) * 1_000, signal);
    if (!Array.isArray(batch)) throw new Fault("garbage");
    bot.ready();
    batch = await gathered(api, token, batch, offset, signal);
    const updates = (batch as any[]).filter((one) => Number.isSafeInteger(one?.update_id));
    if (batch.length > 0 && updates.length === 0) throw new Fault("garbage");
    // Only what was already taken: a server that does not move on is not to be asked in a tight loop.
    if (offset !== undefined && updates.length > 0 && updates.every((one) => one.update_id < offset!)) await sleep(1_000, signal);
    for (const { update, event } of albums(updates.map((one) => ({ update: one.update_id as number, album: one.message?.media_group_id, event: read(one.message, bot) })))) {
      if (signal.aborted) return;
      if (event !== null) await take(event);
      offset = update + 1;
      await bot.save(`${offset}:${Date.now()}`);
    }
    // A server that answers a long poll at once, with nothing, is not to be asked in a tight loop.
    if (updates.length === 0 && !first) await sleep(250, signal);
    first = false;
  }
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

async function progress(bot: Bot, to: Address, view: Progress, ref: string | null): Promise<string> {
  const text = view.text.length > 3_500 ? `…${view.text.slice(-3_500)}` : view.text;
  const tail = [...view.steps.map((step) => `· ${step}`), `⏱ ${clock(view.seconds)}`].join("\n");
  const plain = [text, tail].filter((part) => part !== "").join("\n\n");
  const markup = [text === "" ? "" : html(text), `<i>${escaped(tail)}</i>`].filter((part) => part !== "").join("\n\n");
  if (ref !== null) {
    await written(bot, "editMessageText", { chat_id: Number(to.conversation), message_id: Number(ref) }, markup, plain);
    return ref;
  }
  const sent = await written(bot, "sendMessage", { ...target(to), ...replying(to) }, markup, plain);
  return String(sent?.message_id ?? "");
}

export const telegram: Adapter = {
  kind: "telegram",
  connect: "keys",
  keys: ["bot_token"],
  secret: ["bot_token"],
  agentOwnerConnects: false,
  caps: {
    limit: 3_500,
    unit: "chars",
    numbered: false,
    filesOut: true,
    filesIn: { max: FILE_IN_MAX },
    saysRefused: true,
    saysAway: true,
    saysFailed: true,
    saysUnknown: true,
    saysUnsupported: true,
    saysFileFailed: true,
    retryLimited: 3,
    progress: true,
    steps: 6,
    stepsForOwner: false,
    recent: "seen",
    rewrites: true,
    closing: false,
    keepsLinksOnNewBot: true,
    sharedAccounts: false,
  },

  async identify(keys, api) {
    const token = keys["bot_token"] ?? "";
    if (!TOKEN.test(token)) throw new Fault("keys_rejected");
    try {
      const me = await call(base(api), token, "getMe", {});
      const hook = await call(base(api), token, "getWebhookInfo", {});
      if (typeof me?.id !== "number" || typeof me.username !== "string") throw new Fault("garbage");
      if (typeof hook?.url === "string" && hook.url !== "") throw new Fault("webhook_set");
      return { botKey: String(me.id), name: named(me), handle: me.username };
    } catch (error) {
      throw error instanceof Refused ? new Fault("keys_rejected") : error;
    }
  },

  listen,

  async send(bot, to, piece) {
    if (piece.into != null) {
      await written(bot, "editMessageText", { chat_id: Number(to.conversation), message_id: Number(piece.into) }, html(piece.text), piece.text);
      return piece.into;
    }
    const sent = await written(bot, "sendMessage", { ...target(to), ...replying(to) }, html(piece.text), piece.text);
    return String(sent?.message_id ?? "");
  },

  async sendFile(bot, to, file) {
    const photo = /^image\/(jpeg|png)$/.test(file.type) && file.bytes.length <= PHOTO_MAX;
    if (file.bytes.length > FILE_OUT_MAX) throw new Fault("too_large");
    const form = new FormData();
    for (const [key, value] of Object.entries(target(to))) form.set(key, String(value));
    form.set(photo ? "photo" : "document", new Blob([new Uint8Array(file.bytes)], { type: file.type }), file.name);
    const sent = await call(base(bot.api), bot.keys["bot_token"] as string, photo ? "sendPhoto" : "sendDocument", form, FILE_MS);
    return String(sent?.message_id ?? "");
  },

  progress,

  async remove(bot, to, ref) {
    await call(base(bot.api), bot.keys["bot_token"] as string, "deleteMessage", { chat_id: Number(to.conversation), message_id: Number(ref) });
  },

  async fetchFile(bot, ref, max) {
    const token = bot.keys["bot_token"] as string;
    const found = await call(base(bot.api), token, "getFile", { file_id: ref });
    const path = String(found?.file_path ?? "");
    if (!/^[\w./-]+$/.test(path) || path.includes("..") || path.startsWith("/")) throw new Fault("refused");
    try {
      const response = await fetch(`${base(bot.api)}/file/bot${token}/${path}`, { redirect: "error", signal: AbortSignal.timeout(FILE_MS) });
      if (!response.ok) throw new Fault("refused");
      return await capped(response, Math.min(max, FILE_IN_MAX));
    } catch (error) {
      throw error instanceof Fault ? error : new Fault("unknown");
    }
  },
};
