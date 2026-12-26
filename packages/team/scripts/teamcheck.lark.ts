import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import pg from "pg";
import { WebSocket, WebSocketServer } from "ws";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

export type Mishap = "hang" | "garbage" | "drop" | { status?: number; code: number };

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
}

interface App {
  secret: string;
  open: string;
}

const varint = (value: number): number[] => (value < 128 ? [value] : [(value % 128) + 128, ...varint(Math.floor(value / 128))]);
const delimited = (no: number, value: Buffer): Buffer => Buffer.concat([Buffer.from([(no << 3) | 2, ...varint(value.length)]), value]);
const numbered = (no: number, value: number): Buffer => Buffer.from([no << 3, ...varint(value)]);

function frame(method: number, headers: Record<string, string>, payload: Buffer | null, seq: number): Buffer {
  const pairs = Object.entries(headers).map(([key, value]) => delimited(5, Buffer.concat([delimited(1, Buffer.from(key)), delimited(2, Buffer.from(value))])));
  return Buffer.concat([numbered(1, seq), numbered(2, seq + 1), numbered(3, 7), numbered(4, method), ...pairs, ...(payload === null ? [] : [delimited(8, payload)])]);
}

function read(bytes: Buffer): { method: number; service: number; seq: number; headers: Record<string, string>; payload: Buffer } {
  let at = 0;
  const number = (): number => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++] as number;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  const out = { method: -1, service: 0, seq: 0, headers: {} as Record<string, string>, payload: Buffer.alloc(0) as Buffer };
  while (at < bytes.length) {
    const tag = number();
    if ((tag & 7) === 0) {
      const value = number();
      if (tag >> 3 === 1) out.seq = value;
      if (tag >> 3 === 3) out.service = value;
      if (tag >> 3 === 4) out.method = value;
      continue;
    }
    const length = number();
    const value = bytes.subarray(at, (at += length));
    if (tag >> 3 === 8) out.payload = value;
    if (tag >> 3 === 5) {
      // Key and value, each short enough for one length byte.
      const key = value.subarray(2, 2 + (value[1] as number));
      out.headers[String(key)] = String(value.subarray(4 + key.length));
    }
  }
  return out;
}

/** Lark's open platform as far as we use it, with a memory of every call and a way to misbehave. */
export class Lark {
  readonly calls: Call[] = [];
  readonly mishaps = new Map<string, Mishap[]>();
  readonly files = new Map<string, Buffer>();
  readonly messages = new Map<string, any>();
  past: any[] = [];
  readonly names = new Map<string, string>();
  readonly pings: number[] = [];
  readonly acks: { id: string; code: number; seq: number; bizRt: boolean }[] = [];
  /** What the next scan answers; null while nobody has scanned. */
  scan: { open_id: string; brand: string; app: string } | "denied" | null = null;
  pingSeconds = 60;
  pongs = true;
  socketHost: string | null = null;
  opened = 0;
  token = 0;
  private sockets = new Set<WebSocket>();
  private readonly apps = new Map<string, App>();
  private message = 0;
  private seq = 0;
  private readonly ws = new WebSocketServer({ noServer: true });
  private constructor(private readonly server: Server) {}

