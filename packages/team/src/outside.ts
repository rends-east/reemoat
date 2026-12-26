import { lookup as systemLookup } from "node:dns/promises";
import { request as plainRequest, type IncomingHttpHeaders } from "node:http";
import { request as tlsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/**
 * The only way out to an address a person gave. Every address a name has must be public, and the connection is made to
 * one that was checked, so a name that answers differently a moment later changes nothing.
 */

export interface OutsideHooks {
  /** For tests: what a name resolves to. `port` and `plain` count only for an address `allow` lets through. */
  lookup?: (host: string) => Promise<{ address: string; family?: number; port?: number; plain?: boolean }[]>;
  /** For tests: an address that is not public and may be reached all the same, over plain HTTP too. */
  allow?: (address: string) => boolean;
}

export type OutsideCode = "refused" | "unresolved" | "timeout" | "too_large" | "network";

/** Its words are fixed: neither the address nor what answered is in them. */
export class OutsideError extends Error {
  constructor(
    readonly code: OutsideCode,
    readonly certificate = false,
  ) {
    super(`an outside address: ${code}`);
  }
}

export interface OutsideRequest {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
  /** How many redirects to follow, each checked anew and without `authorization`; a request that carries a secret follows none. */
  redirects?: number;
  /** Only these hosts, redirects included. */
  hosts?: readonly string[];
  /** Told each piece as it comes; true when enough has. */
  enough?: (chunk: Buffer, headers: IncomingHttpHeaders) => boolean;
}

export interface OutsideAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const RESOLVE_MS = 10_000;
const CERTIFICATE = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/;

/** An address the owner of this server has opened, public or not, over plain HTTP too. */
export type Permit = (host: string, port: number, address: string) => boolean;

const closed4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) closed4.addSubnet(address, bits, "ipv4");
// IPv6 is open only inside the global block, so mapped, NAT64, local and link ones are all out.
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const closed6 = new BlockList();
for (const [address, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) closed6.addSubnet(address, bits, "ipv6");

export function isPublic(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !closed4.check(address, "ipv4");
  return family === 6 && !address.includes("%") && global6.check(address, "ipv6") && !closed6.check(address, "ipv6");
}

interface Target {
  host: string;
  port: number;
  secure: boolean;
  addresses: { address: string; family: number }[];
}

export class Outside {
  private constructor(
    private readonly hooks: OutsideHooks,
    private readonly ownHost: string | null,
    private readonly permit: Permit,
  ) {}

  /** `publicUrl` is this server's own, which nothing here may reach. */
  static create(options: { hooks?: OutsideHooks | undefined; publicUrl?: string | null | undefined; permit?: Permit } = {}): Outside {
    const own = options.publicUrl ? new URL(options.publicUrl).hostname.replace(/\.$/, "") : null;
    return new Outside(options.hooks ?? {}, own, options.permit ?? (() => false));
  }

  /** Throws `OutsideError` for an address that may not be reached. */
  async check(url: string): Promise<void> {
    await this.target(parsed(url), AbortSignal.timeout(RESOLVE_MS));
  }

  async send(url: string, wanted: OutsideRequest): Promise<OutsideAnswer> {
    const deadline = AbortSignal.timeout(wanted.timeoutMs);
    const signal = wanted.signal === undefined ? deadline : AbortSignal.any([deadline, wanted.signal]);
    let at = parsed(url);
    let headers = { ...wanted.headers };
    let method = wanted.method ?? "GET";
    for (let hop = 0; ; hop += 1) {
      if (wanted.hosts !== undefined && !wanted.hosts.includes(at.hostname)) throw new OutsideError("refused");
      const target = await this.target(at, signal);
      const answer = await once(at, target, { ...wanted, method, headers }, signal);
      const location = answer.headers.location;
      if (!REDIRECTS.has(answer.status) || location === undefined || hop >= (wanted.redirects ?? 0)) return answer;
      at = parsed(location, at);
      headers = Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "authorization"));
      if (answer.status <= 303) method = "GET";
    }
  }

  private async target(url: URL, signal: AbortSignal): Promise<Target> {
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "") throw new OutsideError("refused");
    const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (host === "" || host === this.ownHost) throw new OutsideError("refused");
    const literal = isIP(host);
    let found: { address: string; family?: number; port?: number; plain?: boolean }[];
    if (literal !== 0) found = [{ address: host }];
    else {
      try {
        const asked: Promise<typeof found> = this.hooks.lookup === undefined ? systemLookup(host, { all: true, verbatim: true }) : this.hooks.lookup(host);
        found = await within(asked, AbortSignal.any([signal, AbortSignal.timeout(RESOLVE_MS)]));
      } catch (error) {
        throw error instanceof OutsideError ? error : new OutsideError("unresolved");
      }
    }
    if (found.length === 0) throw new OutsideError("unresolved");
    const asked = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
    let hooked = true;
    let opened = true;
    for (const one of found) {
      const own = this.permit(host, asked, one.address);
      if (!own) opened = false;
      if (isPublic(one.address)) hooked = false;
      else if (!own && this.hooks.allow?.(one.address) !== true) throw new OutsideError("refused");
    }
    const test = hooked ? found[0] : undefined;
    if (url.protocol === "http:" && test === undefined && !opened) throw new OutsideError("refused");
    const secure = url.protocol === "https:" && test?.plain !== true;
    const port = test?.port ?? asked;
    return { host, port, secure, addresses: found.map((one) => ({ address: one.address, family: isIP(one.address) })) };
  }
}

