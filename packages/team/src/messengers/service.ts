import pg from "pg";
import { lockWorkspaces } from "../feed.js";
import { lookAt } from "../filetype.js";
import { newId } from "../refusal.js";
import { botOf, within, type Context } from "./context.js";
import { intake } from "./intake.js";
import { drain, once, recover, show } from "./outbox.js";
import { Fault, type Adapter, type Bot } from "./types.js";
import { unread } from "./context.js";
import { dueWindow, flushWindow, type Waiting } from "./window.js";

/** Holds the connections. One server of a database does: the one that holds its lock. */

const TICK_MS = 250;
const LOCK = "reemoat:messengers";
const ELECT_MS = 3_000;
const BACKOFF_MS = 2_000;
const BACKOFF_MAX_MS = 60_000;
const STABLE_MS = 60_000;
const KEYS_MS = 5 * 60_000;
const KEPT_MS = 30 * 24 * 60 * 60_000;
const SWEEP_MS = 60 * 60_000;
const TAKE_TRIES = 5;
const DOWNLOADS = 4;
const FETCH_MS = 65_000;

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    if (signal.aborted) done();
  });

const codeOf = (error: unknown): string => (error instanceof Fault ? error.code : String((error as { code?: unknown }).code ?? "failed"));

interface Listening {
  generation: number;
  stop: AbortController;
  done: Promise<void>;
}

export class Messengers {
  private readonly stop = new AbortController();
  private lock: pg.Client | null = null;
  private readonly listening = new Map<string, Listening>();
  private readonly busy = new Map<string, Promise<void>>();
  private readonly downloads = new Map<string, Promise<void>>();
  private readonly failures = new Map<string, number>();
  private wake = new AbortController();
  private running: Promise<void> = Promise.resolve();
  private swept = 0;

  private constructor(
    private readonly ctx: Context,
    private readonly databaseUrl: string,
  ) {}

  static start(ctx: Omit<Context, "poke" | "said" | "recent">, databaseUrl: string): Messengers {
    const full: Context = { ...ctx, said: new Map(), recent: new Map(), poke: () => {} };
    const service = new Messengers(full, databaseUrl);
    full.poke = () => service.wake.abort();
    service.running = service.run();
    return service;
  }

  get context(): Context {
    return this.ctx;
  }

  async close(): Promise<void> {
    this.stop.abort();
    this.wake.abort();
    await this.running;
    await this.drop();
  }

  private async drop(): Promise<void> {
    for (const one of this.listening.values()) one.stop.abort();
    // A call that hangs is left behind: what it was sending is found `sending` and never sent again.
    await within(Promise.all([...[...this.listening.values()].map((one) => one.done), ...this.busy.values(), ...this.downloads.values()]), 3_000).catch(() => {});
    this.listening.clear();
    const lock = this.lock;
    this.lock = null;
    // Ending a connection gives its lock back.
    await lock?.end().catch(() => {});
  }

  private async elect(): Promise<boolean> {
    const client = new pg.Client({ connectionString: this.databaseUrl, connectionTimeoutMillis: 5_000 });
    client.on("error", () => {
      if (this.lock === client) this.lock = null;
    });
    try {
      await client.connect();
      const { rows } = await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS held", [LOCK]);
      if (rows[0].held === true) {
        this.lock = client;
        return true;
      }
    } catch (error) {
      this.ctx.onWarning(`messengers: ${codeOf(error)}`);
    }
    await client.end().catch(() => {});
    return false;
  }

  private async run(): Promise<void> {
    const { signal } = this.stop;
    while (!signal.aborted) {
      try {
        if (this.lock === null) {
          if (this.listening.size > 0) await this.drop();
          if (!(await this.elect())) {
            await pause(ELECT_MS, signal);
            continue;
          }
          await recover(this.ctx);
        }
        await this.lock!.query("SELECT 1");
        await this.tick();
      } catch (error) {
        this.ctx.onWarning(`messengers: ${codeOf(error)}`);
        if (this.lock !== null) await this.lock.query("SELECT 1").catch(() => (this.lock = null));
      }
      this.wake = new AbortController();
      // `close` aborts this one too.
      if (!signal.aborted) await pause(TICK_MS, this.wake.signal);
    }
  }

