import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import pg from "pg";
import { rig } from "./teamcheck.wecom.js";
import { check, portOf, sleep, until, world, type Person, type World } from "./teamcheck.world.js";

export interface Call {
  method: string;
  token: string | null;
  query: URLSearchParams;
  headers: IncomingMessage["headers"];
  body: any;
}

export type Mishap = "hang" | "garbage" | "drop" | { ret: number };

/** WeChat's bot API and its file host, with a memory of every call and a way to misbehave. */
export class Weixin {
  readonly calls: Call[] = [];
  readonly files = new Map<string, Buffer>();
  readonly mishaps = new Map<string, Mishap[]>();
  /** What the next asks of a code's state are answered. */
  readonly states: Record<string, unknown>[] = [];
  private readonly updates: any[] = [];
  private readonly tokens = new Set<string>();
  private n = 7_000_000_000_000_000;
  private constructor(private readonly server: Server) {}

  static async start(): Promise<Weixin> {
    const server = createServer((request, response) => {
      void fake.answer(request).then((met) => {
        if (met === "hang") return;
        if (met === "drop") return void request.socket.destroy();
        response.writeHead(met.status, met.headers).end(met.body);
      });
    });
    const fake: Weixin = new Weixin(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get host(): string {
    return `127.0.0.1:${portOf(this.server)}`;
  }

  get api(): string {
    return `http://${this.host}`;
  }

  token(value: string): void {
    this.tokens.add(value);
  }

  /** The person writes; `raw` replaces parts of the message. Its number is wider than a double holds. */
  say(from: string, text: string, raw: Record<string, unknown> = {}): any {
    const n = ++this.n / 1;
    const message = { message_id: `ID${n}`, from_user_id: from, to_user_id: "b@im.bot", message_type: 1, message_state: 2, context_token: `ctx-${this.updates.length + 1}`, item_list: text === "" ? [] : [{ type: 1, text_item: { text } }], ...raw };
    this.updates.push(message);
    return message;
  }

  /** Hands over again what was already read. */
  repeat(message: unknown): void {
    this.updates.push(message);
  }

  file(plain: Buffer): { param: string; key: Buffer } {
    const key = randomBytes(16);
    const cipher = createCipheriv("aes-128-ecb", key, null);
    const param = `dl${this.files.size + 1}`;
    this.files.set(param, Buffer.concat([cipher.update(plain), cipher.final()]));
    return { param, key };
  }

  mishap(method: string, ...what: Mishap[]): void {
    this.mishaps.set(method, [...(this.mishaps.get(method) ?? []), ...what]);
  }

  of(method: string): Call[] {
    return this.calls.filter((call) => call.method === method);
  }

  sent(): any[] {
    return this.of("sendmessage").map((call) => call.body.msg);
  }

  texts(): string[] {
    return this.sent().flatMap((msg) => (msg.item_list[0]?.type === 1 ? [String(msg.item_list[0].text_item.text)] : []));
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(request: IncomingMessage): Promise<"hang" | "drop" | { status: number; headers: Record<string, string>; body: string | Buffer }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const url = new URL(request.url ?? "/", "http://fake");
    const method = url.pathname.split("/").at(-1) as string;
    const token = request.headers.authorization?.replace("Bearer ", "") ?? null;
    const json = (value: unknown): { status: number; headers: Record<string, string>; body: string } => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
    if (url.pathname === "/c2c/upload") {
      this.calls.push({ method, token, query: url.searchParams, headers: request.headers, body: raw });
      return { status: 200, headers: { "x-encrypted-param": "STORED" }, body: "" };
    }
    if (url.pathname === "/c2c/download") {
      const found = this.files.get(url.searchParams.get("encrypted_query_param") ?? "");
      return found === undefined ? { status: 404, headers: {}, body: "" } : { status: 200, headers: {}, body: found };
    }
    const body: any = raw.length === 0 ? {} : JSON.parse(raw.toString());
    this.calls.push({ method, token, query: url.searchParams, headers: request.headers, body });
    const met = this.mishaps.get(method)?.shift();
    if (met === "hang" || met === "drop") return met;
    if (met === "garbage") return { status: 200, headers: {}, body: "<html>" };
    if (met !== undefined) return json({ ret: met.ret, errmsg: "no" });
    if (method === "get_bot_qrcode") return json({ qrcode: `q${this.calls.length}`, qrcode_img_content: "https://wx.example/scan" });
    if (method === "get_qrcode_status") return json(this.states.shift() ?? { status: "wait" });
    if (token === null || !this.tokens.has(token)) return json({ ret: -14, errcode: -14 });
    switch (method) {
      case "getupdates": {
        const from = Number(body.get_updates_buf || 0);
        const until = Date.now() + 500;
        while (this.updates.length <= from && Date.now() < until) await sleep(20);
        // The number is written bare, as the service writes it.
        const msgs = JSON.stringify(this.updates.slice(from)).replace(/"message_id":"ID(\d+)"/g, '"message_id":$1');
        return { status: 200, headers: { "content-type": "application/json" }, body: `{"ret":0,"msgs":${msgs},"get_updates_buf":"${this.updates.length}"}` };
      }
      case "getconfig":
        return json({ ret: 0, typing_ticket: "TYPINGTICKET" });
      case "getuploadurl":
        return json({ upload_param: "up" });
      default:
        return json({ ret: 0 });
    }
  }
}

const TOKEN = "SECRETbotTOKEN-one";
const ME = "me@im.wechat";

/** WeChat's own: a scanned code, one person's bot, a permit for every answer and ciphered files. */
export async function weixin(_: World): Promise<void> {
  let ahead = 0;
  const fake = await Weixin.start();
  fake.token(TOKEN);
  fake.token("SECRETbotTOKEN-two");
  const w = await world({ now: () => Date.now() + ahead, messengers: { weixin: { api: fake.api } }, publicUrl: "https://team.example" }, Buffer.alloc(32, 7).toString("base64"));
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

async function talking(w: World, fake: Weixin, db: pg.Client, go: (ms: number) => void): Promise<void> {
  const r = await rig(w, db, "weixin", go);
  const { ann, bob, cat, agent, api, claim, flush, finish, settled, attach, holding } = r;
  const bots = async (): Promise<any[]> => (await api(ann, "GET", "/messengers")).body.bots;
  const is = (state: (bot: any) => boolean): Promise<unknown> => until(async () => state((await bots())[0]), 30_000);
  const connected = (): Promise<unknown> => is((bot) => bot?.link === "connected" && bot.problem === null);
  const told = (words: string): Promise<unknown> => until(() => fake.texts().find((text) => text.includes(words)));
  const code = (answer: any): unknown => [answer.status, answer.body?.error?.code ?? null];
  const begin = (who: Person): Promise<any> => api(who, "POST", "/messengers/signins", { agentId: agent, kind: "weixin" });
  const read = async (who: Person, id: string): Promise<any> => (await api(who, "GET", `/messengers/signins/${id}`)).body;
  const scanned = (token: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ status: "confirmed", bot_token: token, ilink_bot_id: "b1@im.bot", ilink_user_id: ME, baseurl: fake.api, ...more });

  check("it takes no pasted keys, and a plain member does not begin", [code(await api(ann, "POST", "/messengers", { agentId: agent, kind: "weixin", keys: {} })), code(await begin(cat))], [[400, "bad_request"], [403, "forbidden"]]);
  const signin = (await begin(bob)).body;
  const verify = async (digits: string): Promise<number> => (await api(bob, "POST", `/messengers/signins/${signin.signinId}/verify`, { code: digits })).status;
  fake.states.push({ status: "scaned" }, { status: "scaned_but_redirect", redirect_host: "evil.example" }, { status: "need_verifycode" });
  const seen = [signin.qr, (await read(bob, signin.signinId)).status, (await read(bob, signin.signinId)).status, (await read(bob, signin.signinId)).status];
  check("the agent's owner begins; a redirect out of the domain is not followed", seen, ["https://wx.example/scan", "scanned", "scanned", "need_code"]);
  fake.states.push({ status: "need_verifycode" });
  await verify("111111");
  const wrong = (await read(bob, signin.signinId)).status;
  await verify("222222");
  fake.states.push({ status: "scaned_but_redirect", redirect_host: fake.host }, scanned(TOKEN));
  await read(bob, signin.signinId);
  const done = await read(bob, signin.signinId);
  check("a wrong phone code is asked again, the right one connects", [wrong, fake.of("get_qrcode_status").slice(-2).map((call) => call.query.get("verify_code")), done.status], ["need_code", ["222222", "222222"], "done"]);
  const bot = done.botId as string;
  check("who scanned is linked to who began, and it listens", [(await db.query("SELECT account, user_id FROM bot_links")).rows, (await connected()) !== null], [[{ account: ME, user_id: bob.id }], true]);
  const head = fake.of("getupdates")[0]?.headers;
  check("calls carry the service's headers", [head?.["authorizationtype"], head?.["ilink-app-id"], head?.["authorization"], head?.["x-wechat-uin"] !== undefined], ["ilink_bot_token", "bot", `Bearer ${TOKEN}`, true]);

  // Only the one who scanned, and no groups.
  fake.say("other@im.wechat", "OTHERWORDS");
  fake.say(ME, "GROUPWORDS", { group_id: "g1" });
  const own = fake.say(ME, "first question");
  const one = await flush();
  check("only the scanner's own private words are taken, in silence to the rest", [one?.prompt.includes("first question"), one?.prompt.includes("OTHERWORDS"), one?.prompt.includes("GROUPWORDS"), fake.sent().length, (await db.query("SELECT 1 FROM bot_incoming")).rowCount], [true, false, false, 0, 1]);
  check("typing is shown while it works", (await until(() => fake.of("sendtyping").find((call) => call.body.status === 1))) !== null, true);
  fake.say(ME, "/help");
  await told("/issue");
  await finish(one, "**THEANSWER**");
  await told("THEANSWER");
  await settled();
  const answer = fake.sent().at(-1);
  check("the answer is plain text, with the permit of the last message", [answer.item_list[0].text_item.text, answer.context_token, answer.to_user_id, answer.message_type, answer.message_state], ["**THEANSWER**", "ctx-4", ME, 2, 2]);
  check("and the typing mark comes off", (await until(() => fake.of("sendtyping").find((call) => call.body.status === 2))) !== null, true);

  // A repeat, and a restart.
  const count = fake.of("sendmessage").length;
  fake.repeat(own);
  await sleep(1_200);
  go(4_000);
  await sleep(500);
  check("handed over again, nothing is asked twice", [await claim(), fake.of("sendmessage").length], [[], count]);
  fake.say(ME, "over a restart");
  await until(async () => (await db.query("SELECT 1 FROM bot_incoming WHERE state = 'waiting'")).rowCount === 1);
  const reading = fake.of("getupdates").at(-1)?.body.get_updates_buf;
  go(3_100);
  await until(() => fake.of("sendtyping").at(-1)?.body.status === 1);
  const typed = fake.of("sendtyping").length;
  await w.restartTeam();
  await r.dial();
  await connected();
  const kept = await r.take();
  await finish(kept, "AFTERRESTART");
  await told("AFTERRESTART");
  await settled();
  check("after a restart reading goes on where it was, and the answer still has its permit", [fake.of("getupdates").at(-1)?.body.get_updates_buf >= reading, fake.sent().at(-1)?.context_token], [true, "ctx-6"]);
  check("and the mark is taken off", (await until(() => fake.of("sendtyping").slice(typed).find((call) => call.body.status === 2))) !== null, true);

  // Pieces, failure, stop.
  const asked = async (text: string): Promise<any> => {
    fake.say(ME, text);
    return flush();
  };
  const long = await asked("long");
  const from = fake.texts().length;
  await finish(long, Array.from({ length: 900 }, (_each, i) => `line ${i}`).join("\n"));
  await until(() => fake.texts().slice(from).some((text) => text.includes("line 899")));
  await settled();
  const pieces = fake.texts().slice(from);
  check("a long answer goes in pieces of 4000", [pieces.length, pieces.every((text) => text.length <= 4_000), pieces.join("\n").match(/line \d+/g)?.length], [3, true, 900]);
  const broken = await asked("broken");
  await finish(broken, "", "failed", { code: "agent_error", message: "SECRETERROR" });
  await told("The run failed");
  const stopped = await asked("stopped");
  const quiet = fake.texts().length;
  await api(bob, "POST", `/runs/${stopped.run}/cancel`, {});
  await finish(stopped, "", "cancelled");
  await sleep(800);
  check("a failure is said without its words, a stop is silent", [fake.texts().some((text) => text.includes("SECRETERROR")), fake.texts().length], [false, quiet]);

  // Files both ways: a picture's key in hex, a file's as hex in base64.
  const picture = fake.file(Buffer.from("PICTUREBYTES"));
  const table = fake.file(Buffer.from("col\n1\n"));
  fake.say(ME, "", {
    item_list: [
      { type: 2, image_item: { aeskey: picture.key.toString("hex"), media: { encrypt_query_param: picture.param } } },
      { type: 4, file_item: { file_name: "table.csv", len: "6", media: { encrypt_query_param: table.param, aes_key: Buffer.from(table.key.toString("hex")).toString("base64") } } },
      { type: 3, voice_item: { text: "SPOKENWORDS" } },
    ],
  });
  const filed = await flush();
  const rows = (await db.query("SELECT name, size FROM files WHERE chat_id = $1 ORDER BY name", [filed.chat.id])).rows;
  check("ciphered files are opened, and a transcribed voice is words", [filed.prompt.includes("SPOKENWORDS"), rows.map((row) => [row.name, Number(row.size)])], [true, [["image.jpg", 12], ["table.csv", 6]]]);
  const uploaded = await attach(filed, "out.txt", "BYTESBACK");
  await finish(filed, "here");
  await until(() => fake.sent().some((msg) => msg.item_list[0].type === 4));
  const place = fake.of("getuploadurl")[0]?.body;
  const key = Buffer.from(place.aeskey, "hex");
  const open = createDecipheriv("aes-128-ecb", key, null);
  const item = fake.sent().at(-1).item_list[0].file_item;
  check("the agent's file is ciphered, uploaded and sent", [uploaded, place.media_type, Buffer.concat([open.update(fake.of("upload")[0]?.body), open.final()]).toString(), item.file_name, item.len, item.media.encrypt_query_param, Buffer.from(item.media.aes_key, "base64").toString()], [201, 3, "BYTESBACK", "out.txt", "9", "STORED", place.aeskey]);

  // Trouble.
  fake.mishap("sendmessage", { ret: -2 });
  const refused = await asked("refused");
  await finish(refused, "NOTWANTED");
  const chat = refused.chat.id;
  check("an answer refused is not delivered, and says so in its chat", (await until(async () => (await api(bob, "GET", `/chats/${chat}/messages`)).body.messages[0].delivery === "failed")) !== null, true);
  fake.mishap("getupdates", "garbage");
  const garbled = await is((each) => each.problem === "garbage");
  await connected();
  fake.mishap("getupdates", "drop");
  const dropped = await is((each) => each.problem === "unknown");
  await connected();
  check("garbage and a dropped line are problems in words that pass", [garbled !== null, dropped !== null], [true, true]);
  fake.mishap("getupdates", { ret: -1 });
  await is((each) => each.problem === "refused");
  await connected();
  fake.mishap("getupdates", "hang");
  const before = fake.of("getupdates").length;
  check("a poll that never answers is given up and asked again", (await until(() => fake.of("getupdates").length > before + 1, 60_000)) !== null, true);

  // The permission ends.
  fake.mishap("getupdates", { ret: -14 });
  check("a session that expired puts the bot out of use", (await is((each) => each.status === "expired")) !== null, true);
  const next = (await begin(bob)).body;
  fake.states.push(scanned("SECRETbotTOKEN-two"));
  const back = await read(bob, next.signinId);
  check("a new scan brings it back, the same bot with its link", [back.status, back.botId, (await connected()) !== null, (await db.query("SELECT 1 FROM bot_links")).rowCount], ["done", bot, true, 1]);

  check("the token is in no table or warning", [await holding("SECRETbotTOKEN"), w.warnings.filter((each) => each.includes("SECRETbotTOKEN"))], [[], []]);
  r.close();
}