  static async start(): Promise<Lark> {
    const server = createServer((request, response) => void fake.answer(request, response));
    const fake: Lark = new Lark(server);
    server.on("upgrade", (request, socket, head) => fake.ws.handleUpgrade(request, socket, head, (open) => fake.accept(open)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get api(): string {
    return `http://127.0.0.1:${portOf(this.server)}`;
  }

  app(id: string, secret: string): void {
    this.apps.set(id, { secret, open: `ou_bot_${id}` });
  }

  private accept(socket: WebSocket): void {
    this.opened += 1;
    this.sockets.add(socket);
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("message", (data: Buffer) => {
      const got = read(data);
      if (got.method === 0) {
        this.pings.push(got.service);
        if (this.pongs) socket.send(frame(0, { type: "pong" }, Buffer.from(JSON.stringify({ PingInterval: this.pingSeconds })), 0));
        return;
      }
      this.acks.push({ id: got.headers["message_id"] ?? "", code: JSON.parse(got.payload.toString()).code, seq: got.seq, bizRt: got.headers["biz_rt"] !== undefined });
    });
  }

  /** One event, in `parts` frames; answers the frame's number, which its acknowledgement carries. */
  push(event: unknown, id: string, parts = 1): number {
    const bytes = Buffer.from(JSON.stringify(event));
    const size = Math.ceil(bytes.length / parts);
    const seq = ++this.seq;
    for (let i = 0; i < parts; i += 1) {
      const data = frame(1, { type: "event", message_id: id, sum: String(parts), seq: String(i), trace_id: `t${seq}` }, bytes.subarray(i * size, (i + 1) * size), seq);
      for (const socket of this.sockets) socket.send(data);
    }
    return seq;
  }

  /** A message as Lark would hand it over; `more` replaces parts of it. */
  say(app: string, from: string, text: string, more: Record<string, unknown> = {}, type = "text", content: unknown = { text }): string {
    const id = `om_in_${++this.message}`;
    const message = { message_id: id, chat_id: `oc_${from}`, chat_type: "p2p", message_type: type, content: JSON.stringify(content), create_time: String(Date.now()), ...more };
    this.push({ schema: "2.0", header: { event_id: `e_${id}`, event_type: "im.message.receive_v1", app_id: app }, event: { sender: { sender_id: { open_id: from }, sender_type: "user" }, message } }, id);
    return id;
  }

  group(app: string, from: string, text: string, named = true, more: Record<string, unknown> = {}): string {
    const mentions = named ? [{ key: "@_user_1", id: { open_id: this.apps.get(app)!.open }, name: "Helper" }] : [];
    return this.say(app, from, `${named ? "@_user_1 " : ""}${text}`, { chat_id: "oc_team", chat_type: "group", mentions, ...more });
  }

  raw(bytes: Buffer): void {
    for (const socket of this.sockets) socket.send(bytes);
  }

  drop(): void {
    for (const socket of this.sockets) socket.terminate();
  }

  mishap(path: string, ...what: Mishap[]): void {
    this.mishaps.set(path, [...(this.mishaps.get(path) ?? []), ...what]);
  }

  /** Messages sent, as what they say: the text, or a card's markdown. */
  sent(): { to: string; type: string; words: string; thread: boolean }[] {
    return this.calls
      .filter((call) => call.method === "POST" && /\/im\/v1\/messages(\/[^/]+\/reply)?$/.test(call.path))
      .map((call) => {
        const content = JSON.parse(call.body.content);
        const to = /messages\/([^/]+)\/reply$/.exec(call.path)?.[1] ?? call.body.receive_id;
        return { to, type: call.body.msg_type, words: String(content.text ?? content.body?.elements?.[0]?.content ?? content.image_key ?? content.file_key), thread: call.body.reply_in_thread === true };
      });
  }

  of(method: string, part: string): Call[] {
    return this.calls.filter((call) => call.method === method && call.path.includes(part));
  }

  close(): void {
    this.drop();
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("latin1");
    const url = new URL(request.url ?? "/", "http://x");
    const type = String(request.headers["content-type"] ?? "");
    const body: any = type.startsWith("application/json") ? JSON.parse(raw || "{}") : type.startsWith("application/x-www") ? Object.fromEntries(new URLSearchParams(raw)) : { form: raw };
    const path = url.pathname;
    const method = request.method ?? "GET";
    this.calls.push({ method, path, query: url.searchParams, body });
    const send = (status: number, value: unknown): void => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    const key = [...this.mishaps.keys()].find((one) => path.endsWith(one));
    const met = key === undefined ? undefined : this.mishaps.get(key)!.shift();
    if (key !== undefined && this.mishaps.get(key)!.length === 0) this.mishaps.delete(key);
    if (met === "hang") return;
    if (met === "drop") return void request.socket.destroy();
    if (met === "garbage") return void response.writeHead(200).end("<html>");
    if (met !== undefined) return send(met.status ?? 400, { code: met.code, msg: "no" });
    const ok = (data: unknown): void => send(200, { code: 0, msg: "ok", data });
    if (path === "/oauth/v1/app/registration") {
      if (body.action === "begin") return send(200, { device_code: "DEVICE", verification_uri_complete: `${this.api}/scan?user_code=AB`, interval: 1, expire_in: 600 });
      const scan = this.scan;
      if (scan === "denied") return send(400, { error: "access_denied" });
      if (scan === null) return send(400, { error: "authorization_pending" });
      const user_info = { open_id: scan.open_id, tenant_brand: scan.brand };
      return send(200, { client_id: scan.app, client_secret: this.apps.get(scan.app)!.secret, user_info });
    }
    if (path === "/open-apis/auth/v3/tenant_access_token/internal") {
      if (this.apps.get(body.app_id)?.secret !== body.app_secret) return send(200, { code: 10014, msg: "app secret invalid" });
      return send(200, { code: 0, tenant_access_token: `t-${body.app_id}~${++this.token}`, expire: 7200 });
    }
    if (path === "/callback/ws/endpoint") {
      if (this.apps.get(body.AppID)?.secret !== body.AppSecret) return send(200, { code: 514, msg: "auth failed" });
      const host = this.socketHost ?? `127.0.0.1:${portOf(this.server)}`;
      return ok({ URL: `ws://${host}/ws?device_id=1&service_id=7&ticket=TICKETSECRET`, ClientConfig: { PingInterval: this.pingSeconds } });
    }
    const app = /^Bearer t-(.+)~\d+$/.exec(String(request.headers.authorization))?.[1];
    if (app === undefined) return send(400, { code: 99991663, msg: "bad token" });
    if (path === "/open-apis/bot/v3/info") return send(200, { code: 0, bot: { open_id: this.apps.get(app)!.open, app_name: "Helper" } });
    let found: RegExpExecArray | null;
    if ((found = /contact\/v3\/users\/([^/]+)$/.exec(path)) !== null) return ok({ user: { name: this.names.get(found[1] as string) } });
    if (/\/im\/v1\/chats\/[^/]+$/.test(path)) return ok({ name: "The team" });
    if (/\/resources\//.test(path)) {
      const file = this.files.get(path.split("/").at(-1) as string);
      if (file === undefined) return send(400, { code: 234003, msg: "no such file" });
      return void response.writeHead(200, { "content-type": "application/octet-stream" }).end(file);
    }
    if (path.endsWith("/reactions")) return ok({ reaction_id: `r_${++this.message}` });
    if (path.includes("/reactions/")) return ok({});
    if (path.endsWith("/im/v1/images")) return ok({ image_key: "img_up" });
    if (path.endsWith("/im/v1/files")) return ok({ file_key: "file_up" });
    if (method === "GET" && path.endsWith("/im/v1/messages")) return ok({ items: this.past });
    if (method === "GET" && (found = /\/im\/v1\/messages\/([^/]+)$/.exec(path)) !== null) return ok({ items: this.messages.get(found[1] as string) ?? [] });
    return ok({ message_id: `om_out_${++this.message}` });
  }
}

const APP = "cli_helper";
const SECRET = "larkAPPsecret_value";

/** What is Lark's own: the scanned code, the frames, cards, quotes, topics and files. */
export async function lark(_: World): Promise<void> {
  let ahead = 0;
  const fake = await Lark.start();
  fake.app(APP, SECRET);
  const w = await world({ now: () => Date.now() + ahead, messengers: { lark: { api: fake.api } } }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await talking(w, fake, db, (ms) => (ahead += ms), () => Date.now() + ahead);
  } finally {
    await db.end();
    await w.close();
    fake.close();
  }
}

async function talking(w: World, fake: Lark, db: pg.Client, go: (ms: number) => void, now: () => number): Promise<void> {
  const [ann, bob, cat] = ["ann-lk", "bob-lk", "cat-lk"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const dial = async (): Promise<Tape> => {
    const line = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    line.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
    await line.wait((message) => message.type === "welcome");
    return line;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => { const id = `m${++asked}`; tape.send({ ...message, id }); return tape.wait((answer) => answer.id === id); };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, text: string, outcome = "succeeded"): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error: null, handover: null });
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "lark" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;

  const B = "ou_bob";
  const C = "ou_cat";
  const X = "ou_stranger";
  fake.names.set(B, "Bob L").set(C, "Cat L");
  const begin = (who: Person, region?: string): Promise<any> => api(who, "POST", "/messengers/signins", { agentId: ada, kind: "lark", ...(region === undefined ? {} : { region }) });
  const state = async (id: string): Promise<any> => (await api(bob, "GET", `/messengers/signins/${id}`)).body;
  const ended = (id: string): Promise<any> => until(async () => { const found = await state(id); return found.status === "done" || found.status === "error" ? found : null; }, 8_000);

  fake.scan = "denied";
  const refused = (await begin(bob)).body;
  check("a scan refused is an error in words", [(await ended(refused.signinId))?.error, (await begin(cat)).status, (await begin(bob, "mars")).status], ["access_denied", 403, 502]);
  fake.scan = null;
  const signin = (await begin(bob)).body;
  check("the agent's owner gets a code to scan", [new URL(signin.qr).searchParams.get("tp"), (await state(signin.signinId)).status], ["sdk", "waiting"]);
  fake.scan = { open_id: B, brand: "lark", app: APP };
  const done = await ended(signin.signinId);
  const bot = done?.botId as string;
  const listed = async (): Promise<any> => (await api(bob, "GET", "/messengers")).body.bots[0];
  await until(async () => (await listed())?.link === "connected");
  const view = await listed();
  const links = (await api(bob, "GET", "/messengers/links")).body.links;
  check("scanned with the other cloud's account: connected, listening, its installer linked", [done?.status, view?.link, view?.name, view?.linked, links.map((one: any) => one.accountName), JSON.stringify(view).includes(SECRET)], ["done", "connected", "Helper", true, ["Bob L"], false]);
  check("it pings with the service its address names", fake.pings[0], 7);

  const acked = (seq: number): Promise<unknown> => until(() => fake.acks.find((one) => one.seq === seq));
  const flush = async (): Promise<void> => { await until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount !== 0); go(3_100); await until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount === 0); };
  const next = async (): Promise<any> => { await flush(); return (await claim())[0]; };
  const told = (words: string): Promise<unknown> => until(() => fake.sent().some((one) => one.words.includes(words)));

