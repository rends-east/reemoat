import { freshBytes, readRunFrame } from "./runs";
import { CLOSE_REDIAL, closeQuietly, fromBase64Url, SOCKET_ROTATE_MARGIN_MS, type StreamSocket } from "./socket";
import type { RunView } from "./wire";

const CLOSE_TOKEN_EXPIRED = 4401;
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 8_000;
const SAY_GONE_AFTER = 4;
const ROTATE_RETRY_MS = 15_000;

export interface RunSink {
  hello(run: RunView, start: number): void;
  output(bytes: Uint8Array, at: number, lost: number): void;
  exit(code: number | null, signal: string | null): void;
  state(state: "connecting" | "live" | "gone"): void;
}

export type RunInput = { t: "in"; data: string } | { t: "resize"; cols: number; rows: number };

export type RunDialer = {
  ensureToken(force?: boolean): Promise<string>;
  tokenExpiresAt(): number | null;
  resolveRoute(): Promise<unknown>;
  currentRoute(): unknown;
  openRunSocket(runId: string, since: number, token: string, route: unknown): StreamSocket;
};

export class RunAttach {
  private socket: StreamSocket | null = null;
  private successor: StreamSocket | null = null;
  private live = false;
  private received: number;
  private exited = false;
  private stopped = false;
  private failures = 0;
  private generation = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private rotateTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly machine: RunDialer,
    private readonly runId: string,
    since: number,
    private readonly sink: RunSink,
  ) {
    this.received = since;
    this.sink.state("connecting");
    void this.connect();
  }

  send(input: RunInput): boolean {
    if (this.stopped || !this.live || this.exited || this.socket === null) return false;
    try {
      this.socket.send(JSON.stringify(input));
      return true;
    } catch {
      return false;
    }
  }

  close(): void {
    this.stopped = true;
    this.generation += 1;
    this.clearTimers();
    closeQuietly(this.socket);
    closeQuietly(this.successor);
    this.socket = null;
    this.successor = null;
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    if (this.rotateTimer !== null) clearTimeout(this.rotateTimer);
    this.retryTimer = null;
    this.rotateTimer = null;
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    let token: string;
    let route: unknown;
    try {
      token = await this.machine.ensureToken();
      route = await this.machine.resolveRoute();
    } catch {
      return this.retryLater();
    }
    if (this.stopped) return;
    if (route === null) return this.retryLater();
    closeQuietly(this.successor);
    this.successor = null;
    const generation = ++this.generation;
    this.socket = this.open(token, route, generation, false);
  }

  private open(token: string, route: unknown, generation: number, isSuccessor: boolean): StreamSocket {
    const socket = this.machine.openRunSocket(this.runId, this.received, token, route);
    socket.onmessage = (message): void => {
      if (generation !== this.generation) return;
      const frame = readRunFrame(message.data);
      if (frame === null) return;
      switch (frame.t) {
        case "hello":
          if (isSuccessor) {
            closeQuietly(this.socket);
            this.socket = socket;
            this.successor = null;
          } else if (socket !== this.socket) {
            return;
          }
          this.failures = 0;
          this.live = true;
          this.sink.hello(frame.run, frame.start);
          this.sink.state("live");
          this.scheduleRotation();
          return;
        case "out": {
          const bytes = fromBase64(frame.data);
          if (bytes === null) return;
          const fresh = freshBytes(this.received, frame.at, bytes);
          this.received = fresh.end;
          if (fresh.bytes.length > 0) this.sink.output(fresh.bytes, fresh.end - fresh.bytes.length, fresh.lost);
          return;
        }
        case "exit":
          if (this.exited) return;
          this.exited = true;
          this.sink.exit(frame.code, frame.signal);
          this.close();
          return;
      }
    };
    socket.onerror = (): void => {
    };
    socket.onclose = (event): void => {
      if (generation !== this.generation) return;
      if (isSuccessor && this.successor === socket) {
        this.successor = null;
        this.scheduleRotation(ROTATE_RETRY_MS);
        return;
      }
      if (socket !== this.socket) return;
      this.socket = null;
      this.live = false;
      if (this.stopped) return;
      if (this.exited) return;
      if (event.code === CLOSE_TOKEN_EXPIRED) {
        void this.machine.ensureToken(true).then(
          () => this.connect(),
          () => this.retryLater(),
        );
        return;
      }
      if (event.code === CLOSE_REDIAL) {
        this.retryLater(RECONNECT_MIN_MS, true);
        return;
      }
      this.retryLater();
    };
    return socket;
  }

  private retryLater(floorMs = RECONNECT_MIN_MS, now = false): void {
    if (this.stopped) return;
    this.failures += 1;
    const gone = this.failures >= SAY_GONE_AFTER;
    const backoff = now ? floorMs : Math.min(RECONNECT_MIN_MS * 2 ** (this.failures - 1), RECONNECT_MAX_MS);
    this.sink.state(gone ? "gone" : "connecting");
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, backoff);
  }

  private scheduleRotation(overrideMs?: number): void {
    if (this.rotateTimer !== null) clearTimeout(this.rotateTimer);
    this.rotateTimer = null;
    if (this.stopped || this.exited) return;
    let delay = overrideMs;
    if (delay === undefined) {
      const expiresAt = this.machine.tokenExpiresAt();
      if (expiresAt === null) return;
      delay = expiresAt - SOCKET_ROTATE_MARGIN_MS - Date.now();
    }
    this.rotateTimer = setTimeout(
      () => {
        this.rotateTimer = null;
        void this.rotate();
      },
      Math.max(delay, 1_000),
    );
  }

  private async rotate(): Promise<void> {
    if (this.stopped || this.exited || this.socket === null || this.successor !== null) return;
    let token: string;
    let route: unknown;
    try {
      token = await this.machine.ensureToken();
      route = this.machine.currentRoute() ?? (await this.machine.resolveRoute());
    } catch {
      this.scheduleRotation(ROTATE_RETRY_MS);
      return;
    }
    if (route === null || this.stopped || this.socket === null) {
      this.scheduleRotation(ROTATE_RETRY_MS);
      return;
    }
    this.successor = this.open(token, route, this.generation, true);
  }
}

function fromBase64(text: string): Uint8Array | null {
  if (text.length === 0) return new Uint8Array(0);
  return fromBase64Url(text.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"));
}