  private async tick(): Promise<void> {
    const { ctx } = this;
    const { rows } = await ctx.pool.query("SELECT * FROM bots WHERE status = 'active'");
    const active = new Map(rows.map((row) => [row.id as string, row]));
    for (const [id, one] of this.listening) {
      if (active.get(id)?.generation === one.generation) continue;
      one.stop.abort();
      this.listening.delete(id);
    }
    for (const row of rows) {
      if (!this.listening.has(row.id)) {
        const stop = new AbortController();
        this.listening.set(row.id, { generation: row.generation, stop, done: this.hold(row, AbortSignal.any([stop.signal, this.stop.signal])).catch((error: unknown) => ctx.onWarning(`messenger ${row.kind} ${row.id}: ${codeOf(error)}`)) });
      }
      // One bot's trouble is not the next one's.
      await this.windows(row)
        .then(() => drain(ctx, row.id, this.busy))
        .then(() => show(ctx, row, this.busy))
        .catch((error: unknown) => ctx.onWarning(`messenger ${row.kind} ${row.id}: ${codeOf(error)}`));
    }
    if (ctx.feed.now() - this.swept < SWEEP_MS) return;
    this.swept = ctx.feed.now();
    ctx.said.clear();
    const before = ctx.feed.now() - KEPT_MS;
    await ctx.pool.query("DELETE FROM bot_incoming WHERE at < $1 AND state <> 'waiting'", [before]);
    await ctx.pool.query("DELETE FROM bot_outbox WHERE at < $1 AND state = 'sent'", [before]);
    await ctx.pool.query("DELETE FROM bot_codes WHERE expires_at < $1", [ctx.feed.now()]);
  }

  private async state(row: pg.QueryResultRow, link: string, problem: string | null, status = "active"): Promise<void> {
    await this.ctx.feed.write(async (unit) => {
      await lockWorkspaces(unit.db, [row.workspace_id]);
      const changed = await unit.db.query(
        "UPDATE bots SET link = $3, problem = $4, status = $5 WHERE id = $1 AND generation = $2 AND status = 'active' AND (link <> $3 OR problem IS DISTINCT FROM $4 OR status <> $5)",
        [row.id, row.generation, link, problem, status],
      );
      if (changed.rowCount !== 0) await unit.emit(row.workspace_id, "messenger.changed", { botId: row.id, agentId: row.agent_id }, { staff: true });
    });
  }

  /** One bot's connection, opened again after it breaks, until it is stopped. */
  private async hold(row: pg.QueryResultRow, signal: AbortSignal): Promise<void> {
    const first = this.ctx.hooks[row.kind]?.backoffMs ?? BACKOFF_MS;
    let delay = first;
    let last = row;
    while (!signal.aborted) {
      let ready = 0;
      let said: Promise<void> = Promise.resolve();
      const opened = botOf(this.ctx, last, () => {
        if (ready !== 0) return;
        ready = Date.now();
        said = this.state(row, "connected", null).catch(() => {});
      });
      if (opened === null) return this.state(row, "failing", "secret_unreadable");
      try {
        await opened.adapter.listen(opened.bot, (event) => this.take(row, opened.adapter, opened.bot, event), signal);
        if (signal.aborted) return;
        throw new Fault("unreachable");
      } catch (error) {
        if (signal.aborted) return;
        await said;
        const code = codeOf(error);
        this.ctx.onWarning(`messenger ${row.kind} ${row.id}: ${code}`);
        if (code === "expired") return this.state(row, "failing", code, "expired");
        await this.state(row, "failing", code);
        if (ready !== 0 && Date.now() - ready >= STABLE_MS) delay = first;
        const asked = error instanceof Fault ? error.retryAfterMs : 0;
        await pause(code === "keys_rejected" ? KEYS_MS : Math.max(asked, delay * (0.8 + Math.random() * 0.4)), signal);
        delay = Math.min(BACKOFF_MAX_MS, delay * 2);
        last = (await this.ctx.pool.query("SELECT * FROM bots WHERE id = $1", [row.id])).rows[0] ?? last;
      }
    }
  }

  private async take(row: pg.QueryResultRow, adapter: Adapter, bot: Bot, event: Parameters<typeof intake>[4]): Promise<void> {
    const key = "moved" in event ? "" : `${row.id} ${event.id}`;
    if (!("moved" in event) && (this.failures.get(key) ?? 0) >= TAKE_TRIES) {
      // What can never be taken is let go of, so that the rest can come.
      this.ctx.onWarning(`messenger ${row.kind} ${row.id}: an event was given up on`);
      return;
    }
    // A command waits for the files of what it closes.
    if (!("moved" in event) && /^\s*\/(new|clear)\b/.test(event.text)) await within(Promise.all(this.fetching(row.id)), 10_000).catch(() => {});
    try {
      await intake(this.ctx, row, adapter, bot.keys, event);
      this.failures.delete(key);
    } catch (error) {
      if (this.failures.size > 1_000) this.failures.clear();
      this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
      throw error;
    }
  }

  private fetching(botId: string): Promise<void>[] {
    return [...this.downloads].filter(([key]) => key.startsWith(`${botId} `)).map(([, work]) => work);
  }