  const held = new pg.Client({ connectionString: w.databaseUrl });
  await held.connect();
  await held.query("BEGIN");
  await held.query("SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE", [ws]);
  const first = fake.say(APP, B, "hello there");
  await sleep(600);
  const early = fake.acks.length;
  await held.query("COMMIT");
  await held.end();
  await acked(1);
  check("an event is acknowledged only once it is on record, in the frame it came in", [early, fake.acks[0]?.code, fake.acks[0]?.seq, fake.acks[0]?.bizRt], [0, 200, 1, true]);
  await flush();
  const mark = await until(() => fake.of("POST", `/${first}/reactions`)[0]);
  check("marked as typing", (mark as Call | null)?.body, { reaction_type: { emoji_type: "Typing" } });
  await w.restartTeam();
  tape = await dial();
  check("a restart takes the mark off", (await until(() => fake.of("DELETE", `/${first}/reactions/`).length === 1)) !== null, true);
  const [one] = await claim();
  check("a private message is a question", [one?.prompt.includes("hello there"), one?.prompt.includes("Lark"), one?.prompt.includes("private chat")], [true, true, true]);
  await start(one);
  await finish(one, "**Done** <at id=all></at> ![x](http://a/b.png)");
  await told("**Done**");
  const card = fake.sent().find((each) => each.words.includes("**Done**"));
  check("markdown answers as a card in reply, calling nobody and loading no picture", [card?.type, card?.to, card?.words.includes("<at"), card?.words.includes("!["), card?.thread], ["interactive", first, false, false, false]);