function parsed(url: string, base?: URL): URL {
  try {
    return new URL(url, base);
  } catch {
    // Not an address at all.
    throw new OutsideError("refused");
  }
}

function within<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = (): void => reject(new OutsideError("timeout"));
    if (signal.aborted) return late();
    signal.addEventListener("abort", late, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", late));
  });
}

function once(url: URL, target: Target, wanted: OutsideRequest, signal: AbortSignal): Promise<OutsideAnswer> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new OutsideError("timeout"));
    const pinned: LookupFunction = (_host, options, done) => {
      if (options.all === true) (done as unknown as (error: null, all: Target["addresses"]) => void)(null, target.addresses);
      else done(null, target.addresses[0]!.address, target.addresses[0]!.family);
    };
    const literal = isIP(target.host) !== 0;
    const headers = { ...wanted.headers, host: url.host, ...(wanted.body === undefined ? {} : { "content-length": String(Buffer.byteLength(wanted.body)) }) };
    let over = false;
    const fail = (code: OutsideCode, certificate = false): void => {
      if (over) return;
      over = true;
      signal.removeEventListener("abort", late);
      request.destroy();
      reject(new OutsideError(code, certificate));
    };
    const late = (): void => fail("timeout");
    const options = {
      host: target.host,
      port: target.port,
      path: `${url.pathname}${url.search}`,
      method: wanted.method ?? "GET",
      headers,
      // No socket is kept: each connection is checked for itself.
      agent: false as const,
      lookup: pinned,
      ...(target.secure && !literal ? { servername: target.host } : {}),
    };
    let request: ReturnType<typeof plainRequest>;
    try {
      request = (target.secure ? tlsRequest : plainRequest)(options);
    } catch {
      // A header's own value may be in the words.
      return reject(new OutsideError("network"));
    }
    signal.addEventListener("abort", late, { once: true });
    request.on("error", (error: NodeJS.ErrnoException) => fail("network", CERTIFICATE.test(error.code ?? "")));
    request.on("response", (response) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const done = (): void => {
        if (over) return;
        over = true;
        signal.removeEventListener("abort", late);
        request.destroy();
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) });
      };
      response.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > wanted.maxBytes) return fail("too_large");
        chunks.push(chunk);
        if (wanted.enough?.(chunk, response.headers) === true) done();
      });
      response.on("end", done);
      response.on("error", () => fail("network"));
      response.on("aborted", () => fail("network"));
    });
    request.end(wanted.body);
  });
}
