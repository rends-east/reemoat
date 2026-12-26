import { WebSocket } from "ws";
import { Outside, OutsideError } from "../outside.js";
import { Fault, type Adapter, type Address, type Bot, type FileRef, type Incoming, type Quote, type Take } from "./types.js";

/** DingTalk's robot in Stream mode. The socket's address carries a ticket: nothing `fetch` or `ws` says is passed on. */

const API = "https://api.dingtalk.com";
const TOPIC = "/v1.0/im/bot/messages/get";
const CALL_MS = 10_000;
const FILE_MS = 60_000;
const REPLY_MAX = 4 * 1024 * 1024;
const FILE_IN_MAX = 20 * 1024 * 1024;
const IMAGE_MAX = 10 * 1024 * 1024;
const IMAGES_MAX = 4;
const RECORD_MAX = 100;
const OPEN_MS = 10_000;
const PING_MS = 20_000;
const SHORT_MS = 5_000;
const RENEW_MS = 5 * 60_000;
const RECEIVED = "收到";
const DONE = "Done";

const tokens = new Map<string, { secret: string; token: string; until: number }>();

async function post(api: string | null, path: string, body: unknown, token: string | null, signal?: AbortSignal): Promise<{ status: number; read: any }> {
  const limit = AbortSignal.timeout(CALL_MS);
  try {
    const response = await fetch(`${(api ?? API).replace(/\/+$/, "")}${path}`, {
      method: "POST",
      redirect: "error",
      signal: signal === undefined ? limit : AbortSignal.any([limit, signal]),
      headers: { "content-type": "application/json", accept: "application/json", ...(token === null ? {} : { "x-acs-dingtalk-access-token": token }) },
      body: JSON.stringify(body),
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body as AsyncIterable<Uint8Array> | null) ?? []) {
      size += chunk.length;
      if (size > REPLY_MAX) throw new Fault("too_large");
      chunks.push(chunk);
    }
    return { status: response.status, read: parsed(Buffer.concat(chunks).toString("utf8")) };
  } catch (error) {
    throw error instanceof Fault ? error : new Fault("unknown");
  }
}

function parsed(data: unknown): any {
  try {
    return JSON.parse(String(data));
  } catch {
    return null;
  }
}

function faultOf(status: number, read: any): Fault {
  const code = String(read?.code ?? "");
  if (status === 429 || /QpsLimit|Throttling/i.test(code)) return new Fault("rate_limited", 1_000);
  if (status >= 500) return new Fault("unknown");
  if (read === null) return new Fault("garbage");
  return new Fault("refused");
}

async function accessToken(api: string | null, id: string, secret: string, signal?: AbortSignal): Promise<string> {
  const held = tokens.get(id);
  if (held !== undefined && held.secret === secret && held.until > Date.now()) return held.token;
  const { status, read } = await post(api, "/v1.0/oauth2/accessToken", { appKey: id, appSecret: secret }, null, signal);
  if (status === 200 && typeof read?.accessToken === "string") {
    tokens.set(id, { secret, token: read.accessToken, until: Date.now() + Math.max(60_000, Number(read.expireIn ?? 7_200) * 1_000 - RENEW_MS) });
    return read.accessToken;
  }
  const fault = faultOf(status, read);
  throw fault.code === "refused" ? new Fault("keys_rejected") : fault;
}

/** One call with the app's token, renewed once if DingTalk no longer takes it. */
async function call(bot: Bot, path: string, body: unknown): Promise<any> {
  const id = bot.keys["client_id"] as string;
  for (let tries = 0; ; tries += 1) {
    const token = await accessToken(bot.api, id, bot.keys["client_secret"] as string);
    const { status, read } = await post(bot.api, path, body, token);
    if (status === 200 && read !== null) return read;
    const stale = status === 401 || /InvalidAuthentication|accessToken/i.test(String(read?.code ?? ""));
    if (!stale || tries > 0) throw faultOf(status, read);
    tokens.delete(id);
  }
}

/** An address DingTalk handed us: its own hosts over TLS, or the stand-in's one host. */
function handed(api: string | null, address: unknown, protocol: "wss:" | "https:", hosts: string[]): URL {
  let url: URL;
  try {
    url = new URL(String(address));
  } catch {
    throw new Fault("garbage");
  }
  if (api === null && protocol === "https:" && url.protocol === "http:") url.protocol = "https:";
  const fine = api === null ? url.protocol === protocol && hosts.some((host) => url.hostname.endsWith(host)) : url.host === new URL(api).host;
  if (!fine || url.username !== "" || url.password !== "") throw new Fault("refused");
  return url;
}

