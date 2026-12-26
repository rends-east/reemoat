import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { Outside, OutsideError } from "../outside.js";
import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Past, type Quote, type Take } from "./types.js";

/** Slack by Socket Mode. The socket's address carries a ticket and a command's answer address a token: neither is passed on. */

const API = "https://slack.com";
const CALL_MS = 10_000;
const FILE_MS = 60_000;
const REPLY_MAX = 10 * 1024 * 1024;
const FILE_IN_MAX = 20 * 1024 * 1024;
const HELLO_MS = 10_000;
const PING_MS = 20_000;
/** A connection Slack asks to replace sooner than this is not replaced in a tight loop. */
const SHORT_MS = 5_000;
/** How long a mention waits for the same message as a `message` event, which is the one with the files. */
const TWIN_MS = 1_500;
const ANSWER_MS = 30 * 60_000;
const REMEMBERED = 2_000;
const REPLY_PAGES = 5;
const SIGN = "eyes";
const COMMANDS = new Set(["/new", "/clear", "/issue", "/help", "/link"]);
const KEYS = new Set(["invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive", "not_allowed_token_type"]);
const PASSING = new Set(["internal_error", "fatal_error", "service_unavailable", "request_timeout"]);

const names = new Map<string, string>();
const answers = new Map<string, { url: string; until: number }>();

function remember<T>(map: Map<string, T>, key: string, value: T): T {
  if (map.size >= REMEMBERED) map.delete(map.keys().next().value as string);
  map.set(key, value);
  return value;
}

async function request(url: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<{ response: Response; text: string }> {
  const limit = AbortSignal.timeout(ms);
  try {
    const response = await fetch(url, { ...init, redirect: "error", signal: signal === undefined ? limit : AbortSignal.any([limit, signal]) });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body as AsyncIterable<Uint8Array> | null) ?? []) {
      size += chunk.length;
      if (size > REPLY_MAX) throw new Fault("too_large");
      chunks.push(chunk);
    }
    return { response, text: Buffer.concat(chunks).toString("utf8") };
  } catch (error) {
    // Its words would name the address.
    throw error instanceof Fault ? error : new Fault("unknown");
  }
}

const tooOften = (response: Response): Fault => new Fault("rate_limited", Math.max(1, Number(response.headers.get("retry-after")) || 1) * 1_000);

async function call(api: string | null, token: string, method: string, fields: Record<string, string> = {}, signal?: AbortSignal): Promise<any> {
  const init = { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() };
  const { response, text } = await request(`${(api ?? API).replace(/\/+$/, "")}/api/${method}`, init, CALL_MS, signal);
  if (response.status === 429) throw tooOften(response);
  if (response.status >= 500) throw new Fault("unknown");
  let read: any;
  try {
    read = JSON.parse(text);
  } catch {
    read = null;
  }
  if (read?.ok === true) return read;
  const why = read?.error;
  if (typeof why !== "string") throw new Fault("garbage");
  if (why === "ratelimited" || why === "rate_limited") throw tooOften(response);
  if (KEYS.has(why)) throw new Fault("keys_rejected");
  if (why === "already_reacted" || why === "no_reaction") return read;
  throw new Fault(PASSING.has(why) ? "unknown" : "refused");
}

/** An address Slack handed us: its own hosts over TLS, or the stand-in's one host. */
function handed(api: string | null, address: unknown, protocol: "wss:" | "https:", own: (host: string) => boolean): URL {
  let url: URL;
  try {
    url = new URL(String(address));
  } catch {
    throw new Fault("garbage");
  }
  const fine = api === null ? url.protocol === protocol && own(url.hostname) : url.host === new URL(api).host;
  if (!fine || url.username !== "" || url.password !== "") throw new Fault("refused");
  return url;
}

async function socketAddress(api: string | null, appToken: string, signal?: AbortSignal): Promise<string> {
  const opened = await call(api, appToken, "apps.connections.open", {}, signal);
  return handed(api, opened.url, "wss:", (host) => host.endsWith(".slack.com")).href;
}

