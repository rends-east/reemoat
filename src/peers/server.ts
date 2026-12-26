import { randomBytes, timingSafeEqual } from "node:crypto";
import { TEAM_PEER_ANSWER_HEADER, TEAM_PEERS_PATH } from "@reemoat/protocol";

import { LINK_SCOPE, type Principal } from "../auth.js";
import { describeError } from "../http.js";
import type { PeerLink } from "../store/sqlite.js";
import { PEER_REQUEST_TIMEOUT_MS, type PeerAnswer } from "./channel.js";
import type { PeerNetwork } from "./hub.js";

export const SERVER_PEERS_EVERY_MS = 30_000;
const MAX_ANSWER_BYTES = 1024 * 1024;
const MAX_MACHINES = 128;
const CARRIED = new Set(["GET /peer/agents", "POST /peer/messages", "POST /peer/notices"]);

export interface ServerPeersOptions {
  url: string;
  /** This machine's enrolled key. */
  key: string;
  /** While true the machine neither asks nor answers. */
  localOnly?: () => boolean;
  /** Machines a held message still waits for: reached for until the list has been read once, rather than given up on. */
  waiting?: () => { id: string; name: string }[];
  everyMs?: number;
  onWarning?: (detail: string) => void;
}

/** The owner's other machines, reached through the team server (CONTRACT-23 A). */
export class ServerPeers implements PeerNetwork {
  private machines: { id: string; name: string }[] | null = null;
  private secret: string | null = null;
  private readAt = 0;
  private reading: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;

  private constructor(private readonly options: ServerPeersOptions) {}

  static create(options: ServerPeersOptions): ServerPeers {
    return new ServerPeers(options);
  }

  /** A fresh secret for one hello: what the server must present to be taken as another machine. */
  renew(): string {
    return (this.secret = randomBytes(32).toString("base64url"));
  }

  up(): void {
    void this.refresh();
    if (this.timer !== null) return;
    this.timer = setInterval(() => void this.refresh(), this.options.everyMs ?? SERVER_PEERS_EVERY_MS);
    this.timer.unref();
  }

  down(): void {
    this.secret = null;
  }

  close(): void {
    this.down();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Who the two headers name, or null where they are not the server's. */
  async principal(machineId: string, secret: string): Promise<Principal | null> {
    const held = this.secret;
    if (held === null || this.keptLocal() || !/^\w{1,100}$/.test(machineId)) return null;
    const got = Buffer.from(secret);
    const want = Buffer.from(held);
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    // A machine that linked since the list was read: it is named, and can be answered, only once it is in it.
    if (!this.machines?.some((one) => one.id === machineId) && Date.now() - this.readAt > 1_000) await this.refresh();
    const name = this.machines?.find((one) => one.id === machineId)?.name ?? machineId;
    return {
      subject: machineId,
      scopes: [LINK_SCOPE],
      machineId: null,
      expiresAt: null,
      tokenId: null,
      deviceId: null,
      keyThumbprint: null,
      via: "signed",
      link: { id: `srv:${machineId}`, sourceMachineId: machineId, sourceLabel: name },
    };
  }

  links(): PeerLink[] {
    if (this.keptLocal()) return [];
    return (this.machines ?? this.options.waiting?.() ?? []).map((one) => ({
      id: `srv:${one.id}`,
      targetMachineId: one.id,
      targetName: one.name,
      targetKey: "",
      relayUrl: null,
      token: "",
      expiresAt: Number.MAX_SAFE_INTEGER,
      vouches: [],
      updatedAt: this.readAt,
    }));
  }

  refresh(): Promise<void> {
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  async request(link: PeerLink, request: { method: "GET" | "POST"; path: string; body?: unknown }, timeoutMs = PEER_REQUEST_TIMEOUT_MS): Promise<PeerAnswer> {
    const failed = (status: number, code: string): PeerAnswer => ({ ok: false, status, code, relayUrl: null });
    if (this.keptLocal()) return failed(0, "kept_local");
    if (!CARRIED.has(`${request.method} ${request.path}`)) return failed(0, "not_served_by_the_server");
    const path = `${TEAM_PEERS_PATH}/${encodeURIComponent(link.targetMachineId)}${request.path.slice("/peer".length)}`;
    try {
      const answer = await this.ask(request.method, path, request.body, timeoutMs);
      if (answer.far) return { ok: true, status: answer.status, body: answer.body };
      const code = (answer.body as { error?: { code?: unknown } } | null)?.error?.code;
      // Read as a daemon that has no such route, which is what it is to a sender.
      if (code === "peer_too_old") return { ok: true, status: 404, body: answer.body };
      return failed(answer.status, typeof code === "string" ? code : "refused");
    } catch (error) {
      return failed(0, (error as { name?: unknown }).name === "TimeoutError" ? "timeout" : "unreachable");
    }
  }

  private async read(): Promise<void> {
    if (this.keptLocal()) return;
    this.readAt = Date.now();
    try {
      const answer = await this.ask("GET", TEAM_PEERS_PATH, undefined, PEER_REQUEST_TIMEOUT_MS);
      const list = (answer.body as { machines?: unknown } | null)?.machines;
      if (answer.status !== 200 || !Array.isArray(list)) throw new Error(`the team server answered ${answer.status}`);
      this.machines = list.slice(0, MAX_MACHINES).flatMap((one: { id?: unknown; name?: unknown } | null) =>
        typeof one?.id === "string" && /^\w{1,100}$/.test(one.id) && typeof one.name === "string"
          ? [{ id: one.id, name: one.name.replace(/[\u0000-\u001f]/g, " ").slice(0, 256) || one.id }]
          : [],
      );
    } catch (error) {
      this.options.onWarning?.(`could not read the other machines: ${describeError(error)}`);
    }
  }

  private async ask(method: string, path: string, body: unknown, timeoutMs: number): Promise<{ status: number; far: boolean; body: unknown }> {
    const response = await fetch(`${this.options.url.replace(/\/+$/, "")}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.options.key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const parts: Uint8Array[] = [];
    let bytes = 0;
    for await (const part of response.body ?? []) {
      bytes += part.length;
      if (bytes > MAX_ANSWER_BYTES) throw new Error("the answer is too large");
      parts.push(part);
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(Buffer.concat(parts).toString("utf8"));
    } catch {
      // Not JSON: the status is all there is.
    }
    return { status: response.status, far: response.headers.has(TEAM_PEER_ANSWER_HEADER), body: parsed };
  }

  /** Unreadable reads as closed. */
  private keptLocal(): boolean {
    try {
      return this.options.localOnly?.() === true;
    } catch {
      // The store behind it could not be read.
      return true;
    }
  }
}