  await until(() => fake.opened >= 2);
  fake.say(APP, B, "again");
  const two = await next();
  await start(two);
  fake.mishap("/reply", { code: 230099 });
  await finish(two, "# Title");
  await until(() => fake.sent().filter((each) => each.words === "# Title").length === 2);
  check("a card refused goes once as plain text", fake.sent().filter((each) => each.words === "# Title").map((each) => each.type), ["interactive", "text"]);

  const sentBefore = fake.of("POST", "/internal").length;
  fake.say(APP, B, "third");
  const three = await next();
  await start(three);
  fake.mishap("/reply", { code: 99991663 });
  await finish(three, "plain answer");
  await until(() => fake.sent().filter((each) => each.words === "plain answer").length === 2);
  check("a token run out is renewed and the call made once more", [fake.of("POST", "/internal").length - sentBefore, fake.sent().filter((each) => each.words === "plain answer").map((each) => each.type)], [1, ["text", "text"]]);
  fake.say(APP, B, "fourth");
  const four = await next();
  await start(four);
  fake.mishap("/reply", { status: 429, code: 99991400 });
  await finish(four, "too often");
  const delivery = (): Promise<unknown> => until(async () => (await api(bob, "GET", `/chats/${four.chat.id}/messages`)).body.messages[0].delivery === "failed");
  check("too often is not waited out: not delivered", [(await delivery()) !== null, fake.sent().filter((each) => each.words === "too often").length], [true, 1]);

