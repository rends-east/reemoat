import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { request as httpRequest, type ClientRequest, type IncomingMessage, type RequestOptions, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { extname, join, sep } from "node:path";
import { pipeline } from "node:stream";
import { acceptsGzip, errorEnvelope, type ErrorStatus } from "../../../src/http.js";
import { APP_PATH } from "./gitsetup.js";
import { Refusal } from "./refusal.js";

export interface FrontOptions {
  identityUrl: string;
  /** The built page's folder; null serves none. */
  pageDir: string | null;
  /** The one other origin the page may post a form to: the code host's. */
  formTarget?: string;
  /** How many proxies of the owner's stand in front; 0 believes no x-forwarded-*. */
  trustedProxyHops: number;
  onWarning: (message: string) => void;
  /** Somebody renamed themselves through the page, under this credential. */
  onRenamed?: (credential: string) => void;
  /** Asked before a deletion of an account is passed on: whose it is, null to leave it to identity; a throw refuses it. */
  beforeDeletion?: (credential: string, target: string | null) => Promise<string | null>;
  /** Identity has deleted it; the answer goes out once this is done. */
  onDeleted?: (userId: string, credential: string) => Promise<void>;
}

/** Where GitHub sends somebody back to: the page itself, at an address it can be told. */
export const SETUP_PATH = "/team/git/setup";

/** Where a person says yes to a program outside: the page itself. */
export const CONSENT_PATH = "/oauth/authorize";

/** What the team server answers outside `/team/`: the tool server's addresses and their descriptions. */
export const OUTSIDE_PATHS = /^\/(?:mcp|w\/[\w-]{1,100}\/mcp|\.well-known\/(?:oauth-protected-resource(?:\/mcp|\/w\/[\w-]{1,100}\/mcp)?|oauth-authorization-server|openid-configuration))$/;

const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"];
const HOST = /^[\w.~:[\]-]{1,255}$/;
const MAX_ADDRESS_CHARS = 64;
const ANSWER_MS = 60_000;

const pageHeaders = (formTarget: string | undefined): Record<string, string> => ({
  "content-security-policy": `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://raw.githubusercontent.com; object-src 'none'; base-uri 'self'; form-action 'self'${formTarget === undefined ? "" : ` ${new URL(formTarget).origin}`}; frame-ancestors 'none'`,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
});

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** The request's path decoded, or null where another reader of it could see a different path. */
export function normalPath(target: string): string | null {
  const cut = target.indexOf("?");
  const raw = cut === -1 ? target : target.slice(0, cut);
  if (!raw.startsWith("/") || target.includes("#") || raw.includes("\\")) return null;
  const segments = raw.slice(1).split("/");
  const decoded: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment === "" && index < segments.length - 1) return null;
    let one: string;
    try {
      one = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (one === "." || one === ".." || /[/\\\x00-\x1f\x7f]/.test(one)) return null;
    decoded.push(one);
  }
  return `/${decoded.join("/")}`;
}

/** The entry `hops` from the right, the end the owner's own proxy appends to. */
function fromRight(header: string | string[] | undefined, hops: number): string | null {
  if (hops <= 0) return null;
  const entries = String(header ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return entries[entries.length - hops] ?? null;
}

/** Who is asking, as the owner's proxies say it, else the socket. */
export function clientAddress(forwarded: string | string[] | undefined, hops: number, socket: string | undefined): string {
  const address = fromRight(forwarded, hops) ?? socket ?? "unknown";
  return (address.startsWith("::ffff:") ? address.slice(7) : address).slice(0, MAX_ADDRESS_CHARS);
}

function endToEnd(raw: string[]): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) pairs.push([raw[i] as string, raw[i + 1] as string]);
  const named = pairs.filter(([name]) => name.toLowerCase() === "connection").flatMap(([, value]) => value.split(",").map((one) => one.trim().toLowerCase()));
  const drop = new Set([...HOP, ...named]);
  return pairs.filter(([name]) => !drop.has(name.toLowerCase()));
}