const dial = (url: string): WebSocket => new WebSocket(url, { handshakeTimeout: HELLO_MS, maxPayload: REPLY_MAX, followRedirects: false, perMessageDeflate: false });

function parsed(data: unknown): any {
  try {
    return JSON.parse(String(data));
  } catch {
    return null;
  }
}

/** Which app the socket of this token is for. */
function appOf(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = dial(url);
    const over = (app: unknown): void => {
      clearTimeout(timer);
      socket.terminate();
      if (typeof app === "string") resolve(app);
      else reject(new Fault("unreachable"));
    };
    const timer = setTimeout(over, HELLO_MS);
    socket.on("message", (data) => {
      const read = parsed(data);
      if (read?.type === "hello") over(read.connection_info?.app_id);
    });
    socket.on("error", () => over(null));
    socket.on("close", () => over(null));
  });
}

async function nameOf(bot: Bot, user: string): Promise<string> {
  const key = `${bot.id} ${user}`;
  const known = names.get(key);
  if (known !== undefined) return known;
  try {
    const found = (await call(bot.api, bot.keys["bot_token"] as string, "users.info", { user })).user;
    return remember(names, key, String(found?.profile?.display_name || found?.real_name || found?.name || user));
  } catch {
    // A name is nothing to hold a message back for.
    return user;
  }
}

/** A channel's name, where the app was given the right to read it. */
async function titleOf(bot: Bot, channel: string): Promise<string> {
  const key = `${bot.id} ${channel}`;
  const known = names.get(key);
  if (known !== undefined) return known;
  try {
    const found = await call(bot.api, bot.keys["bot_token"] as string, "conversations.info", { channel });
    return remember(names, key, String(found.channel?.name ?? ""));
  } catch (error) {
    return error instanceof Fault && error.code === "refused" ? remember(names, key, "") : "";
  }
}

/** Slack's markup of names and links as plain words, with the bot's own mention taken out. */
function plain(text: string, me: string): string {
  return text
    .replace(new RegExp(`<@${me}(\\|[^>]*)?>`, "g"), "")
    .replace(/<([^<>]*)>/g, (_all, body: string) => {
      const bar = body.indexOf("|");
      const target = bar < 0 ? body : body.slice(0, bar);
      const label = bar < 0 ? null : body.slice(bar + 1);
      if (target.startsWith("@") || target.startsWith("#")) return `${target[0]}${label ?? target.slice(1)}`;
      if (target.startsWith("!")) return label ?? `@${target.slice(1).split("^")[0]}`;
      const bare = target.replace(/^mailto:/, "");
      return label === null || label === bare ? bare : `${label} (${bare})`;
    })
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replace(/^[ \t]+|[ \t]+$/g, "");
}

function filesOf(files: unknown): FileRef[] {
  const found: FileRef[] = [];
  for (const file of Array.isArray(files) ? files : []) {
    const ref = file?.url_private_download ?? file?.url_private;
    // Outside files live elsewhere, and are not to be handed our token.
    if (typeof ref !== "string" || file.mode === "external" || file.is_external === true) continue;
    const kind = /^(image|audio|video)\//.exec(String(file.mimetype))?.[1] as "image" | "audio" | "video" | undefined;
    found.push({ ref, name: String(file.name ?? "file"), kind: kind ?? "file", ...(typeof file.size === "number" ? { size: file.size } : {}) });
  }
  return found;
}

/** A message shared into this one. */
function quoteOf(attachments: unknown, team: string, me: string): Quote | undefined {
  const shared = (Array.isArray(attachments) ? attachments : []).find((one) => one?.is_msg_unfurl === true || one?.is_share === true);
  if (shared === undefined) return undefined;
  const author = typeof shared.author_id === "string" ? shared.author_id : null;
  return { name: String(shared.author_name ?? author ?? "somebody"), account: author === null ? null : `${team}:${author}`, text: plain(String(shared.text ?? ""), me), own: author === me, forwarded: true, picked: false };
}