/** Some fields come as an object or as the same written out. */
const object = (value: unknown): any => (typeof value === "string" ? parsed(value) : value) ?? {};

interface Content {
  text: string;
  files: FileRef[];
}

/** The words and files of one message body, of the message itself or of the one it replies to. */
function contentOf(type: string, content: any, plain: unknown): Content | null {
  const files: FileRef[] = [];
  const add = (code: unknown, name: unknown, kind: FileRef["kind"]): void => {
    if (typeof code === "string" && code !== "") files.push({ ref: code, name: typeof name === "string" && name !== "" ? name : kind === "image" ? "image.png" : kind, kind });
  };
  switch (type) {
    case "text":
      return { text: String(plain ?? content.text ?? ""), files };
    case "richText": {
      let text = "";
      for (const one of Array.isArray(content.richText) ? content.richText : []) {
        if (typeof one?.text === "string") text += one.text;
        else if (one?.type === "picture") add(one.downloadCode, undefined, "image");
      }
      return { text, files };
    }
    case "picture":
      add(content.downloadCode, undefined, "image");
      return { text: "", files };
    case "file":
      add(content.downloadCode, content.fileName, "file");
      return { text: "", files };
    case "video":
      add(content.downloadCode, content.fileName, "video");
      return { text: "", files };
    case "audio":
      add(content.downloadCode, content.fileName, "audio");
      return { text: String(content.recognition ?? ""), files };
    case "interactiveCard":
      return { text: String(content.biz_custom_action_url ?? "[card]"), files };
    default:
      return null;
  }
}

/** A forwarded run of messages, as quoted words and whatever pictures came with them. */
function recordOf(content: any, files: FileRef[]): Quote {
  const list = object(content.chatRecord);
  const lines: string[] = [];
  for (const one of (Array.isArray(list) ? list : []).slice(0, RECORD_MAX)) {
    const type = String(one?.msgType ?? one?.msgtype ?? "text");
    const words = typeof one?.content === "string" ? one.content : String(one?.content?.text ?? "");
    if (one?.downloadCode !== undefined && type === "picture") files.push({ ref: String(one.downloadCode), name: "image.png", kind: "image" });
    lines.push(`${String(one?.senderNick ?? "somebody")}: ${words === "" ? `[${type}]` : words}`);
  }
  return { name: "a forwarded chat", account: null, text: lines.join("\n") || String(content.summary ?? "[chat record]"), own: false, forwarded: true, picked: false };
}

/** Null for what is not a person of the app's own organisation writing to the robot. */
function read(data: any): Incoming | null {
  const { msgId, msgtype, conversationId, senderStaffId: account, senderId } = data ?? {};
  if (typeof msgId !== "string" || typeof conversationId !== "string" || typeof account !== "string" || account === "") return null;
  if (data.senderCorpId !== undefined && data.chatbotCorpId !== undefined && data.senderCorpId !== data.chatbotCorpId) return null;
  const group = data.conversationType === "2";
  const content = object(data.content);
  const own = contentOf(msgtype, content, data.text?.content);
  const files = own?.files ?? [];
  let text = (own?.text ?? "").trim();
  let quote: Quote | undefined;
  let unsupported: string | undefined;
  if (msgtype === "chatRecord") quote = recordOf(content, files);
  else if (own === null) unsupported = String(msgtype ?? "unknown").slice(0, 40);
  const reply = data.text?.isReplyMsg === true ? data.text.repliedMsg : content.isReplyMsg === true ? content.repliedMsg : undefined;
  if (reply !== undefined) {
    const body = object(reply.content);
    const said = contentOf(String(reply.msgType ?? "text"), body, body.text);
    files.push(...(said?.files ?? []));
    const bot = reply.senderId !== undefined && reply.senderId === data.chatbotUserId;
    const self = reply.senderId !== undefined && reply.senderId === senderId;
    const words = said?.text || (said?.files ?? []).map((file) => `[${file.kind}]`).join(" ") || `[${reply.msgType ?? "message"}]`;
    quote = { name: self ? String(data.senderNick ?? account) : "somebody", account: self ? account : null, text: words, own: bot, forwarded: false, picked: false };
  }
  let images = 0;
  const taken = files.filter((file) => file.kind !== "image" || ++images <= IMAGES_MAX);
  if (taken.length < files.length) text = `${text}\n[image not received: too many]`.trim();
  if (text === "" && taken.length === 0 && quote === undefined && unsupported === undefined) return null;
  return {
    id: msgId,
    conversation: group ? conversationId : account,
    thread: null,
    // The reaction needs both.
    replyTo: `${msgId} ${conversationId}`,
    group,
    account,
    accountName: String(data.senderNick ?? account),
    fromBot: senderId !== undefined && senderId === data.chatbotUserId,
    addressed: !group || data.isInAtList !== false,
    text,
    files: taken,
    ...(quote === undefined ? {} : { quote }),
    ...(unsupported === undefined ? {} : { unsupported }),
    ...(group && typeof data.conversationTitle === "string" ? { title: data.conversationTitle } : {}),
  };
}