function answer(response: ServerResponse, status: ErrorStatus, code: string, message: string): void {
  if (response.headersSent || response.destroyed) return void response.destroy();
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(errorEnvelope(code, message)));
}

const missing = (response: ServerResponse): void => answer(response, 404, "not_found", "not found");

/** Everything outside `/team/`: the page's files, and the identity server behind the same origin. */
export class Front {
  private constructor(
    private readonly identity: URL,
    private readonly page: string | null,
    private readonly hops: number,
    private readonly onWarning: (message: string) => void,
    private readonly onRenamed: (credential: string) => void,
    private readonly beforeDeletion: NonNullable<FrontOptions["beforeDeletion"]>,
    private readonly onDeleted: NonNullable<FrontOptions["onDeleted"]>,
    private readonly headers: Record<string, string>,
  ) {}

  static async create(options: FrontOptions): Promise<Front> {
    const page = options.pageDir === null ? null : await realpath(options.pageDir);
    return new Front(new URL(options.identityUrl), page, options.trustedProxyHops, options.onWarning, options.onRenamed ?? (() => {}), options.beforeDeletion ?? (async () => null), options.onDeleted ?? (async () => {}), pageHeaders(options.formTarget));
  }

  handle(request: IncomingMessage, response: ServerResponse): void {
    this.route(request, response).catch((error: unknown) => {
      this.onWarning(`front: ${String(error)}`);
      response.destroy();
    });
  }

