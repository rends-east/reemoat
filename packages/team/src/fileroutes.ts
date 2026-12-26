import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import type pg from "pg";
import type { Context, Hono } from "hono";
import { personActor, type Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { attachToTask, deleteFile, fileName, readFileRow, requireStore, taskFiles, upload, type TeamFile } from "./files.js";
import { notFound, Refusal } from "./refusal.js";
import type { Store } from "./store.js";
import { Tickets } from "./tickets.js";

/** The routes that carry a file's bytes or speak of files. */

const TICKET_MS = 60_000;
// Few browsers draw HEIC, so it comes down as a file.
const SHOWN = /^(image\/(?!svg|heic)|video\/|audio\/|application\/pdf$)/;

interface FileTicket {
  workspaceId: string;
  /** The names the workspace goes by in a path. */
  names: string[];
  userId: string;
  fileId: string;
}

export interface FileRoutes {
  pool: pg.Pool;
  feed: Feed;
  store: Store | null;
}

/** Quotes, line breaks and other alphabets cannot break out of this (RFC 6266). */
function disposition(kind: "inline" | "attachment", name: string): string {
  const plain = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encoded.replaceAll("!", "%21")}`;
}

/** One range of bytes, both ends inclusive; null for the whole file, "none" for one outside it. */
function rangeOf(header: string | undefined, size: number): { start: number; end: number } | null | "none" {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (match === null) return null;
  const [, from, to] = match as unknown as [string, string, string];
  if (from === "" && to === "") return null;
  if (from === "") return Number(to) === 0 || size === 0 ? "none" : { start: Math.max(0, size - Number(to)), end: size - 1 };
  if (to !== "" && Number(to) < Number(from)) return null;
  return Number(from) >= size ? "none" : { start: Number(from), end: to === "" ? size - 1 : Math.min(Number(to), size - 1) };
}

async function content(c: Context, store: Store, file: TeamFile): Promise<Response> {
  const etag = `"${file.id}"`;
  const shown = c.req.query("download") === undefined && SHOWN.test(file.type);
  const headers: Record<string, string> = {
    "content-type": file.type === "text/plain" ? "text/plain; charset=utf-8" : file.type,
    "content-disposition": disposition(shown ? "inline" : "attachment", file.name),
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cache-control": "private",
    "accept-ranges": "bytes",
    etag,
  };
  if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
  const condition = c.req.header("if-range");
  const range = condition === undefined || condition === etag ? rangeOf(c.req.header("range"), file.size) : null;
  if (range === "none") return c.body(null, 416, { ...headers, "content-range": `bytes */${file.size}` });
  headers["content-length"] = String(range === null ? file.size : range.end - range.start + 1);
  if (range !== null) headers["content-range"] = `bytes ${range.start}-${range.end}/${file.size}`;
  const status = range === null ? 200 : 206;
  if (c.req.method === "HEAD") return c.body(null, status, headers);
  const stream = await store.read(file.id, range ?? undefined);
  if (stream === null) throw notFound();
  return c.body(Readable.toWeb(stream) as ReadableStream<Uint8Array>, status, headers);
}

/** Registered before the line where a person is asked for: a ticket is all this one needs. */
export function ticketedContent(app: Hono<any>, options: FileRoutes, path: string, tickets: Tickets<FileTicket>): void {
  app.get(path, async (c, next) => {
    const ticket = c.req.query("ticket");
    if (ticket === undefined) return next();
    const held = tickets.peek(ticket);
    if (held === null || !held.names.includes(c.req.param("w") ?? "") || held.fileId !== c.req.param("f")) throw new Refusal(401, "invalid_ticket", "that ticket does not open this");
    const store = requireStore(options.store);
    // The right to read is asked again at every use.
    return content(c, store, await readFileRow(options.pool, held.workspaceId, personActor(held.userId), held.fileId));
  });
}

export const fileTickets = (): Tickets<FileTicket> => new Tickets<FileTicket>(TICKET_MS);

export interface Asked {
  member(c: Context): Promise<string>;
  actor(c: Context): Actor;
  param(c: Context, key: string): string;
  ids(value: unknown): string[];
  body(c: Context): Promise<Record<string, unknown>>;
}

export function fileRoutes(app: Hono<any>, options: FileRoutes, W: string, tickets: Tickets<FileTicket>, asked: Asked): void {
  const { pool, feed } = options;
  const { member, actor, param } = asked;
  app.post(`${W}/files`, async (c) => {
    const incoming = (c.env as { incoming: IncomingMessage }).incoming;
    try {
      const store = requireStore(options.store);
      const workspaceId = await member(c);
      return c.json(await upload(feed, pool, store, workspaceId, actor(c), fileName(c.req.query("name") ?? ""), incoming, c.req.query("answer") === "1", c.req.query("doc") === "1"), 201);
    } finally {
      incoming.resume();
    }
  });
  app.post(`${W}/tasks/:t/files`, async (c) => {
    requireStore(options.store);
    const workspaceId = await member(c);
    const wanted = asked.ids((await asked.body(c))["fileIds"]);
    return c.json({ files: await attachToTask(feed, workspaceId, actor(c), param(c, "t"), wanted) });
  });
  app.get(`${W}/tasks/:t/files`, async (c) => {
    requireStore(options.store);
    return c.json({ files: await taskFiles(pool, await member(c), actor(c), param(c, "t")) });
  });
  app.get(`${W}/files/:f`, async (c) => {
    requireStore(options.store);
    return c.json(await readFileRow(pool, await member(c), actor(c), param(c, "f")));
  });
  app.get(`${W}/files/:f/content`, async (c) => {
    const store = requireStore(options.store);
    return content(c, store, await readFileRow(pool, await member(c), actor(c), param(c, "f")));
  });
  app.post(`${W}/files/:f/ticket`, async (c) => {
    requireStore(options.store);
    const workspaceId = await member(c);
    const fileId = param(c, "f");
    await readFileRow(pool, workspaceId, actor(c), fileId);
    const { rows } = await pool.query("SELECT slug FROM workspaces WHERE id = $1", [workspaceId]);
    const expiresAt = Date.now() + TICKET_MS;
    return c.json({ ticket: tickets.mint({ workspaceId, names: [workspaceId, rows[0]?.slug ?? ""], userId: actor(c).userId, fileId }), expiresAt });
  });
  app.delete(`${W}/files/:f`, async (c) => {
    const store = requireStore(options.store);
    await deleteFile(feed, store, await member(c), actor(c), param(c, "f"));
    return c.body(null, 204);
  });
}