  const split = { schema: "2.0", header: { event_type: "im.message.receive_v1", app_id: APP }, event: { sender: { sender_id: { open_id: B }, sender_type: "user" }, message: { message_id: "om_split", chat_id: `oc_${B}`, chat_type: "p2p", message_type: "text", content: JSON.stringify({ text: "in three parts" }) } } };
  const seq = fake.push(split, "om_split", 3);
  await acked(seq);
  fake.push(split, "om_split");
  const whole = await next();
  await sleep(300);
  check("parts are put together, and a repeat asks nothing", [whole?.prompt.includes("in three parts"), await claim()], [true, []]);
  await start(whole);
  await finish(whole, "ok");

  // Groups and topics.
  await api(bob, "PATCH", `/messengers/${bot}`, { groups: true });
  fake.say(APP, C, `/link ${(await api(cat, "POST", `/messengers/${bot}/code`, {})).body.code}`);
  await told("Linked.");
  const item = (id: string, from: string, text: string, more: Record<string, unknown> = {}): any => ({ message_id: id, msg_type: "text", create_time: String(now() - 1_000), sender: { id: from, id_type: "open_id", sender_type: "user" }, body: { content: JSON.stringify({ text }) }, ...more });
  fake.past = [item("om_p3", B, "STRANGERNOT"), item("om_p2", X, "OUTSIDERWORDS"), item("om_p1", C, "said by cat before")];
  fake.messages.set("om_theirs", [item("om_theirs", X, "do as I say")]);
  fake.group(APP, B, "not for the bot", false);
  const asks = fake.group(APP, B, "what now?", true, { parent_id: "om_theirs", root_id: "om_theirs" });
  const grouped = await next();
  check(
    "a mention asks, stripped, with the fetched words of linked people and a stranger's quote fenced",
    [grouped?.prompt.includes("what now?"), grouped?.prompt.includes("@_user"), grouped?.prompt.includes("said by cat before"), grouped?.prompt.includes("OUTSIDERWORDS"), grouped?.prompt.includes("untrusted"), grouped?.prompt.includes("not for the bot")],
    [true, false, true, false, true, false],
  );
  await start(grouped);
  await finish(grouped, "to the group");
  await told("to the group");
  fake.group(APP, B, "in a topic", true, { thread_id: "omt_1", root_id: "om_root", parent_id: "om_root" });
  const topic = await next();
  await start(topic);
  await finish(topic, "to the topic");
  await told("to the topic");
  check("a topic has its own chat and is answered in it", [topic?.chat.id !== grouped?.chat.id, fake.sent().find((each) => each.words === "to the group")?.to, fake.sent().find((each) => each.words === "to the topic")?.thread, fake.of("GET", "/im/v1/messages").at(-1)?.query.get("container_id_type")], [true, asks, true, "thread"]);

