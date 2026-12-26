import { Agent, request as httpRequest, type ClientRequest, type IncomingMessage, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import type pg from "pg";
import { TEAM_PEER_HEADER, TEAM_PEER_SECRET_HEADER } from "@reemoat/protocol";
import { bearerToken, errorEnvelope } from "../../../src/http.js";
import type { Hub } from "./hub.js";
import type { Identity } from "./identity.js";
import { outsideWorkspace, requireWholeKey } from "./keyscope.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import type { Tickets } from "./tickets.js";

export interface LiveTicket {
  userId: string;
  machineId: string;
  path: string;
  token: string;
}

export interface LiveOptions {
  pool: pg.Pool;
  identity: Identity;
  hub: Hub;
  tickets: Tickets<LiveTicket>;
}

const TOKEN_HEADER = "x-reemoat-machine-token";
const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];
// The daemon answers this computer and its own app: the person's Host, Origin and credentials stay here.
const WITHHELD = ["authorization", "cookie", "expect", "host", "origin", TOKEN_HEADER, TEAM_PEER_HEADER, TEAM_PEER_SECRET_HEADER];
/** Below the daemon's own keep-alive, so a connection is not reused as it closes. */
const IDLE_MS = 4_000;
const CORS = [
  ["access-control-allow-origin", "*"],
  ["access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS"],
  ["access-control-allow-headers", `authorization, content-type, if-match, ${TOKEN_HEADER}`],
  ["access-control-max-age", "600"],
] as const;