/** Null for what is not a person's new message in this workspace. */
async function message(bot: Bot, payload: any): Promise<Incoming | null> {
  const event = payload?.event;
  const team = bot.keys["team_id"] as string;
  const me = bot.keys["bot_user_id"] as string;
  if (event?.type !== "message" && event?.type !== "app_mention") return null;
  if (event.subtype !== undefined && event.subtype !== "file_share" && event.subtype !== "thread_broadcast") return null;
  if (typeof event.user !== "string" || typeof event.channel !== "string" || typeof event.ts !== "string") return null;
  if (event.bot_id !== undefined || event.user === me) return null;
  if (payload.team_id !== team || (event.user_team ?? event.team ?? team) !== team) return null;
  const group = event.channel_type === undefined ? !event.channel.startsWith("D") : event.channel_type !== "im";
  const raw = String(event.text ?? "");
  const files = filesOf(event.files);
  const quote = quoteOf(event.attachments, team, me);
  const text = plain(raw, me);
  if (raw === "" && files.length === 0 && quote === undefined) return null;
  const addressed = !group || event.type === "app_mention" || raw.includes(`<@${me}>`) || raw.includes(`<@${me}|`);
  const inThread = typeof event.thread_ts === "string" && event.thread_ts !== event.ts ? (event.thread_ts as string) : null;
  const title = group && addressed ? await titleOf(bot, event.channel) : "";
  return {
    id: `${event.channel}:${event.ts}`,
    conversation: event.channel,
    thread: group ? (inThread ?? event.ts) : null,
    replyTo: !group && inThread !== null ? `${event.ts}/${inThread}` : event.ts,
    group,
    account: `${team}:${event.user}`,
    accountName: await nameOf(bot, event.user),
    fromBot: false,
    addressed,
    text,
    files,
    ...(quote === undefined ? {} : { quote }),
    ...(title === "" ? {} : { title }),
  };
}

/** Slack's own command: what it answers in a channel is seen by its author alone. */
async function command(bot: Bot, payload: any): Promise<Incoming | null> {
  const team = bot.keys["team_id"] as string;
  const { command: name, user_id: user, channel_id: channel, trigger_id: trigger } = payload ?? {};
  if (!COMMANDS.has(name) || payload.team_id !== team || typeof user !== "string" || typeof channel !== "string" || typeof trigger !== "string") return null;
  const group = !channel.startsWith("D");
  let replyTo: string | null = null;
  if (group) {
    const url = handed(bot.api, payload.response_url, "https:", (host) => host === "hooks.slack.com").href;
    replyTo = `slash:${randomUUID()}`;
    remember(answers, replyTo, { url, until: Date.now() + ANSWER_MS });
  }
  return {
    id: `${channel}:cmd-${trigger}`,
    conversation: channel,
    thread: null,
    replyTo,
    group,
    account: `${team}:${user}`,
    accountName: await nameOf(bot, user),
    fromBot: false,
    addressed: true,
    text: plain(`${name} ${String(payload.text ?? "")}`, bot.keys["bot_user_id"] as string),
    files: [],
    slash: true,
  };
}