  /** Fetches what waiting rows name and writes each talk's window once it is closed. */
  private async windows(row: pg.QueryResultRow): Promise<void> {
    const { ctx } = this;
    const { rows } = await ctx.pool.query("SELECT * FROM bot_incoming WHERE bot_id = $1 AND state = 'waiting' ORDER BY seq LIMIT 500", [row.id]);
    for (const one of rows) {
      const wanted = (one.payload as Waiting).past === null || (one.payload as Waiting).files.some((file) => file.state === "pending");
      if (!wanted || this.fetching(row.id).length >= DOWNLOADS) continue;
      once(this.downloads, `${row.id} ${one.seq}`, () => this.fetch(row, one), (error) => ctx.onWarning(`messenger ${row.kind} ${row.id}: ${codeOf(error)}`));
    }
    const talks = new Map<string, pg.QueryResultRow[]>();
    for (const one of rows) {
      const key = `${one.conversation}\n${one.thread}`;
      talks.set(key, [...(talks.get(key) ?? []), one]);
    }
    for (const waiting of talks.values()) {
      const due = dueWindow(waiting, ctx.feed.now());
      if (due === null) continue;
      await ctx.feed.write(async (unit) => {
        await lockWorkspaces(unit.db, [row.workspace_id]);
        const bot = (await unit.db.query("SELECT b.*, h.owner_id FROM bots b JOIN agents a ON a.id = b.agent_id JOIN machines h ON h.id = a.machine_id WHERE b.id = $1 AND b.status = 'active'", [row.id])).rows[0];
        if (bot !== undefined) await flushWindow(ctx, unit, bot, due);
      });
    }
  }

  private async fetch(row: pg.QueryResultRow, one: pg.QueryResultRow): Promise<void> {
    const { ctx } = this;
    const opened = botOf(ctx, row);
    if (opened === null) return;
    const { adapter, bot } = opened;
    if ((one.payload as Waiting).past === null) {
      const at = { conversation: one.conversation as string, thread: (one.thread as string) || null };
      // Two seconds: a question is not held up by what was said before it.
      let lost: string | undefined;
      const past = await within(adapter.history?.(bot, at, 10) ?? Promise.resolve([]), 2_000).catch((error: unknown) => {
        lost = unread(error);
        return [];
      });
      await this.amend(one.seq, (payload) => {
        payload.past = past;
        if (lost !== undefined) payload.pastLost = lost;
      });
    }
    const files = (one.payload as Waiting).files;
    const limits = adapter.caps.filesIn;
    for (const [index, file] of files.entries()) {
      if (file.state !== "pending" || this.stop.signal.aborted) continue;
      const max = file.kind === "image" ? (limits.image ?? limits.max) : limits.max;
      let found: { state: "done"; fileId: string } | { state: "failed"; why: string };
      try {
        if (ctx.store === null) found = { state: "failed", why: "this server keeps no files" };
        else if (index >= (limits.count ?? 20)) found = { state: "failed", why: "too many files" };
        else if ((file.size ?? 0) > max) found = { state: "failed", why: "too large" };
        else {
          const got = await within(adapter.fetchFile(bot, file.ref, max), FETCH_MS);
          const { bytes, name } = Buffer.isBuffer(got) ? { bytes: got, name: file.name } : got;
          if (bytes.length === 0 || bytes.length > max) throw new Fault(bytes.length === 0 ? "garbage" : "too_large");
          found = { state: "done", fileId: await this.keep(row, one.user_id, name, bytes) };
        }
      } catch (error) {
        found = { state: "failed", why: codeOf(error) === "too_large" ? "too large" : "it could not be fetched" };
      }
      // Too late, and the draft it made is swept in a day.
      await this.amend(one.seq, (payload) => Object.assign(payload.files[index]!, found));
    }
    ctx.poke();
  }

  private async amend(seq: string, change: (payload: Waiting) => unknown): Promise<void> {
    await this.ctx.feed.write(async (unit) => {
      const held = (await unit.db.query("SELECT payload FROM bot_incoming WHERE seq = $1 AND state = 'waiting' FOR UPDATE", [seq])).rows[0];
      if (held === undefined) return;
      change(held.payload as Waiting);
      await unit.db.query("UPDATE bot_incoming SET payload = $2 WHERE seq = $1", [seq, JSON.stringify(held.payload)]);
    });
  }

  private async keep(row: pg.QueryResultRow, userId: string, name: string, bytes: Buffer): Promise<string> {
    const store = this.ctx.store!;
    const id = newId("f");
    await store.put(id, (async function* () { yield bytes; })());
    try {
      const safe = [...name.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069/\\]/gu, "")].slice(0, 255).join("").trim() || "file";
      const look = await lookAt(async (at, length) => bytes.subarray(at, at + length), safe);
      await this.ctx.pool.query(
        "INSERT INTO files (id, workspace_id, name, size, type, width, height, by_type, by_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'person', $8, $9)",
        [id, row.workspace_id, safe, bytes.length, look.type, look.width, look.height, userId, Date.now()],
      );
      return id;
    } catch (error) {
      await store.remove(id);
      throw error;
    }
  }
}