async function socketAddress(bot: Bot, signal: AbortSignal): Promise<string> {
  const id = bot.keys["client_id"] as string;
  const secret = bot.keys["client_secret"] as string;
  // The gateway says only that it refused; the token call says whether the keys are the reason.
  await accessToken(bot.api, id, secret, signal);
  const wanted = { clientId: id, clientSecret: secret, ua: "reemoat", subscriptions: [{ type: "CALLBACK", topic: TOPIC }] };
  const { status, read: opened } = await post(bot.api, "/v1.0/gateway/connections/open", wanted, null, signal);
  if (status !== 200 || typeof opened?.ticket !== "string") throw faultOf(status, opened);
  const url = handed(bot.api, opened.endpoint, "wss:", [".dingtalk.com"]);
  url.searchParams.set("ticket", opened.ticket);
  return url.href;
}

/** One socket until DingTalk wants another (resolves) or it breaks (throws). A frame is acked once its record is in. */
function session(bot: Bot, url: string, take: Take, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { handshakeTimeout: OPEN_MS, maxPayload: REPLY_MAX, followRedirects: false, perMessageDeflate: false });
    const opened = Date.now();
    let chain: Promise<unknown> = Promise.resolve();
    let over = false;
    let alive = true;
    const finish = (fault?: Fault): void => {
      if (over) return;
      over = true;
      clearInterval(beat);
      signal.removeEventListener("abort", stop);
      socket.terminate();
      if (fault === undefined) resolve();
      else reject(fault);
    };
    const stop = (): void => finish();
    const answer = (headers: unknown, data: string): void => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ code: 200, headers, message: "OK", data }));
    };
    const beat = setInterval(() => {
      if (!alive) return finish(new Fault("unreachable"));
      alive = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, PING_MS);
    signal.addEventListener("abort", stop, { once: true });
    socket.on("open", () => bot.ready());
    socket.on("pong", () => (alive = true));
    socket.on("ping", () => (alive = true));
    // A close follows.
    socket.on("error", () => {});
    socket.on("close", () => finish(new Fault("unreachable")));
    socket.on("message", (raw) => {
      alive = true;
      const frame = parsed(raw);
      const headers = frame?.headers;
      if (typeof frame?.type !== "string" || typeof headers !== "object" || headers === null) return finish(new Fault("garbage"));
      if (frame.type === "SYSTEM") {
        if (headers.topic === "ping") answer(headers, String(frame.data ?? ""));
        if (headers.topic === "disconnect") {
          const short = Date.now() - opened < SHORT_MS;
          void chain.then(() => finish(short ? new Fault("unreachable") : undefined));
        }
        return;
      }
      chain = chain
        .then(async () => {
          if (over || signal.aborted) return;
          const event = frame.type === "CALLBACK" && headers.topic === TOPIC ? read(object(frame.data)) : null;
          if (event !== null) await take(event);
          answer({ contentType: "application/json", messageId: headers.messageId }, JSON.stringify({ response: null }));
        })
        // Not acked, DingTalk hands it over again.
        .catch(() => {});
    });
    if (signal.aborted) finish();
  });
}

const robot = (bot: Bot): string => bot.keys["client_id"] as string;