/** One socket until Slack wants another (resolves) or it breaks (throws). An envelope is acked once its record is in. */
function session(bot: Bot, url: string, take: Take, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = dial(url);
    const opened = Date.now();
    const mentions = new Map<string, { envelope: any; timer: NodeJS.Timeout }>();
    let chain: Promise<unknown> = Promise.resolve();
    let over = false;
    let alive = true;
    const finish = (fault?: Fault): void => {
      if (over) return;
      over = true;
      clearInterval(beat);
      clearTimeout(greeting);
      for (const held of mentions.values()) clearTimeout(held.timer);
      signal.removeEventListener("abort", stop);
      socket.terminate();
      if (fault === undefined) resolve();
      else reject(fault);
    };
    const stop = (): void => finish();
    const ack = (envelope: any): void => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
    };
    const handle = (envelope: any, twin?: any): void => {
      chain = chain
        .then(async () => {
          if (over || signal.aborted) return;
          const event = envelope.type === "slash_commands" ? await command(bot, envelope.payload) : envelope.type === "events_api" ? await message(bot, envelope.payload) : null;
          if (event !== null) await take(event);
          ack(envelope);
          if (twin !== undefined) ack(twin);
        })
        // Not acked, Slack hands it over again.
        .catch(() => {});
    };
    const beat = setInterval(() => {
      if (!alive) return finish(new Fault("unreachable"));
      alive = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, PING_MS);
    const greeting = setTimeout(() => finish(new Fault("unreachable")), HELLO_MS);
    signal.addEventListener("abort", stop, { once: true });
    socket.on("pong", () => (alive = true));
    socket.on("ping", () => (alive = true));
    // A close follows.
    socket.on("error", () => {});
    socket.on("close", () => finish(new Fault("unreachable")));
    socket.on("message", (data) => {
      alive = true;
      const envelope = parsed(data);
      if (typeof envelope?.type !== "string") return finish(new Fault("garbage"));
      if (envelope.type === "hello") {
        clearTimeout(greeting);
        return bot.ready();
      }
      if (envelope.type === "disconnect") {
        if (envelope.reason === "link_disabled") return finish(new Fault("refused"));
        const short = Date.now() - opened < SHORT_MS;
        return void chain.then(() => finish(short ? new Fault("unreachable") : undefined));
      }
      if (typeof envelope.envelope_id !== "string") return;
      const event = envelope.type === "events_api" ? envelope.payload?.event : undefined;
      const key = `${event?.channel}:${event?.ts}`;
      if (event?.type === "app_mention") {
        const timer = setTimeout(() => {
          mentions.delete(key);
          handle(envelope);
        }, TWIN_MS);
        clearTimeout(mentions.get(key)?.timer);
        mentions.set(key, { envelope, timer });
        return;
      }
      const held = event?.type === "message" ? mentions.get(key) : undefined;
      if (held !== undefined) {
        clearTimeout(held.timer);
        mentions.delete(key);
      }
      handle(envelope, held?.envelope);
    });
    if (signal.aborted) finish();
  });
}

const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** A private address made of an account is `team:user`, and Slack takes the user. */
const channelOf = (conversation: string): string => conversation.slice(conversation.indexOf(":") + 1);

/** The message a reaction goes on; none for a command. */
const stampOf = (to: Address): string | null => (to.replyTo === null || to.replyTo.startsWith("slash:") ? null : (to.replyTo.split("/")[0] as string));

async function answerCommand(to: Address, text: string): Promise<string> {
  const held = answers.get(to.replyTo as string);
  // Said aloud in the channel is the one thing it must not be.
  if (held === undefined || held.until < Date.now()) throw new Fault("refused");
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response_type: "ephemeral", text }) };
  const { response } = await request(held.url, init, CALL_MS);
  if (response.status === 429) throw tooOften(response);
  if (!response.ok) throw new Fault(response.status >= 500 ? "unknown" : "refused");
  return "";
}

async function history(bot: Bot, at: { conversation: string; thread: string | null }, limit: number): Promise<Past[]> {
  const token = bot.keys["bot_token"] as string;
  const me = bot.keys["bot_user_id"] as string;
  const team = bot.keys["team_id"] as string;
  const spoken = (one: any): boolean => typeof one?.user === "string" && (one.subtype === undefined || one.subtype === "file_share" || one.subtype === "thread_broadcast" || one.user === me);
  let found: any[] = [];
  if (at.thread === null) {
    const read = await call(bot.api, token, "conversations.history", { channel: at.conversation, limit: String(limit) });
    found = (Array.isArray(read.messages) ? read.messages : []).filter(spoken).reverse();
  } else {
    // A thread is given oldest first: the last ones are at the end.
    let cursor = "";
    for (let page = 0; page < REPLY_PAGES; page += 1) {
      const read = await call(bot.api, token, "conversations.replies", { channel: at.conversation, ts: at.thread, limit: "200", ...(cursor === "" ? {} : { cursor }) });
      found = [...found, ...(Array.isArray(read.messages) ? read.messages : []).filter(spoken)].slice(-limit);
      cursor = String(read.response_metadata?.next_cursor ?? "");
      if (cursor === "") break;
    }
  }
  const past: Past[] = [];
  for (const one of found) {
    const own = one.user === me;
    past.push({ account: `${one.team ?? team}:${one.user}`, name: own ? bot.name : await nameOf(bot, one.user), text: plain(String(one.text ?? ""), me), own, at: Number(one.ts) * 1_000 });
  }
  return past;
}

