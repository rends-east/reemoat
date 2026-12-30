import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import pg from "pg";
import { WebSocketServer, type WebSocket } from "ws";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

export interface Frame {
  bot: string;
  cmd: string;
  req: string;
  body: any;
}

/** WeCom's long connection, its QR pages and its file host, with a memory of every frame and a way to misbehave. */
export class WeCom {
  readonly calls: Frame[] = [];
  readonly files = new Map<string, { bytes: Buffer; name: string }>();
  readonly uploads = new Map<string, Buffer[]>();
  /** Taken from the front by the next frame of a `cmd`: silence, or an error code. */
  readonly mishaps = new Map<string, ("hang" | number)[]>();
  readonly scans = new Map<string, { botid: string; secret: string } | null>();
  private readonly bots = new Map<string, string>();
  private readonly sockets = new Map<string, WebSocket>();
  private made = 0;
  private constructor(private readonly server: Server) {}

  static async start(): Promise<WeCom> {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://fake");
      const json = (data: unknown): void => void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data }));
      if (url.pathname === "/ai/qc/generate") {
        const scode = `scan${++fake.made}`;
        fake.scans.set(scode, null);
        return json({ scode, auth_url: `https://work.example/qr/${scode}` });
      }
      if (url.pathname === "/ai/qc/query_result") {
        const found = fake.scans.get(url.searchParams.get("scode") ?? "");
        return json(found == null ? { status: "wait" } : { status: "success", bot_info: found });
      }
      const file = fake.files.get(url.pathname.slice("/files/".length));
      if (file === undefined) return void response.writeHead(404).end();
      response.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` }).end(file.bytes);
    });
    const fake: WeCom = new WeCom(server);
    new WebSocketServer({ server }).on("connection", (socket) => fake.serve(socket));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get api(): string {
    return `http://127.0.0.1:${portOf(this.server)}`;
  }

  bot(id: string, secret: string): void {
    this.bots.set(id, secret);
  }

  connected(id: string): boolean {
    return this.sockets.get(id)?.readyState === 1;
  }

  private serve(socket: WebSocket): void {
    let mine = "";
    socket.on("message", (data) => {
      const frame = JSON.parse(String(data));
      const { cmd, body } = frame;
      const req = frame.headers.req_id as string;
      const answer = (errcode: number, more?: unknown): void => socket.send(JSON.stringify({ headers: { req_id: req }, errcode, errmsg: errcode === 0 ? "ok" : "no", ...(more === undefined ? {} : { body: more }) }));
      if (cmd !== "ping") this.calls.push({ bot: cmd === "aibot_subscribe" ? body.bot_id : mine, cmd, req, body });
      const met = this.mishaps.get(cmd)?.shift();
      if (met === "hang") return;
      if (met !== undefined) return answer(met);
      if (cmd === "aibot_subscribe") {
        if (this.bots.get(body.bot_id) !== body.secret) return answer(853000);
        mine = body.bot_id;
        const old = this.sockets.get(mine);
        if (old !== undefined && old.readyState === 1) old.send(JSON.stringify({ cmd: "aibot_event_callback", headers: { req_id: "kick" }, body: { msgtype: "event", event: { eventtype: "disconnected_event" } } }));
        this.sockets.set(mine, socket);
        return answer(0);
      }
      if (cmd === "aibot_upload_media_init") {
        const id = `u${++this.made}`;
        this.uploads.set(id, []);
        return answer(0, { upload_id: id });
      }
      if (cmd === "aibot_upload_media_chunk") {
        this.uploads.get(body.upload_id)![body.chunk_index] = Buffer.from(body.base64_data, "base64");
        return answer(0);
      }
      if (cmd === "aibot_upload_media_finish") return answer(0, { type: "file", media_id: `media-${body.upload_id}` });
      answer(0);
    });
  }

  /** A message as WeCom pushes it; answers the callback's `req_id`. */
  say(botId: string, from: string, text: string, raw: Record<string, unknown> = {}): string {
    const n = ++this.made;
    const req = `req${n}`;
    this.push(botId, req, { msgid: `msg${n}`, aibotid: botId, chattype: "single", from: { userid: from }, msgtype: "text", text: { content: text }, ...raw });
    return req;
  }

  push(botId: string, req: string, body: unknown): void {
    this.sockets.get(botId)?.send(JSON.stringify({ cmd: "aibot_msg_callback", headers: { req_id: req }, body }));
  }

  /** A file as WeCom keeps it: ciphered under a key of its own. */
  file(name: string, plain: Buffer): { url: string; aeskey: string } {
    const key = randomBytes(32);
    const pad = 32 - (plain.length % 32);
    const cipher = createCipheriv("aes-256-cbc", key, key.subarray(0, 16)).setAutoPadding(false);
    const id = `f${++this.made}`;
    this.files.set(id, { name, bytes: Buffer.concat([cipher.update(Buffer.concat([plain, Buffer.alloc(pad, pad)])), cipher.final()]) });
    return { url: `${this.api}/files/${id}?sign=FILETICKET`, aeskey: key.toString("base64").replace(/=+$/, "") };
  }

  raw(botId: string, data: string): void {
    this.sockets.get(botId)?.send(data);
  }

  drop(botId: string): void {
    this.sockets.get(botId)?.terminate();
  }

  mishap(cmd: string, ...what: ("hang" | number)[]): void {
    this.mishaps.set(cmd, [...(this.mishaps.get(cmd) ?? []), ...what]);
  }

  of(cmd: string): Frame[] {
    return this.calls.filter((call) => call.cmd === cmd);
  }

  /** What was written back, as words: replies and messages of its own. */
  texts(): string[] {
    return this.calls.flatMap((call) => (call.cmd === "aibot_respond_msg" ? [String(call.body.stream?.content)] : call.cmd === "aibot_send_msg" && call.body.msgtype === "markdown" ? [String(call.body.markdown.content)] : []));
  }

  close(): void {
    for (const socket of this.sockets.values()) socket.terminate();
    this.server.closeAllConnections();
    this.server.close();
  }
}

