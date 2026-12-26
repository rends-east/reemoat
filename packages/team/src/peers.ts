import { request as httpRequest, type ClientRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { TEAM_PEER_ANSWER_HEADER, TEAM_PEER_HEADER, TEAM_PEER_SECRET_HEADER, TEAM_PEERS_PATH } from "@reemoat/protocol";
import type pg from "pg";
import { bearerToken, errorEnvelope } from "../../../src/http.js";
import type { Hub } from "./hub.js";
import type { Identity, MachineIdentity } from "./identity.js";
import { Streams } from "./live.js";
import { notFound, Refusal } from "./refusal.js";

export const PEER_BODY_BYTES = 1024 * 1024;
export const PEER_ANSWER_BYTES = 1024 * 1024;
export const PEER_TIMEOUT_MS = 10_000;
export const PEER_PER_MINUTE = 60;
const PEERS_MAX = 128;

const ROUTES: Record<string, string> = { agents: "GET", messages: "POST", notices: "POST" };

export interface PeersOptions {
  pool: pg.Pool;
  identity: Identity;
  hub: Hub;
}

interface Answered {
  status: number;
  type: string;
  body: Buffer;
}

const silent = (): Refusal => new Refusal(504, "machine_silent", "the machine did not answer");

/** What one machine asks of another machine of the same owner. Nothing of a body is kept or logged. */
export class Peers {
  private readonly agents = new Map<string, Streams>();
  private readonly buckets = new Map<string, { tokens: number; at: number }>();

  private constructor(private readonly options: PeersOptions) {}

  static create(options: PeersOptions): Peers {
    return new Peers(options);
  }

  drop(machineId: string): void {
    this.agents.get(machineId)?.dropIdle();
  }

  close(): void {
    for (const agent of this.agents.values()) agent.destroy();
    this.agents.clear();
  }

  async handle(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    try {
      const machine = await this.options.identity.machine(bearerToken(request.headers.authorization));
      await this.linked(machine.id, machine.ownerId);
      if (path === TEAM_PEERS_PATH) {
        if (request.method !== "GET") throw notFound();
        return this.json(response, 200, { machines: await this.list(machine) });
      }
      const [target = "", route = "", ...rest] = path.slice(TEAM_PEERS_PATH.length + 1).split("/");
      if (rest.length > 0 || !Object.hasOwn(ROUTES, route) || ROUTES[route] !== request.method || !/^\w{1,100}$/.test(target) || target === machine.id) throw notFound();
      this.take(machine.id);
      await this.linked(target, machine.ownerId);
      if (!this.options.hub.online(target)) throw new Refusal(503, "machine_offline", "the machine is not connected");
      const far = this.options.hub.peer(target);
      if (far === null || far.ownerId !== machine.ownerId) throw notFound();
      if (far.secret === null) throw new Refusal(404, "peer_too_old", "that machine takes nothing from other machines");
      const body = route === "agents" ? null : await read(request);
      const answer = await this.carry(target, request.method as string, `/peer/${route}`, body, { [TEAM_PEER_HEADER]: machine.id, [TEAM_PEER_SECRET_HEADER]: far.secret });
      response.writeHead(answer.status, { "content-type": answer.type, "content-length": answer.body.length, [TEAM_PEER_ANSWER_HEADER]: "1" }).end(answer.body);
    } catch (error) {
      if (response.headersSent || response.destroyed) return void response.destroy();
      const refusal = error instanceof Refusal ? error : new Refusal(502, "machine_failed", "the machine did not answer the request");
      this.json(response, refusal.status, errorEnvelope(refusal.code, refusal.message));
    } finally {
      // An unread body would hold the connection.
      request.resume();
    }
  }

  private json(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  }

  private async linked(machineId: string, ownerId: string): Promise<void> {
    const { rowCount } = await this.options.pool.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL", [machineId, ownerId]);
    if (rowCount === 0) throw notFound();
  }

  private async list(machine: MachineIdentity): Promise<{ id: string; name: string; online: boolean }[]> {
    const { rows } = await this.options.pool.query("SELECT id, name FROM machines WHERE owner_id = $1 AND id <> $2 AND removed_at IS NULL ORDER BY name, id LIMIT $3", [machine.ownerId, machine.id, PEERS_MAX]);
    return rows.map((row) => ({ id: row.id as string, name: row.name as string, online: this.options.hub.peer(row.id as string)?.ownerId === machine.ownerId }));
  }

  private take(machineId: string): void {
    const now = Date.now();
    const bucket = this.buckets.get(machineId) ?? { tokens: PEER_PER_MINUTE, at: now };
    const tokens = Math.min(PEER_PER_MINUTE, bucket.tokens + ((now - bucket.at) * PEER_PER_MINUTE) / 60_000);
    this.buckets.set(machineId, { tokens: tokens < 1 ? tokens : tokens - 1, at: now });
    if (tokens < 1) throw new Refusal(429, "rate_limited", "too many requests to other machines; wait a moment");
  }

  private carry(machineId: string, method: string, path: string, body: Buffer | null, peer: Record<string, string>): Promise<Answered> {
    let agent = this.agents.get(machineId);
    if (agent === undefined) this.agents.set(machineId, (agent = new Streams(this.options.hub, machineId)));
    const headers = { host: "127.0.0.1", ...peer, ...(body === null ? {} : { "content-type": "application/json", "content-length": String(body.length) }) };
    return new Promise((resolve, reject) => {
      let upstream: ClientRequest | null = null;
      let settled = false;
      const done = (answer: Answered | Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!(answer instanceof Error)) return resolve(answer);
        upstream?.destroy();
        reject(answer);
      };
      const timer = setTimeout(() => done(silent()), PEER_TIMEOUT_MS);
      const send = (retry: boolean): void => {
        const sent = httpRequest({ agent, method, path, headers });
        upstream = sent;
        sent.on("error", (error: NodeJS.ErrnoException) => {
          if (!settled && retry && method === "GET" && sent.reusedSocket && error.code === "ECONNRESET") return send(false);
          done(error);
        });
        sent.on("response", (answer) => {
          const parts: Buffer[] = [];
          let bytes = 0;
          answer.on("data", (part: Buffer) => {
            bytes += part.length;
            if (bytes > PEER_ANSWER_BYTES) return done(new Refusal(502, "answer_too_large", "the machine's answer is too large"));
            parts.push(part);
          });
          answer.on("error", done);
          answer.on("close", () => {
            if (!answer.complete) done(new Refusal(502, "machine_failed", "the machine's answer was cut off"));
          });
          answer.on("end", () => done({ status: answer.statusCode ?? 502, type: answer.headers["content-type"] ?? "application/json", body: Buffer.concat(parts) }));
        });
        sent.end(body ?? undefined);
      };
      send(true);
    });
  }
}

async function read(request: IncomingMessage): Promise<Buffer> {
  const large = (): Refusal => new Refusal(413, "payload_too_large", `a request body may not exceed ${PEER_BODY_BYTES} bytes`);
  if (Number(request.headers["content-length"] ?? 0) > PEER_BODY_BYTES) throw large();
  const parts: Buffer[] = [];
  let bytes = 0;
  // Not broken out of: that would destroy the socket before the refusal is written.
  for await (const part of request as AsyncIterable<Buffer>) {
    bytes += part.length;
    if (bytes <= PEER_BODY_BYTES) parts.push(part);
    else if (bytes > 4 * PEER_BODY_BYTES) break;
  }
  if (bytes > PEER_BODY_BYTES) throw large();
  return Buffer.concat(parts);
}