export const slack: Adapter = {
  kind: "slack",
  connect: "keys",
  keys: ["bot_token", "app_token"],
  secret: ["bot_token", "app_token"],
  agentOwnerConnects: true,
  caps: {
    limit: 11_500,
    unit: "chars",
    numbered: false,
    filesOut: false,
    filesIn: { max: FILE_IN_MAX, count: 10 },
    saysRefused: false,
    saysAway: false,
    saysFailed: false,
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
    sharedAccounts: true,
  },

  async identify(keys, api) {
    const token = keys["bot_token"] ?? "";
    const app = keys["app_token"] ?? "";
    if (!/^xoxb-[\w-]{1,300}$/.test(token) || !/^xapp-[\w-]{1,300}$/.test(app)) throw new Fault("keys_rejected");
    try {
      const me = await call(api, token, "auth.test");
      if (typeof me.team_id !== "string" || typeof me.user_id !== "string" || typeof me.bot_id !== "string") throw new Fault("keys_rejected");
      const found = (await call(api, token, "bots.info", { bot: me.bot_id })).bot;
      if (typeof found?.app_id !== "string") throw new Fault("garbage");
      if ((await appOf(await socketAddress(api, app))) !== found.app_id) throw new Fault("keys_rejected");
      return { botKey: found.app_id, name: String(found.name ?? me.user), handle: String(me.user), more: { team_id: me.team_id, bot_user_id: me.user_id } };
    } catch (error) {
      // A right that is missing is the keys' fault too.
      throw error instanceof Fault && error.code === "refused" ? new Fault("keys_rejected") : error;
    }
  },

  async listen(bot, take, signal) {
    while (!signal.aborted) await session(bot, await socketAddress(bot.api, bot.keys["app_token"] as string, signal), take, signal);
  },

  async send(bot, to, piece) {
    // Slack's own form of a link.
    const text = escaped(piece.text).replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)|]+)\)/g, "<$2|$1>");
    if (to.replyTo?.startsWith("slash:") === true) return answerCommand(to, text);
    const thread = to.group ? to.thread : (to.replyTo?.split("/")[1] ?? null);
    const sent = await call(bot.api, bot.keys["bot_token"] as string, "chat.postMessage", {
      channel: channelOf(to.conversation),
      text,
      unfurl_links: "false",
      unfurl_media: "false",
      ...(thread === null ? {} : { thread_ts: thread }),
    });
    return String(sent.ts ?? "");
  },

  async sign(bot, to, on, ref) {
    const stamp = ref ?? stampOf(to);
    if (stamp === null) return null;
    await call(bot.api, bot.keys["bot_token"] as string, on ? "reactions.add" : "reactions.remove", { channel: channelOf(to.conversation), name: SIGN, timestamp: stamp });
    return stamp;
  },

  history,

  async fetchFile(bot, ref, max) {
    const url = handed(bot.api, ref, "https:", (host) => host === "files.slack.com");
    const outside = Outside.create(bot.api === null ? {} : { hooks: { allow: () => true } });
    try {
      const answer = await outside.send(url.href, { headers: { authorization: `Bearer ${bot.keys["bot_token"]}` }, timeoutMs: FILE_MS, maxBytes: Math.min(max, FILE_IN_MAX), hosts: [url.hostname] });
      // Without the right to read files Slack answers with its sign-in page.
      if (answer.status !== 200 || (String(answer.headers["content-type"]).startsWith("text/html") && !/\.html?$/i.test(url.pathname))) throw new Fault("refused");
      return answer.body;
    } catch (error) {
      if (error instanceof Fault) throw error;
      throw new Fault(error instanceof OutsideError && error.code === "too_large" ? "too_large" : "unknown");
    }
  },
};