  private async route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = normalPath(request.url ?? "");
    // People, sign-up and mail are the page's to administer; keys, the trust root and other people's machines only `cpctl` reaches, on the server itself.
    if (path === null || /^\/v1\/internal(\/|$)/i.test(path) || (/^\/v1\/admin(\/|$)/i.test(path) && !/^\/v1\/admin\/(users|settings|mail)(\/|$)/.test(path))) return missing(response);
    const other = request.method === "DELETE" ? /^\/v1\/admin\/users\/([^/]+)$/.exec(path)?.[1] : undefined;
    if (other !== undefined || (request.method === "POST" && path === "/v1/me/delete")) return this.deletion(request, response, other ?? null);
    if (path.startsWith("/v1/") || path === "/install.sh") return this.proxy(request, response);
    if (request.method !== "GET" && request.method !== "HEAD") return missing(response);
    if (await this.file(path, request, response)) return;
    this.proxy(request, response);
  }

  private async deletion(request: IncomingMessage, response: ServerResponse, target: string | null): Promise<void> {
    const credential = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
    if (credential === undefined) return this.proxy(request, response);
    let userId: string | null;
    try {
      userId = await this.beforeDeletion(credential, target);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      request.resume();
      response.writeHead(error.status, { "content-type": "application/json" }).end(JSON.stringify(errorEnvelope(error.code, error.message, error.detail)));
      return;
    }
    this.proxy(request, response, userId === null ? undefined : () => this.onDeleted(userId, credential));
  }

  private async within(file: string): Promise<{ path: string; size: number } | null> {
    try {
      const path = await realpath(file);
      if (!path.startsWith(`${this.page}${sep}`)) return null;
      const found = await stat(path);
      return found.isFile() ? { path, size: found.size } : null;
    } catch {
      // No such file, or a name the disk will not take.
      return null;
    }
  }

  private async file(path: string, request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    if (this.page === null) return false;
    const segments = path === "/" || path === SETUP_PATH || path === APP_PATH || path === CONSENT_PATH ? ["team.html"] : path.slice(1).split("/");
    if (segments.some((segment) => segment === "" || segment.startsWith("."))) return false;
    const name = (segments.at(-1) as string).toLowerCase();
    if (name.endsWith(".map") || name.endsWith(".map.gz")) return false;
    const plain = await this.within(join(this.page, ...segments));
    if (plain === null) return false;
    const packed = acceptsGzip(request.headers["accept-encoding"] as string | undefined) ? await this.within(`${plain.path}.gz`) : null;
    const sent = packed ?? plain;
    response.writeHead(200, {
      ...this.headers,
      "content-type": TYPES[extname(name)] ?? "application/octet-stream",
      "content-length": sent.size,
      "cache-control": segments[0] === "assets" ? "public, max-age=31536000, immutable" : "no-cache",
      vary: "accept-encoding",
      ...(packed === null ? {} : { "content-encoding": "gzip" }),
    });
    if (request.method === "HEAD") response.end();
    // A failure here has already cut the response, which is all the caller can be told.
    else pipeline(createReadStream(sent.path), response, () => {});
    return true;
  }

  private proxy(request: IncomingMessage, response: ServerResponse, deleted?: () => Promise<void>): void {
    const host = request.headers.host ?? "";
    // Identity builds its URL from Host, so one carrying a path or a query would move the request elsewhere.
    if (!HOST.test(host)) return answer(response, 400, "bad_request", "that Host header is not valid");
    const headers: Record<string, string | string[]> = {};
    for (const [name, value] of endToEnd(request.rawHeaders)) {
      const key = name.toLowerCase();
      if (key === "host" || key === "expect" || key === "forwarded" || key.startsWith("x-forwarded-")) continue;
      const held = headers[key];
      headers[key] = held === undefined ? value : [...(typeof held === "string" ? [held] : held), value];
    }
    const address = clientAddress(request.headers["x-forwarded-for"], this.hops, request.socket.remoteAddress);
    const proto = fromRight(request.headers["x-forwarded-proto"], this.hops)?.toLowerCase();
    const named = fromRight(request.headers["x-forwarded-host"], this.hops);
    headers["host"] = host;
    headers["x-forwarded-for"] = address;
    headers["x-forwarded-proto"] = proto === "https" ? "https" : "http";
    headers["x-forwarded-host"] = named !== null && HOST.test(named) ? named : host;
    if (request.headers["transfer-encoding"] !== undefined) headers["transfer-encoding"] = "chunked";

    const { protocol, hostname, port, pathname } = this.identity;
    const options: RequestOptions & { servername?: string } = {
      protocol,
      hostname: hostname.replace(/^\[|\]$/g, ""),
      port,
      path: `${pathname.replace(/\/+$/, "")}${request.url}`,
      method: request.method,
      headers,
      agent: false,
    };
    if (protocol === "https:") options.servername = hostname;
    let upstream: ClientRequest;
    try {
      upstream = (protocol === "https:" ? httpsRequest : httpRequest)(options);
    } catch {
      // A target Node will not send as it stands.
      return answer(response, 400, "bad_request", "that path cannot be forwarded");
    }
    upstream.setTimeout(ANSWER_MS, () => upstream.destroy(new Error("no answer")));
    response.on("close", () => {
      if (!response.writableFinished) upstream.destroy();
    });
    upstream.on("error", (error) => {
      request.unpipe(upstream);
      // The rest of the body is read away so that the refusal can be delivered.
      request.resume();
      if (response.writableEnded || response.destroyed) return;
      this.onWarning(`identity: ${error.message}`);
      answer(response, 503, "identity_unavailable", "the identity server did not answer");
    });
    upstream.on("response", async (incoming) => {
      upstream.setTimeout(0);
      const bearer = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
      if (request.method === "PATCH" && incoming.statusCode === 200 && bearer !== undefined && normalPath(request.url ?? "") === "/v1/me") this.onRenamed(bearer);
      if (deleted !== undefined && (incoming.statusCode === 200 || incoming.statusCode === 204)) await deleted().catch((error: unknown) => this.onWarning(`front: ${String(error)}`));
      try {
        response.writeHead(incoming.statusCode ?? 502, endToEnd(incoming.rawHeaders).flat());
      } catch (error) {
        this.onWarning(`identity: ${String(error)}`);
        return void upstream.destroy();
      }
      response.flushHeaders();
      // A cut answer cuts the caller's too, which is what pipeline does.
      pipeline(incoming, response, () => {});
    });
    request.pipe(upstream);
  }
}