function forwarded(raw: string[], withheld: string[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([raw[i] as string, raw[i + 1] as string]);
  const named = pairs.filter(([name]) => name.toLowerCase() === "connection").flatMap(([, value]) => value.split(",").map((one) => one.trim().toLowerCase()));
  const drop = new Set([...HOP, ...withheld, ...named]);
  return pairs.filter(([name]) => !drop.has(name.toLowerCase()));
}

export async function owns(pool: pg.Pool, machineId: string, userId: string): Promise<void> {
  const { rowCount } = await pool.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL", [machineId, userId]);
  if (rowCount === 0) throw notFound();
}

/** A node Agent whose connections are the machine's streams. */
export class Streams extends Agent {
  private readonly idle = new Map<Duplex, NodeJS.Timeout>();

  constructor(
    private readonly hub: Hub,
    private readonly machineId: string,
  ) {
    super({ keepAlive: true });
  }

  override createConnection(_options: unknown, callback?: (error: Error | null, stream: Duplex) => void): undefined {
    this.hub.stream(this.machineId).then(
      (stream) => {
        // One stream is one TCP connection, so its end is the end of it; the no-ops are what Agent asks of a socket.
        stream.once("end", () => stream.destroy());
        const none = (): Duplex => stream;
        callback?.(null, Object.assign(stream, { setKeepAlive: none, setNoDelay: none, setTimeout: none, ref: none, unref: none }));
      },
      (error: Error) => callback?.(error, undefined as unknown as Duplex),
    );
    return undefined;
  }

  override keepSocketAlive(socket: Duplex): boolean {
    this.idle.set(socket, setTimeout(() => socket.destroy(), IDLE_MS).unref());
    return true;
  }

  override reuseSocket(socket: Duplex, request: ClientRequest): void {
    clearTimeout(this.idle.get(socket));
    this.idle.delete(socket);
    super.reuseSocket(socket, request);
  }

  dropIdle(): void {
    for (const sockets of Object.values(this.freeSockets)) for (const socket of sockets ?? []) socket.destroy();
  }
}

export class Live {
  private readonly agents = new Map<string, Streams>();
  private readonly spliced = new Set<Duplex>();

  private constructor(private readonly options: LiveOptions) {}

  static create(options: LiveOptions): Live {
    return new Live(options);
  }

  /** A person's connections are reused for that person only. */
  private agent(userId: string, machineId: string): Streams {
    const key = `${machineId} ${userId}`;
    let agent = this.agents.get(key);
    if (agent === undefined) this.agents.set(key, (agent = new Streams(this.options.hub, machineId)));
    return agent;
  }

  drop(machineId: string): void {
    for (const [key, agent] of this.agents) if (key.startsWith(`${machineId} `)) agent.dropIdle();
  }

  async handle(request: IncomingMessage, response: ServerResponse, machineId: string, path: string): Promise<void> {
    for (const [name, value] of CORS) response.setHeader(name, value);
    if (request.method === "OPTIONS" && request.headers["access-control-request-method"] !== undefined) return void response.writeHead(204).end();
    try {
      const person = await this.options.identity.person(bearerToken(request.headers.authorization));
      requireWholeKey(person.key);
      if (person.key?.workspaceId != null) throw outsideWorkspace();
      await owns(this.options.pool, machineId, person.id);
      if (!this.options.hub.online(machineId)) throw new Refusal(503, "machine_offline", "the machine is not connected");
      this.forward(request, response, this.agent(person.id, machineId), path, true);
    } catch (error) {
      this.refuse(response, error);
    }
  }

  private refuse(response: ServerResponse, error: unknown): void {
    if (response.headersSent || response.destroyed) return void response.destroy();
    const refusal = error instanceof Refusal ? error : new Refusal(502, "machine_failed", "the machine did not answer the request");
    response.writeHead(refusal.status, { "content-type": "application/json" }).end(JSON.stringify(errorEnvelope(refusal.code, refusal.message)));
  }

  private forward(request: IncomingMessage, response: ServerResponse, agent: Streams, path: string, retry: boolean): void {
    // Node takes some headers, Host among them, only as one string.
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of forwarded(request.rawHeaders, WITHHELD)) {
      const key = name.toLowerCase();
      const held = headers[key];
      headers[key] = held === undefined ? value : [...(typeof held === "string" ? [held] : held), value];
    }
    headers["host"] = "127.0.0.1";
    const token = request.headers[TOKEN_HEADER];
    if (typeof token === "string") headers["authorization"] = `Bearer ${token}`;
    if (request.headers["transfer-encoding"] !== undefined) headers["transfer-encoding"] = "chunked";
    let upstream: ClientRequest;
    try {
      upstream = httpRequest({ agent, method: request.method, path, headers });
    } catch {
      // A target Node will not send as it stands.
      return this.refuse(response, badRequest("that path cannot be forwarded"));
    }
    const gone = (): void => {
      if (!response.writableFinished) upstream.destroy();
    };
    response.on("close", gone);
    upstream.on("error", (error: NodeJS.ErrnoException) => {
      response.off("close", gone);
      const stale = upstream.reusedSocket && error.code === "ECONNRESET" && (request.method === "GET" || request.method === "HEAD");
      if (stale && retry && !response.headersSent && !response.destroyed) return this.forward(request, response, agent, path, false);
      this.refuse(response, error);
    });
    upstream.on("response", (answer) => {
      const kept = forwarded(answer.rawHeaders, []).filter(([name]) => !name.toLowerCase().startsWith("access-control-"));
      for (const [name] of CORS) response.removeHeader(name);
      response.writeHead(answer.statusCode ?? 502, [...kept, ...CORS].flat());
      const socket = answer.socket;
      // Not every Node version pauses a socket that is not TCP when its reader is full.
      answer.on("data", (chunk: Buffer) => {
        if (response.write(chunk)) return;
        answer.pause();
        socket.pause();
        response.once("drain", () => {
          socket.resume();
          answer.resume();
        });
      });
      answer.on("end", () => {
        socket.resume();
        response.end();
      });
      answer.on("error", () => response.destroy());
      answer.on("close", () => {
        if (!answer.complete) response.destroy();
      });
    });
    if (request.complete && request.readableEnded) upstream.end();
    else request.pipe(upstream);
  }

  /** The upgrade is written to the stream as it came and the two are joined, so the 101 and every frame are the machine's own. */
  async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, machineId: string, path: string): Promise<void> {
    const cut = path.indexOf("?");
    const pathname = cut === -1 ? path : path.slice(0, cut);
    const query = cut === -1 ? [] : path.slice(cut + 1).split("&");
    const isTicket = (pair: string): boolean => new URLSearchParams(pair).has("ticket");
    const presented = query.find(isTicket);
    const ticket = this.options.tickets.take(presented === undefined ? null : new URLSearchParams(presented).get("ticket"));
    if (ticket === null || ticket.machineId !== machineId || ticket.path.split("?")[0] !== pathname) {
      throw new Refusal(401, "invalid_ticket", "that ticket does not open this");
    }
    await owns(this.options.pool, machineId, ticket.userId);
    const stream = await this.options.hub.stream(machineId);
    if (socket.destroyed) return void stream.destroy();
    const rest = query.filter((pair) => !isTicket(pair));
    const lines = [
      `GET ${pathname}${rest.length === 0 ? "" : `?${rest.join("&")}`} HTTP/1.1`,
      "Host: 127.0.0.1",
      "Connection: Upgrade",
      "Upgrade: websocket",
      `Authorization: Bearer ${ticket.token}`,
      ...forwarded(request.rawHeaders, [...WITHHELD, "content-length"]).map(([name, value]) => `${name}: ${value}`),
    ];
    this.spliced.add(socket);
    stream.write(`${lines.join("\r\n")}\r\n\r\n`, "latin1");
    if (head.length > 0) stream.write(head);
    socket.pipe(stream).pipe(socket);
    const later = (end: Duplex): void => void setTimeout(() => end.destroy(), 5_000).unref();
    socket.on("close", () => {
      this.spliced.delete(socket);
      stream.end();
      later(stream);
    });
    stream.on("close", () => {
      socket.end();
      later(socket);
    });
    stream.once("end", () => socket.end());
  }

  close(): void {
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
    for (const socket of this.spliced) socket.destroy();
  }
}