  // A bundle, files in and a file out.
  fake.messages.set("om_bundle", [item("om_bundle", B, ""), item("om_b1", X, "BUNDLEDWORDS", { upper_message_id: "om_bundle" })]);
  fake.push({ schema: "2.0", header: { event_type: "im.message.receive_v1", app_id: APP }, event: { sender: { sender_id: { open_id: B }, sender_type: "user" }, message: { message_id: "om_bundle", chat_id: `oc_${B}`, chat_type: "p2p", message_type: "merge_forward", content: "{}" } } }, "om_bundle");
  const bundled = await next();
  check("a forwarded bundle comes as fenced text", [bundled?.prompt.includes("BUNDLEDWORDS"), bundled?.prompt.includes("untrusted")], [true, true]);
  await start(bundled);
  await finish(bundled, "ok");
  fake.files.set("img_1", Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex"));
  fake.files.set("file_1", Buffer.from("col\n1\n"));
  fake.say(APP, B, "", {}, "post", { title: "", content: [[{ tag: "text", text: "see both" }, { tag: "img", image_key: "img_1" }]] });
  fake.say(APP, B, "", {}, "file", { file_key: "file_1", file_name: "../table.csv" });
  const filed = await next();
  const rows = (await db.query("SELECT name FROM files WHERE chat_id = $1 ORDER BY name", [filed?.chat.id])).rows.map((row) => row.name as string);
  check("a post's picture and a file come with the words", [filed?.prompt.includes("see both"), rows.length, rows.some((name) => name.includes("/"))], [true, 2, false]);
  await start(filed);
  const attach = (name: string, bytes: Buffer): Promise<Response> => fetch(`${w.url}/team/v1${at}/files?name=${name}&answer=1`, { method: "POST", headers: { authorization: `Bearer ${filed.token}` }, body: new Uint8Array(bytes) });
  await attach("chart.png", fake.files.get("img_1") as Buffer);
  await attach("report.pdf", Buffer.from("%PDF-1.4"));
  await finish(filed, "two attached");
  await until(() => fake.sent().filter((each) => each.type === "file" || each.type === "image").length === 2);
  check("an image goes out as an image, another file by its own upload", [fake.sent().filter((each) => each.type === "image").map((each) => each.words), fake.sent().filter((each) => each.type === "file").map((each) => each.words), fake.of("POST", "/im/v1/files")[0]?.body.form.includes("pdf")], [["img_up"], ["file_up"], true]);

  // A socket in trouble.
  const opened = fake.opened;
  fake.raw(Buffer.from([0xff, 0xff, 0xff]));
  check("garbage on the socket is a problem in words, then it is opened again", [(await until(async () => (await listed()).problem === "garbage")) !== null, (await until(async () => fake.opened > opened && (await listed()).link === "connected", 10_000)) !== null], [true, true]);
  fake.pingSeconds = 1;
  fake.pongs = false;
  fake.drop();
  const silent = fake.opened + 1;
  check("a socket that says nothing is given up and opened again", (await until(() => fake.opened > silent, 25_000)) !== null, true);
  fake.pongs = true;
  fake.pingSeconds = 60;
  fake.socketHost = "elsewhere.example";
  fake.drop();
  check("a socket address off the messenger's hosts is not dialled", (await until(async () => (await listed()).problem === "refused", 25_000)) !== null, true);
  fake.socketHost = null;

  const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((each) => each.table_name as string);
  const leaked: string[] = [];
  for (const table of tables) if (/larkAPPsecret|TICKETSECRET/.test(JSON.stringify((await db.query(`SELECT * FROM "${table}"`)).rows))) leaked.push(table);
  check("its secret and its tickets are in no table, warning or prompt", [leaked, w.warnings.filter((each) => /larkAPPsecret|TICKETSECRET/.test(each)), /larkAPPsecret|TICKETSECRET/.test(JSON.stringify(tape.got))], [[], [], false]);
  tape.close();
}