/** The message and the conversation a reaction goes on. */
function stampOf(to: Address): { openMsgId: string; openConversationId: string } | null {
  const [openMsgId, openConversationId] = (to.replyTo ?? "").split(" ");
  return openMsgId && openConversationId ? { openMsgId, openConversationId } : null;
}

const emotion = (bot: Bot, how: "reply" | "recall", at: object, words: string): Promise<unknown> =>
  call(bot, `/v1.0/robot/emotion/${how}`, { robotCode: robot(bot), ...at, emotionType: 2, emotionName: words, textEmotion: { emotionId: "2659900", emotionName: words, text: words, backgroundId: "im_bg_1" } });

export const dingtalk: Adapter = {
  kind: "dingtalk",
  connect: "keys",
  keys: ["client_id", "client_secret"],
  secret: ["client_secret"],
  agentOwnerConnects: true,
  caps: {
    limit: 14_000,
    unit: "bytes",
    numbered: false,
    filesOut: false,
    filesIn: { max: FILE_IN_MAX, image: IMAGE_MAX },
    saysRefused: false,
    saysAway: false,
    saysFailed: true,
    saysUnknown: false,
    saysUnsupported: false,
    saysFileFailed: true,
    retryLimited: 0,
    progress: false,
    steps: 0,
    stepsForOwner: false,
    recent: null,
    rewrites: false,
    closing: false,
    keepsLinksOnNewBot: false,
    sharedAccounts: false,
    linkBy: "code",
  },

  async identify(keys, api) {
    const id = keys["client_id"] ?? "";
    if (!/^[\w-]{1,100}$/.test(id)) throw new Fault("keys_rejected");
    tokens.delete(id);
    await accessToken(api, id, keys["client_secret"] ?? "");
    return { botKey: id, name: "DingTalk robot", handle: id };
  },

  async listen(bot, take, signal) {
    while (!signal.aborted) await session(bot, await socketAddress(bot, signal), take, signal);
  },

  async send(bot, to, piece) {
    const asked = to.group && piece.asked !== undefined ? [...`${piece.asked.name}: ${piece.asked.text}`.replace(/\s+/g, " ")] : null;
    const above = asked === null ? "" : `> ${asked.slice(0, 80).join("")}${asked.length > 80 ? "…" : ""}\n\n`;
    const title = [...(piece.text.split("\n").find((line) => line.trim() !== "") ?? "").replace(/^[#>*\s]+/, "")].slice(0, 40).join("") || "reemoat";
    const message = { robotCode: robot(bot), msgKey: "sampleMarkdown", msgParam: JSON.stringify({ title, text: `${above}${piece.text}` }) };
    const sent = to.group
      ? await call(bot, "/v1.0/robot/groupMessages/send", { ...message, openConversationId: to.conversation })
      : await call(bot, "/v1.0/robot/oToMessages/batchSend", { ...message, userIds: [to.conversation] });
    if (sent.flowControlledStaffIdList?.length > 0) throw new Fault("rate_limited", 1_000);
    if (sent.invalidStaffIdList?.length > 0) throw new Fault("refused");
    return String(sent.processQueryKey ?? "");
  },

  async sign(bot, to, on, ref, done) {
    const at = stampOf(to);
    if (at === null) return null;
    if (on) {
      await emotion(bot, "reply", at, RECEIVED);
      return at.openMsgId;
    }
    await emotion(bot, "recall", at, RECEIVED);
    // Only a mark that was seen to go on turns into the other.
    if (done && ref !== null) await emotion(bot, "reply", at, DONE);
    return null;
  },

  async fetchFile(bot, ref, max) {
    const found = await call(bot, "/v1.0/robot/messageFiles/download", { robotCode: robot(bot), downloadCode: ref });
    const url = handed(bot.api, found.downloadUrl, "https:", [".dingtalk.com", ".aliyuncs.com"]);
    const outside = Outside.create(bot.api === null ? {} : { hooks: { allow: () => true } });
    try {
      const answer = await outside.send(url.href, { timeoutMs: FILE_MS, maxBytes: Math.min(max, FILE_IN_MAX), hosts: [url.hostname] });
      if (answer.status !== 200) throw new Fault("refused");
      return answer.body;
    } catch (error) {
      if (error instanceof Fault) throw error;
      throw new Fault(error instanceof OutsideError && error.code === "too_large" ? "too_large" : "unknown");
    }
  },
};
