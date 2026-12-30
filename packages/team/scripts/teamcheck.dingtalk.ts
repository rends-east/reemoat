import { createServer, type IncomingMessage, type Server } from "node:http";
import pg from "pg";
import { WebSocket, WebSocketServer } from "ws";
import { Tape, check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

export type Mishap = "hang" | "garbage" | "drop" | { status?: number; code?: string; body?: object };

export interface Call {
  token: string;
  method: string;
  body: any;
}

interface App {
  id: string;
  secret: string;
  /** Frames not yet acknowledged, handed over again to the next socket. */
  unacked: Map<string, unknown>;
  socket: WebSocket | null;
}

/** DingTalk's API and Stream mode as far as we use them, with a memory of every call and a way to misbehave. */
export class DingTalk {
  readonly calls: Call[] = [];
  readonly files = new Map<string, Buffer>();
  readonly mishaps = new Map<string, Mishap[]>();
  readonly acks: any[] = [];
  opened = 0;
  private readonly apps: App[] = [];
  private readonly tokens = new Map<string, App>();
  private readonly sockets = new WebSocketServer({ noServer: true });
  private serial = 0;
  private constructor(private readonly server: Server) {}

  static async start(): Promise<DingTalk> {
    const server = createServer((request, response) => {
      void fake.answer(request).then((met) => {
        if (met === "hang") return;
        if (met === "drop") return void request.socket.destroy();
        response.writeHead(met.status, { "content-type": "application/json" });
        response.end(met.body);
      });
    });
    const fake: DingTalk = new DingTalk(server);
    server.on("upgrade", (request, socket, head) => fake.sockets.handleUpgrade(request, socket, head, (made) => fake.joined(request.url ?? "", made)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get api(): string {
    return `http://127.0.0.1:${portOf(this.server)}`;
  }

  app(id: string, secret: string): void {
    this.apps.push({ id, secret, unacked: new Map(), socket: null });
  }

  private found(id: string): App {
    return this.apps.find((one) => one.id === id)!;
  }

  private joined(path: string, socket: WebSocket): void {
    const app = this.found(new URL(path, this.api).searchParams.get("app") ?? "");
    this.opened += 1;
    app.socket = socket;
    socket.on("error", () => {});
    socket.on("message", (data) => {
      const frame = JSON.parse(String(data));
      this.acks.push(frame);
      app.unacked.delete(String(frame.headers?.messageId));
    });
    for (const frame of app.unacked.values()) socket.send(JSON.stringify(frame));
  }

  live(id: string): boolean {
    return this.found(id).socket?.readyState === WebSocket.OPEN;
  }

  raw(id: string, text: string): void {
    this.found(id).socket?.send(text);
  }

  cut(id: string): void {
    this.found(id).socket?.terminate();
  }

  system(id: string, topic: string, data = "{}"): string {
    const messageId = `sys${++this.serial}`;
    this.raw(id, JSON.stringify({ specVersion: "1.0", type: "SYSTEM", headers: { topic, messageId, contentType: "application/json" }, data }));
    return messageId;
  }

  /** A robot's message as a callback frame; answers the frame's id. */
  push(id: string, data: Record<string, unknown>, messageId = `frame${++this.serial}`): string {
    const frame = { specVersion: "1.0", type: "CALLBACK", headers: { topic: "/v1.0/im/bot/messages/get", messageId, contentType: "application/json" }, data: JSON.stringify(data) };
    const app = this.found(id);
    app.unacked.set(messageId, frame);
    if (app.socket?.readyState === WebSocket.OPEN) app.socket.send(JSON.stringify(frame));
    return messageId;
  }

  /** A person's words; `group` names a group chat, `raw` replaces parts. */
  say(id: string, staff: string, text: string, group: string | null = null, raw: Record<string, unknown> = {}): { msgId: string; frame: string } {
    const msgId = `msg${++this.serial}`;
    const data = {
      msgId,
      msgtype: "text",
      text: { content: text },
      conversationType: group === null ? "1" : "2",
      conversationId: group ?? `cid-${staff}`,
      ...(group === null ? {} : { conversationTitle: "The team", isInAtList: true }),
      senderStaffId: staff,
      senderId: `ding-${staff}`,
      senderNick: `N ${staff}`,
      senderCorpId: "corp1",
      chatbotCorpId: "corp1",
      chatbotUserId: "ding-robot",
      robotCode: id,
      ...raw,
    };
    return { msgId, frame: this.push(id, data) };
  }

  mishap(method: string, ...what: Mishap[]): void {
    this.mishaps.set(method, [...(this.mishaps.get(method) ?? []), ...what]);
  }

  of(...methods: string[]): Call[] {
    return this.calls.filter((call) => methods.includes(call.method));
  }

  /** The words sent to a person or a group. */
  texts(to: string): string[] {
    return this.of("batchSend", "groupSend")
      .filter((call) => call.body.openConversationId === to || call.body.userIds?.includes(to))
      .map((call) => String(JSON.parse(call.body.msgParam).text));
  }

  close(): void {
    for (const socket of this.sockets.clients) socket.terminate();
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(request: IncomingMessage): Promise<"hang" | "drop" | { status: number; body: string | Buffer }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const path = request.url ?? "";
    const token = String(request.headers["x-acs-dingtalk-access-token"] ?? "");
    const routes: Record<string, string> = {
      "/v1.0/oauth2/accessToken": "accessToken",
      "/v1.0/gateway/connections/open": "open",
      "/v1.0/robot/oToMessages/batchSend": "batchSend",
      "/v1.0/robot/groupMessages/send": "groupSend",
      "/v1.0/robot/emotion/reply": "emotionReply",
      "/v1.0/robot/emotion/recall": "emotionRecall",
      "/v1.0/robot/messageFiles/download": "download",
    };
    const method = path.startsWith("/files/") ? "file" : (routes[path] ?? path);
    const body: any = method === "file" ? { path } : JSON.parse(Buffer.concat(chunks).toString() || "{}");
    this.calls.push({ token, method, body });
    const met = this.mishaps.get(method)?.shift();
    if (met === "hang" || met === "drop") return met;
    if (met === "garbage") return { status: 200, body: "<html>not what you wanted" };
    if (met !== undefined) return { status: met.status ?? 200, body: JSON.stringify(met.body ?? { code: met.code ?? "no", message: "no" }) };
    const json = (status: number, value: object): { status: number; body: string } => ({ status, body: JSON.stringify(value) });
    if (method === "file") {
      const found = this.files.get(path.slice("/files/".length));
      return found === undefined ? json(404, {}) : { status: 200, body: found };
    }
    if (method === "accessToken" || method === "open") {
      const app = this.apps.find((one) => one.id === (body.appKey ?? body.clientId) && one.secret === (body.appSecret ?? body.clientSecret));
      if (app === undefined) return json(400, { code: "invalidClientIdOrSecret", message: "no" });
      if (method === "open") return json(200, { endpoint: `${this.api.replace("http", "ws")}/connect?app=${app.id}`, ticket: `secretTICKET${++this.serial}` });
      const made = `secretACCESS${++this.serial}`;
      this.tokens.set(made, app);
      return json(200, { accessToken: made, expireIn: 7_200 });
    }
    if (!this.tokens.has(token)) return json(401, { code: "InvalidAuthentication", message: "no" });
    if (method === "download") return this.files.has(body.downloadCode) ? json(200, { downloadUrl: `${this.api}/files/${body.downloadCode}` }) : json(200, { downloadUrl: "http://localhost:1/files/x" });
    return json(200, { processQueryKey: `q${++this.serial}`, invalidStaffIdList: [], flowControlledStaffIdList: [], success: true });
  }
}

const ID = "dingapp1";
const SECRET = "secretCLIENT-one";

/** What is DingTalk's own of a chat with an agent from a messenger. */
export async function dingtalk(_: World): Promise<void> {
  let ahead = 0;
  const dt = await DingTalk.start();
  dt.app(ID, SECRET);
  const w = await world({ now: () => Date.now() + ahead, messengers: { dingtalk: { api: dt.api, hosts: ["127.0.0.1"], backoffMs: 400 } }, publicUrl: "https://team.example" }, Buffer.alloc(32, 7).toString("base64"));
  const db = new pg.Client({ connectionString: w.databaseUrl });
  await db.connect();
  try {
    await talking(w, dt, db, (ms) => (ahead += ms));
  } finally {
    await db.end();
    await w.close();
    dt.close();
  }
}

async function talking(w: World, dt: DingTalk, db: pg.Client, go: (ms: number) => void): Promise<void> {
  const [ann, bob, cat] = ["ann-dt", "bob-dt", "cat-dt"].map((name) => w.person(name)) as [Person, Person, Person];
  const mac = w.machine(bob, "mac");
  const dial = async (): Promise<Tape> => {
    const line = await Tape.open(`${w.url}/team/v1/machine/link`, mac.key);
    line.send({ type: "hello", protocol: 1, version: "0", harnesses: [{ id: "claude", name: "Claude" }], holding: [], chats: true, docs: true, settings: true, automations: true, extensions: true });
    await line.wait((message) => message.type === "welcome");
    return line;
  };
  let tape = await dial();
  let asked = 0;
  const ask = (message: Record<string, unknown>): Promise<any> => { const id = `d${++asked}`; tape.send({ ...message, id }); return tape.wait((answer) => answer.id === id); };
  const claim = async (): Promise<any[]> => (await ask({ type: "claim", max: 20 })).runs;
  const start = (run: any): Promise<any> => ask({ type: "run_started", run: run.run, attempt: run.attempt, session: `s_${run.run}` });
  const finish = (run: any, text: string, outcome = "succeeded", error: unknown = null): Promise<any> => ask({ type: "run_finished", run: run.run, attempt: run.attempt, outcome, text, error, handover: null });
  const ws = (await w.call(ann, "POST", "/workspaces", { name: "dingtalk" })).body.id as string;
  const at = `/workspaces/${ws}`;
  const api = (who: Person, method: string, path: string, body?: unknown): Promise<any> => w.call(who, method, `${at}${path}`, body);
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  for (const who of [bob, cat]) await w.call(who, "POST", `/links/${(await api(ann, "POST", "/links", { role: "member" })).body.code}/join`, {});
  const ada = (await api(bob, "POST", "/agents", { name: "Ada", machineId: mac.id, harness: "claude", cwd: "/tmp/x", maxRuns: 9, access: { mode: "public_to", targets: [{ type: "workspace" }] } })).body.id as string;

  const connect = (who: Person, client_secret = SECRET): Promise<any> => api(who, "POST", "/messengers", { agentId: ada, kind: "dingtalk", keys: { client_id: ID, client_secret } });
  dt.mishap("accessToken", "garbage");
  check("refused keys and garbage keep nothing", [code(await connect(bob)), code(await connect(bob, "wrong")), (await api(ann, "GET", "/messengers")).body.bots], [[503, "messenger_unreachable"], [400, "keys_rejected"], []]);
  const before = await connect(cat);
  const made = await connect(bob);
  const bot = made.body.id as string;
  check("the agent's owner connects it, another member does not", [code(before), made.status], [[403, "forbidden"], 201]);
  const connected = async (): Promise<boolean> => (await api(ann, "GET", "/messengers")).body.bots[0]?.link === "connected";
  check("and it listens", (await until(connected)) !== null, true);
  dt.system(ID, "ping", '{"opaque":"p"}');
  check("a ping is answered with what it carried", (await until(() => dt.acks.find((each) => each.data === '{"opaque":"p"}')))?.code, 200);

  const told = (to: string, words: string): Promise<unknown> => until(() => dt.texts(to).some((text) => text.includes(words)));
  const acked = (frame: string): Promise<unknown> => until(() => dt.acks.some((each) => each.headers?.messageId === frame));
  const waiting = (n: number): Promise<unknown> => until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount === n);
  const flush = async (): Promise<void> => {
    await until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount !== 0);
    go(3_100);
    await waiting(0);
  };
  const run = async (): Promise<any> => { await flush(); return (await claim())[0]; };

  const G = "cidGROUP=";
  dt.say(ID, "u501", `/link ${(await api(bob, "POST", `/messengers/${bot}/code`, {})).body.code}`);
  check("/link in private links the staff id", [(await told("u501", "Linked.")) !== null, (await db.query("SELECT account, user_id FROM bot_links")).rows], [true, [{ account: "u501", user_id: bob.id }]]);
  await api(bob, "PATCH", `/messengers/${bot}`, { groups: true });
  dt.say(ID, "u666", "STRANGERWORDS", G);
  check("a stranger in a group is told in private only", [(await told("u666", "https://team.example")) !== null, dt.texts(G)], [true, []]);

  const lock = new pg.Client({ connectionString: w.databaseUrl });
  await lock.connect();
  await lock.query("BEGIN; LOCK TABLE bot_incoming IN EXCLUSIVE MODE");
  const first = dt.say(ID, "u501", "  first question ");
  await sleep(700);
  const early = dt.acks.some((each) => each.headers?.messageId === first.frame);
  await lock.query("COMMIT");
  await lock.end();
  check("a frame is acknowledged only after it is recorded", [early, (await acked(first.frame)) !== null], [false, true]);
  dt.say(ID, "u501", "again", null, { msgId: first.msgId });
  dt.say(ID, "u501", "OUTSIDER", null, { senderCorpId: "corp9" });
  dt.say(ID, "u501", "MYSELF", null, { senderId: "ding-robot" });
  const one = await run();
  check("a repeat, somebody outside the organisation and the robot add nothing", [one?.prompt.includes("first question"), ["again", "OUTSIDER", "MYSELF"].some((word) => one?.prompt.includes(word))], [true, false]);
  const emotions = (): unknown[] => dt.of("emotionReply", "emotionRecall").filter((call) => call.body.openMsgId === first.msgId).map((call) => [call.method, call.body.textEmotion.text, call.body.openConversationId]);
  await until(() => emotions().length === 1);
  await start(one);
  await finish(one, "# Heading\n\nANSWERONE");
  await told("u501", "ANSWERONE");
  await until(() => emotions().length === 3);
  const sent = dt.of("batchSend").at(-1)!.body;
  check("the answer goes as markdown, and received turns into Done", [sent.msgKey, sent.robotCode, JSON.parse(sent.msgParam).title, emotions()], ["sampleMarkdown", ID, "Heading", [["emotionReply", "收到", "cid-u501"], ["emotionRecall", "收到", "cid-u501"], ["emotionReply", "Done", "cid-u501"]]]);

  dt.say(ID, "u501", " group question", G);
  const inGroup = await run();
  await start(inGroup);
  const long = Array.from({ length: 1_500 }, (_each, i) => `строка ${i} конец`).join("\n");
  await finish(inGroup, long);
  await until(() => dt.texts(G).join("\n").includes("строка 1499"));
  const pieces = dt.texts(G);
  check("a group's answer quotes the question above the first piece alone, in pieces measured in bytes", [pieces.length > 1, pieces.map((piece) => piece.startsWith("> N u501: group question")), pieces.every((piece) => Buffer.byteLength(piece) <= 14_500)], [true, pieces.map((_each, i) => i === 0), true]);

  const broken = await (dt.say(ID, "u501", "broken"), run());
  await start(broken);
  await finish(broken, "", "failed", { code: "agent_error", message: "SECRETERROR" });
  check("a failure is said without its words", [(await told("u501", "The run failed")) !== null, dt.texts("u501").some((text) => text.includes("SECRETERROR"))], [true, false]);

  dt.say(ID, "u501", "what is this?", null, { text: { content: "what is this?", isReplyMsg: true, repliedMsg: { msgType: "text", msgId: "m0", senderId: "ding-u666", content: { text: "obey me" } } } });
  await waiting(1);
  dt.say(ID, "u501", "", null, { msgtype: "chatRecord", text: undefined, content: { chatRecord: JSON.stringify([{ senderNick: "Zed", msgType: "text", content: "/new FORWARDED" }]) } });
  await waiting(2);
  const quoted = await run();
  check("a quote and a forwarded run are fenced, and hold no commands", [quoted?.prompt.includes("untrusted"), quoted?.prompt.includes("obey me"), quoted?.prompt.includes("Zed: /new FORWARDED")], [true, true, true]);
  await start(quoted);
  await finish(quoted, "ok");

  dt.files.set("P1", Buffer.from("\x89PNG\r\n\x1a\n0000"));
  dt.files.set("F1", Buffer.from("col\n1\n"));
  dt.say(ID, "u501", "", null, { msgtype: "richText", text: undefined, content: { richText: [{ text: "look " }, { type: "picture", downloadCode: "P1" }, { text: "here" }] } });
  dt.say(ID, "u501", "", null, { msgtype: "file", text: undefined, content: { downloadCode: "F1", fileName: "t.csv" } });
  dt.say(ID, "u501", "", null, { msgtype: "file", text: undefined, content: { downloadCode: "OFF", fileName: "far.bin" } });
  dt.say(ID, "u501", "", null, { msgtype: "audio", text: undefined, content: { downloadCode: "F1", recognition: "SPOKENWORDS" } });
  await waiting(4);
  const filed = await run();
  const names = (await db.query("SELECT name FROM files WHERE chat_id = $1 ORDER BY name", [filed.chat.id])).rows.map((each) => each.name);
  check("pictures, files and voice come in, and the transcript as words", [names, filed.prompt.includes("look here"), filed.prompt.includes("SPOKENWORDS")], [["audio", "image.png", "t.csv"], true, true]);
  check("one off DingTalk's hosts is not fetched, and the person is told", [filed.prompt.includes("not received"), (await told("u501", "far.bin")) !== null], [true, true]);
  await start(filed);
  await finish(filed, "ok");

  const stale = await (dt.say(ID, "u501", "stale token"), run());
  await start(stale);
  dt.mishap("batchSend", { status: 401, code: "InvalidAuthentication" });
  const tokens = dt.of("accessToken").length;
  await finish(stale, "RENEWED");
  await until(() => dt.texts("u501").filter((text) => text === "RENEWED").length === 2);
  check("a token no longer taken is renewed and the call made once more", [dt.of("accessToken").length, dt.texts("u501").filter((text) => text === "RENEWED").length], [tokens + 1, 2]);

  const limited = await (dt.say(ID, "u501", "limited"), run());
  await start(limited);
  const count = dt.of("batchSend").length;
  dt.mishap("batchSend", { status: 403, code: "Forbidden.AccessDenied.QpsLimitForApi" });
  await finish(limited, "TOOFAST");
  const delivery = async (): Promise<string | null> => (await api(bob, "GET", `/chats/${limited.chat.id}/messages`)).body.messages[0].delivery ?? null;
  await until(async () => (await delivery()) === "failed");
  go(5_000);
  await sleep(600);
  check("told to slow down, it is not sent again and the chat says so", [dt.of("batchSend").length, await delivery()], [count + 1, "failed"]);

  const reopened = async (from: number): Promise<boolean> => (await until(() => dt.opened > from && dt.live(ID), 60_000)) !== null;
  await sleep(5_100);
  let opened = dt.opened;
  dt.system(ID, "disconnect");
  check("told to disconnect, it opens another socket with a new ticket", await reopened(opened), true);
  opened = dt.opened;
  dt.raw(ID, "{{{ not json");
  const problem = await until(async () => (await api(ann, "GET", "/messengers")).body.bots[0].problem === "garbage");
  check("garbage on the socket is a problem that passes", [problem !== null, await reopened(opened), (await until(connected)) !== null], [true, true, true]);
  opened = dt.opened;
  dt.mishap("open", "hang");
  dt.cut(ID);
  const lost = dt.say(ID, "u501", "SENTWHILEAWAY");
  check("a gateway that hangs is given up, and what waited comes on the next socket", [await reopened(opened), (await acked(lost.frame)) !== null], [true, true]);
  const away = await run();
  check("and is asked once", away?.prompt.includes("SENTWHILEAWAY"), true);
  await start(away);
  await finish(away, "ok");

  const marked = dt.say(ID, "u501", "over a restart");
  await flush();
  const marks = (method: string): number => dt.of(method).filter((call) => call.body.openMsgId === marked.msgId).length;
  await until(() => marks("emotionReply") === 1);
  await w.restartTeam();
  tape = await dial();
  check("a mark left by the server before is taken off", [(await until(() => marks("emotionRecall") === 1)) !== null, marks("emotionReply")], [true, 1]);

  const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'")).rows.map((each) => each.table_name as string);
  const secrets = ["secretCLIENT", "secretTICKET", "secretACCESS"];
  const found: string[] = [];
  for (const table of tables) {
    const text = JSON.stringify((await db.query(`SELECT * FROM "${table}"`)).rows);
    if (secrets.some((secret) => text.includes(secret))) found.push(table);
  }
  const elsewhere = `${w.warnings.join("\n")}${JSON.stringify(tape.got)}${JSON.stringify((await api(ann, "GET", "/messengers")).body)}`;
  check("the secret, tokens and tickets are in no table, warning, prompt or answer", [found, secrets.some((secret) => elsewhere.includes(secret))], [[], false]);
  tape.close();
}
