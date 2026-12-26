import { createServer, type IncomingMessage, type Server } from "node:http";
import { portOf } from "./teamcheck.world.js";

/** What a call is met with instead of the ordinary answer. */
export type Mishap = "hang" | "garbage" | "drop" | { status: number; description?: string; retryAfter?: number };

export interface Call {
  token: string;
  method: string;
  body: any;
}

/** Telegram's Bot API as far as we use it, with a memory of every call and a way to misbehave. */
export class Telegram {
  readonly calls: Call[] = [];
  readonly files = new Map<string, Buffer>();
  /** Taken from the front by the next call of a method. */
  readonly mishaps = new Map<string, Mishap[]>();
  webhook = "";
  private readonly bots = new Map<string, { id: number; username: string; updates: any[]; next: number; confirmed: number }>();
  private message = 1_000;
  private constructor(private readonly server: Server) {}

  static async start(): Promise<Telegram> {
    const server = createServer((request, response) => {
      void fake.answer(request).then((met) => {
        if (met === "hang") return;
        if (met === "drop") return void request.socket.destroy();
        response.writeHead(met.status, { "content-type": "application/json" });
        response.end(met.body);
      });
    });
    const fake: Telegram = new Telegram(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return fake;
  }

  get api(): string {
    return `http://127.0.0.1:${portOf(this.server)}`;
  }

  bot(token: string, username: string): void {
    this.bots.set(token, { id: Number(token.split(":")[0]), username, updates: [], next: 1, confirmed: 0 });
  }

  /** A message as Telegram would hand it over; `raw` replaces parts of it. */
  say(token: string, from: { id: number; name?: string; bot?: boolean }, text: string, raw: Record<string, unknown> = {}): number {
    const id = ++this.message;
    this.push(token, { message_id: id, date: 1, from: { id: from.id, is_bot: from.bot === true, first_name: from.name ?? `P${from.id}` }, chat: { id: from.id, type: "private" }, ...(text === "" ? {} : { text }), ...raw });
    return id;
  }

  /** The same, in a group; `at` puts "@name" before it. */
  group(token: string, chat: number, from: { id: number; name?: string; bot?: boolean }, text: string, at: string | null = null, raw: Record<string, unknown> = {}): number {
    const words = at === null ? text : `@${at} ${text}`;
    return this.say(token, from, words, { chat: { id: chat, type: "supergroup", title: "The team" }, ...(at === null ? {} : { entities: [{ type: "mention", offset: 0, length: at.length + 1 }] }), ...raw });
  }

  push(token: string, message: unknown): void {
    const bot = this.bots.get(token)!;
    bot.updates.push({ update_id: bot.next++, message });
  }

  /** Hands over again what was already confirmed. */
  rewind(token: string, updates: number): void {
    this.bots.get(token)!.confirmed -= updates;
  }

  mishap(method: string, ...what: Mishap[]): void {
    this.mishaps.set(method, [...(this.mishaps.get(method) ?? []), ...what]);
  }

  of(...methods: string[]): Call[] {
    return this.calls.filter((call) => methods.includes(call.method));
  }

  /** What a chat was sent or shows now, as plain words. */
  texts(chat: number): string[] {
    return this.of("sendMessage", "editMessageText").filter((call) => call.body?.chat_id === chat).map((call) => String(call.body.text));
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  private async answer(request: IncomingMessage): Promise<"hang" | "drop" | { status: number; body: string | Buffer }> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const file = /^\/file\/bot([^/]+)\/(.+)$/.exec(request.url ?? "");
    if (file !== null) {
      const found = this.files.get(file[2] as string);
      return found === undefined ? { status: 404, body: "{}" } : { status: 200, body: found };
    }
    const [, token = "", method = ""] = /^\/bot([^/]+)\/(\w+)$/.exec(request.url ?? "") ?? [];
    const json = String(request.headers["content-type"]).startsWith("application/json");
    const body: any = json ? JSON.parse(raw.toString() || "{}") : { chat_id: Number(/name="chat_id"\r\n\r\n(-?\d+)/.exec(raw.toString("latin1"))?.[1]), form: raw.toString("latin1") };
    if (method !== "getUpdates" || this.mishaps.has(method)) this.calls.push({ token, method, body });
    const met = this.mishaps.get(method)?.shift();
    if (this.mishaps.get(method)?.length === 0) this.mishaps.delete(method);
    if (met === "hang" || met === "drop") return met;
    if (met === "garbage") return { status: 200, body: "<html>not what you wanted" };
    if (met !== undefined) return { status: met.status, body: JSON.stringify({ ok: false, error_code: met.status, description: met.description ?? "no", ...(met.retryAfter === undefined ? {} : { parameters: { retry_after: met.retryAfter } }) }) };
    const bot = this.bots.get(token);
    if (bot === undefined) return { status: 401, body: JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }) };
    const ok = (result: unknown): { status: number; body: string } => ({ status: 200, body: JSON.stringify({ ok: true, result }) });
    switch (method) {
      case "getMe":
        return ok({ id: bot.id, is_bot: true, first_name: "Helper bot", username: bot.username });
      case "getWebhookInfo":
        return ok({ url: this.webhook });
      case "getUpdates": {
        if (typeof body.offset === "number") bot.confirmed = Math.max(bot.confirmed, body.offset - 1);
        const until = Date.now() + Math.min(Number(body.timeout ?? 0) * 1_000, 20_000);
        for (;;) {
          const waiting = bot.updates.filter((one) => one.update_id > bot.confirmed);
          if (waiting.length > 0 || Date.now() >= until || request.socket.destroyed) return ok(waiting.slice(0, 100));
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
      case "getFile":
        return this.files.has(`docs/${body.file_id}`) ? ok({ file_id: body.file_id, file_path: `docs/${body.file_id}` }) : { status: 400, body: JSON.stringify({ ok: false, error_code: 400, description: "file is too big" }) };
      default:
        return ok({ message_id: method === "editMessageText" ? body.message_id : ++this.message });
    }
  }
}
