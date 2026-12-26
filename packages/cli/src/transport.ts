import { ReemoatError } from "./errors.js";

export interface ReemoatOptions {
  /** The one address: the page, identity and the team server answer on it. */
  server: string;
  /** A personal key, sent as the page sends its session. */
  apiKey: string;
  /** A workspace's id or address; needed only where there is more than one. */
  workspace?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface Request {
  method: string;
  path: string;
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as it is. */
  bytes?: Uint8Array;
  headers?: Record<string, string>;
}

const TIMEOUT_MS = 30_000;
const BYTES_TIMEOUT_MS = 10 * 60_000;

export class Transport {
  private constructor(
    private readonly base: string,
    private readonly apiKey: string,
    private readonly send: typeof fetch,
    private readonly timeoutMs: number,
  ) {}

  static create(options: ReemoatOptions): Transport {
    let url: URL;
    try {
      url = new URL(options.server);
    } catch {
      throw ReemoatError.client("bad_server", "the server is not an address", null, "REEMOAT_SERVER is the address you sign in at, https://…");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw ReemoatError.client("bad_server", "the server is an http or https address");
    if (!/^[\x21-\x7e]+$/.test(options.apiKey)) throw ReemoatError.client("missing_api_key", "no API key", null, "set REEMOAT_API_KEY to a key made in the Reemoat app's settings");
    return new Transport(`${url.origin}${url.pathname.replace(/\/+$/, "")}`, options.apiKey, options.fetch ?? fetch, options.timeoutMs ?? TIMEOUT_MS);
  }

  /** The answer's JSON, null where it has no body. */
  async json<T>(request: Request): Promise<T> {
    const response = await this.raw(request, request.bytes === undefined ? this.timeoutMs : BYTES_TIMEOUT_MS);
    if (response.status === 204) return null as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw ReemoatError.client("unreadable_answer", `the server answered ${response.status} with no JSON; is this the address you sign in at?`);
    }
  }

  async download(path: string): Promise<Uint8Array> {
    const response = await this.raw({ method: "GET", path }, BYTES_TIMEOUT_MS);
    try {
      return new Uint8Array(await response.arrayBuffer());
    } catch {
      throw ReemoatError.client("unreachable", "the download was cut off");
    }
  }

  private async raw(request: Request, timeoutMs: number): Promise<Response> {
    const type = request.bytes !== undefined ? "application/octet-stream" : request.body !== undefined ? "application/json" : null;
    let response: Response;
    try {
      response = await this.send(`${this.base}${request.path}`, {
        method: request.method,
        headers: { authorization: `Bearer ${this.apiKey}`, ...(type === null ? {} : { "content-type": type }), ...request.headers },
        ...(request.bytes !== undefined ? { body: request.bytes as Uint8Array<ArrayBuffer> } : request.body !== undefined ? { body: JSON.stringify(request.body) } : {}),
        // A redirect would take the key elsewhere.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = (error as { name?: unknown }).name === "TimeoutError";
      throw ReemoatError.client(timedOut ? "timeout" : "unreachable", timedOut ? "the server did not answer in time" : `could not reach ${this.base}`);
    }
    if (response.ok) return response;
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Not the envelope: the status is all there is.
    }
    throw ReemoatError.server(response.status, body);
  }
}