/** A workspace of an owner and a machine's owner with one agent, and the moves of a run. */
export async function rig(w: World, db: pg.Client, tag: string, go: (ms: number) => void) {
  const [ann, bob, cat] = ["ann", "bob", "cat"].map((name) => w.person(`${name}-${tag}`)) as [Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const tapes: Tape[] = [];
  let tape!: Tape;
  const dial = async (): Promise<void> => {
    tape = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    tapes.push(tape);
    tape.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
    await tape.wait((message) => message.type === "welcome");
  };
  await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => {
    const id = `m${++asked}`;
    tape.send({ ...message, id });
    return tape.wait((answer) => answer.id === id);
  };
  const ws = (await w.call(ann, "POST", "/workspaces", { name: tag })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const agent = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const waiting = async (): Promise<number> => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount ?? 0;
  /** Claims what is queued and starts it. */
  const take = async (): Promise<any> => {
    const run = (await claim())[0];
    if (run !== undefined) await ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
    return run;
  };
  /** Closes the quiet window and takes the run it makes. */
  const flush = async (): Promise<any> => {
    await until(async () => (await waiting()) !== 0);
    go(3_100);
    await until(async () => (await waiting()) === 0);
    return take();
  };
  const finish = (run: any, text: string, outcome = "succeeded", error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const events = (run: any, ...list: [string, unknown][]): Promise<any> => ask({ type: "run_events", run: run.run, attempt: run.attempt, events: list.map(([kind, data], i) => ({ seq: i + 1, at: Date.now(), kind, data })) });
  const settled = (): Promise<unknown> => until(async () => (await db.query("SELECT 1 FROM bot_outbox WHERE state IN ('queued', 'sending')")).rowCount === 0);
  /** A file the agent sends with its answer. */
  const attach = async (run: any, name: string, bytes: string): Promise<number> =>
    (await fetch(`${w.url}/team/v1${at}/files?name=${name}&answer=1`, { method: "POST", headers: { authorization: `Bearer ${run.token}`, "content-type": "text/plain" }, body: bytes })).status;
  /** Which tables hold these words. */
  const holding = async (words: string): Promise<string[]> => {
    const held: string[] = [];
    for (const { table_name: table } of (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows) {
      if (JSON.stringify((await db.query(`SELECT * FROM "${table}"`)).rows).includes(words)) held.push(table);
    }
    return held;
  };
  const close = (): void => tapes.forEach((one) => one.close());
  return { ann, bob, cat, mac, at, ws, agent, api, claim, take, flush, finish, events, settled, attach, holding, dial, close };
}

const BOT = "aib-one";
const SECRET = "SECRETofTHEbot";

/** WeCom's own: one socket that listens and speaks, a reply that waits open, ciphered files, and inbox notices. */
export async function wecom(_: World): Promise<void> {
  let ahead = 0;
  const fake = await WeCom.start();
  fake.bot(BOT, SECRET);
  fake.bot("aib-two", "SECRETofTHEother");
  const w = await world({ now: () => Date.now() + ahead, messengers: { wecom: { api: fake.api, backoffMs: 400 } }, publicUrl: "https://team.example" }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await talking(w, fake, db, (ms) => (ahead += ms));
  } finally {
    await db.end();
    await w.close();
    fake.close();
  }
}

async function talking(w: World, fake: WeCom, db: pg.Client, go: (ms: number) => void): Promise<void> {
  const r = await rig(w, db, "wecom", go);
  const { ann, bob, cat, agent, api, claim, flush, finish, events, settled, attach, holding } = r;
  const said = (words: string): Promise<unknown> => until(() => fake.texts().find((text) => text.includes(words)));
  const bots = async (): Promise<any[]> => (await api(ann, "GET", "/messengers")).body.bots;
  const linked = (state = "connected"): Promise<unknown> => until(async () => (await bots())[0]?.link === state && (state !== "connected" || fake.connected(BOT)), 25_000);
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  const connect = (who: Person, keys: Record<string, string>): Promise<any> => api(who, "POST", "/messengers", { agentId: agent, kind: "wecom", keys });

  check("a wrong secret is refused; the agent's owner may not connect", [code(await connect(ann, { bot_id: BOT, secret: "wrong" })), code(await connect(bob, { bot_id: BOT, secret: SECRET }))], [[400, "keys_rejected"], [403, "forbidden"]]);
  fake.mishap("aibot_subscribe", "hang");
  check("a socket that never answers keeps nothing", [code(await connect(ann, { bot_id: BOT, secret: SECRET })), await bots()], [[503, "messenger_unreachable"], []]);
  const made = await connect(ann, { bot_id: BOT, secret: SECRET, bot_name: "Help Bot" });
  const bot = made.body.id as string;
  check("keys that work connect it, under the given name", [made.status, made.body.name, (await linked()) !== null], [201, "Help Bot", true]);

  const link = async (who: Person, userid: string): Promise<string> => {
    const taken = (await api(who, "POST", `/messengers/${bot}/code`, {})).body.code;
    return fake.say(BOT, userid, `/link ${taken}`);
  };
  const first = await link(bob, "u-bob");
  await said("Linked.");
  const hello = fake.of("aibot_respond_msg")[0];
  check("a command is answered on the callback's own id, finished at once", [hello?.req === first, hello?.body.msgtype, hello?.body.stream.finish], [true, "stream", true]);

  // The waiting reply.
  const req = fake.say(BOT, "u-bob", "first question");
  const msg = { msgid: "same", chattype: "single", from: { userid: "u-bob" }, msgtype: "text", text: { content: "REPEATED" } };
  fake.push(BOT, "r-same", msg);
  fake.push(BOT, "r-same", msg);
  const one = await flush();
  check("a repeat is one message", [one?.prompt.split("REPEATED").length - 1, one?.prompt.includes("WeCom")], [1, true]);
  const stream = (): any[] => fake.of("aibot_respond_msg").filter((call) => call.req === "r-same");
  await until(() => stream().length > 0);
  check("a reply is opened and waits, on the last message's id", [stream()[0]?.body.stream.finish, stream()[0]?.body.stream.content, fake.of("aibot_respond_msg").some((call) => call.req === req)], [false, "<think></think>", false]);
  await events(one, ["tool_call", { kind: "read", title: "/Users/bob/SECRETPATH.txt", id: "t1" }]);
  check("the machine's owner sees the steps in it", (await until(() => (go(1_000), stream().some((call) => call.body.stream.content.includes("Reading"))))) !== null, true);
  await finish(one, "THEANSWER");
  await said("THEANSWER");
  await settled();
  check("the answer closes that same reply", [stream().at(-1)?.body.stream.finish, stream().at(-1)?.body.stream.content, new Set(stream().map((call) => call.body.stream.id)).size], [true, "THEANSWER", 1]);

  const ends = async (text: string, how: (run: any) => Promise<unknown>): Promise<string> => {
    const asked = fake.say(BOT, "u-bob", text);
    const run = await flush();
    await until(() => fake.of("aibot_respond_msg").some((call) => call.req === asked));
    await how(run);
    const closed = await until(() => fake.of("aibot_respond_msg").find((call) => call.req === asked && call.body.stream.finish === true));
    return (closed as any)?.body.stream.content ?? "";
  };
  check("no words, a failure and a stop each close it in words", [
    await ends("q empty", (run) => finish(run, "")),
    await ends("q broken", (run) => finish(run, "", "failed", { code: "agent_error", message: "SECRETERROR" })),
    await ends("q stop", async (run) => {
      await api(bob, "POST", `/runs/${run.run}/cancel`, {});
      await finish(run, "", "cancelled");
    }),
  ], ["There is nothing to answer.", "The run failed; see reemoat.", "Cancelled."]);

  // Renewing, expiry and too-often.
  const long = fake.say(BOT, "u-bob", "a long one");
  const slow = await flush();
  const writes = (): any[] => fake.of("aibot_respond_msg").filter((call) => call.req === long);
  await until(() => writes().length > 0);
  const real = Date.now;
  Date.now = () => real() + 9 * 60_000 + 1_000;
  try {
    await until(() => new Set(writes().map((call) => call.body.stream.id)).size === 2);
  } finally {
    Date.now = real;
  }
  check("at nine minutes it is closed and another opened", [writes().map((call) => call.body.stream.finish), new Set(writes().map((call) => call.body.stream.id)).size], [[false, true, false], 2]);
  fake.mishap("aibot_respond_msg", 846608);
  await finish(slow, "TOOLATEFORSTREAM");
  await settled();
  check("a reply WeCom ended takes the answer as a message of its own", [fake.of("aibot_send_msg").at(-1)?.body, (await db.query("SELECT 1 FROM bot_outbox WHERE state <> 'sent'")).rowCount], [{ chatid: "u-bob", chat_type: 1, msgtype: "markdown", markdown: { content: "TOOLATEFORSTREAM" } }, 0]);

  const busy = fake.say(BOT, "u-bob", "busy one");
  const limited = await flush();
  await until(() => fake.of("aibot_respond_msg").some((call) => call.req === busy));
  fake.mishap("aibot_respond_msg", 846607);
  await finish(limited, "AFTERLIMIT");
  await until(() => (go(1_000), fake.texts().filter((text) => text === "AFTERLIMIT").length === 2));
  await settled();
  check("asked to slow down, it is sent once more", [fake.texts().filter((text) => text === "AFTERLIMIT").length, (await db.query("SELECT 1 FROM bot_outbox WHERE state <> 'sent'")).rowCount], [2, 0]);

  fake.say(BOT, "u-bob", "long answer");
  const big = await flush();
  const from = fake.texts().length;
  await finish(big, Array.from({ length: 3_000 }, (_each, i) => `строка ${i}`).join("\n"));
  await until(() => fake.texts().slice(from).some((text) => text.endsWith("(3/3)")));
  await settled();
  const pieces = fake.texts().slice(from).filter((text) => /\(\d\/3\)$/.test(text));
  check("a long answer goes in numbered pieces of bytes", [pieces.length, pieces.every((text) => Buffer.byteLength(text) <= 20_480)], [3, true]);

  // Files both ways.
  const picture = fake.file("отчёт.csv", Buffer.from("col\n1\n"));
  fake.say(BOT, "u-bob", "", { msgtype: "file", text: undefined, file: picture });
  const filed = await flush();
  const row = (await db.query("SELECT name, size FROM files WHERE chat_id = $1", [filed.chat.id])).rows[0];
  check("a ciphered file is opened, under the name its download gives", [row?.name, Number(row?.size)], ["отчёт.csv", 6]);
  const uploaded = await attach(filed, "out.txt", "BYTESBACK");
  await finish(filed, "here");
  await until(() => fake.of("aibot_send_msg").some((call) => call.body.msgtype === "file"));
  const init = fake.of("aibot_upload_media_init")[0]?.body;
  check("the agent's file is uploaded in chunks and sent", [uploaded, init?.type, init?.total_size, init?.md5, Buffer.concat([...fake.uploads.values()][0] ?? []).toString(), fake.of("aibot_send_msg").at(-1)?.body.file.media_id], [201, "file", 9, createHash("md5").update("BYTESBACK").digest("hex"), "BYTESBACK", "media-" + [...fake.uploads.keys()][0]]);

  // Quoting, and a group.
  await api(bob, "PATCH", `/messengers/${bot}`, { groups: true });
  fake.say(BOT, "u-bob", "@Help Bot what of it?", { chattype: "group", chatid: "g1", quote: { msgtype: "text", text: { content: `ORIGINAL ${"x".repeat(600)}` } } });
  const grouped = await flush();
  check("a group's words come without the bot's name, the quoted ones fenced and cut", [grouped?.prompt.includes("what of it?"), grouped?.prompt.includes("Help Bot"), grouped?.prompt.includes("untrusted"), grouped?.prompt.includes("x".repeat(491)), grouped?.prompt.includes("x".repeat(492))], [true, false, true, true, false]);
  await events(grouped, ["tool_call", { kind: "read", title: "x", id: "t1" }]);
  go(5_000);
  await sleep(700);
  check("a group is shown no steps", fake.texts().some((text) => text.includes("Reading") && text.includes("⏱")) && fake.of("aibot_respond_msg").at(-1)?.body.stream.content.includes("Reading"), false);
  await finish(grouped, "GROUPANSWER");
  await said("GROUPANSWER");
  fake.say(BOT, "u-bob", "", { msgtype: "location", text: undefined });
  check("a kind it cannot read is said so", (await said("cannot read")) !== null, true);

  // Restart, and a socket in trouble.
  const open = fake.say(BOT, "u-bob", "over a restart");
  await until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount === 1);
  go(3_100);
  await until(() => fake.of("aibot_respond_msg").some((call) => call.req === open));
  await w.restartTeam();
  await r.dial();
  await linked();
  await finish(await r.take(), "AFTERRESTART");
  await said("AFTERRESTART");
  await settled();
  check("after a restart the open reply is left and the answer comes anew", [fake.of("aibot_respond_msg").filter((call) => call.req === open).length, fake.of("aibot_send_msg").some((call) => call.body.markdown?.content === "AFTERRESTART")], [1, true]);
  const before = (): number => fake.of("aibot_subscribe").length;
  const comes = async (trouble: () => void): Promise<boolean> => {
    const count = before();
    trouble();
    return (await until(() => before() > count && fake.connected(BOT), 90_000)) !== null && (await linked()) !== null;
  };
  check("garbage, a drop and a kick each end in a new subscription", [await comes(() => fake.raw(BOT, "<html>")), await comes(() => fake.drop(BOT)), await comes(() => fake.raw(BOT, JSON.stringify({ cmd: "aibot_event_callback", headers: { req_id: "k" }, body: { event: { eventtype: "disconnected_event" } } })))], [true, true, true]);
  fake.mishap("aibot_subscribe", "hang");
  check("and a hung subscription is given up and tried again", await comes(() => fake.drop(BOT)), true);

  // Inbox notices.
  const count = fake.of("aibot_send_msg").length;
  const task = (await api(ann, "POST", "/tasks", { title: "Fix the NOTICEDDOOR", assigneeId: bob.id, personId: bob.id })).body;
  await api(ann, "POST", "/tasks", { title: "For cat, unlinked", personId: cat.id });
  await until(() => fake.of("aibot_send_msg").length > count);
  await sleep(700);
  const notices = fake.of("aibot_send_msg").slice(count);
  check("a linked member's inbox notice goes to them in private, with a link; an unlinked one's does not", [notices.length, notices[0]?.body.chatid, notices[0]?.body.markdown.content.includes("NOTICEDDOOR"), notices[0]?.body.markdown.content.includes("https://team.example/#/w/"), task.id !== undefined], [1, "u-bob", true, true, true]);

  // By a scanned code.
  await api(ann, "DELETE", `/messengers/${bot}`);
  const begun = (await api(ann, "POST", "/messengers/signins", { agentId: agent, kind: "wecom" })).body;
  const waits = (await api(ann, "GET", `/messengers/signins/${begun.signinId}`)).body.status;
  fake.scans.set([...fake.scans.keys()].at(-1)!, { botid: "aib-two", secret: "SECRETofTHEother" });
  const done = (await api(ann, "GET", `/messengers/signins/${begun.signinId}`)).body;
  check("a scanned code connects the bot nobody had to see", [begun.qr.startsWith("https://"), waits, done.status, (await bots()).find((each) => each.id === done.botId)?.name], [true, "waiting", "done", "WeCom bot"]);

  check("secrets and tickets are in no table or warning", [await holding("SECRETofTHE"), await holding("FILETICKET"), w.warnings.filter((each) => each.includes("SECRETofTHE") || each.includes("FILETICKET")), (await claim()).length], [[], [], [], 0]);
  r.close();
}
