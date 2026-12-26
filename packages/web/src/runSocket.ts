import { CLOSE_REDIAL, closeQuietly, fromBase64Url, type StreamSocket } from "./e2ee";
import { SOCKET_ROTATE_MARGIN_MS, type MachineConnection } from "./machine";
import { freshBytes, readRunFrame } from "./runs";
import type { RunView } from "./wire";

// One command run's attach socket: replay from a byte offset, then live output, and the one socket the app writes to (Q5.122).

const CLOSE_TOKEN_EXPIRED = 4401;
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 8_000;
/** Dials in a row that never said hello before the card says so; it goes on asking, since a link that is back says nothing. */
const SAY_GONE_AFTER = 4;
const ROTATE_RETRY_MS = 15_000;

export interface RunSink {
  hello(run: RunView, start: number): void;
  /** Contiguous bytes from `at`; `lost` counts the bytes before them the daemon no longer held. */
  output(bytes: Uint8Array, at: number, lost: number): void;
  exit(code: number | null, signal: string | null): void;
  /** `gone`: not reached for a while. `live` may still follow. */
  state(state: "connecting" | "live" | "gone"): void;
}

export type RunInput = { t: "in"; data: string } | { t: "resize"; cols: number; rows: number };

/** The machine as this socket needs it; a route is whatever its `openRunSocket` takes back. */
export type RunDialer = Pick<MachineConnection, "ensureToken" | "tokenExpiresAt"> & {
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

  /** False when nothing live could carry it: a keystroke is not queued for a socket that may never come. */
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
            // Closed only now: any earlier leaves a moment with neither socket live.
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
          // A rotation's two sockets both deliver; offsets make the overlap free.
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
          // Everything the run will say has been said: the connection goes back rather than idling to its token's end.
          this.close();
          return;
      }
    };
    socket.onerror = (): void => {
      // Always followed by close.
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
      // An ended run has said everything; the daemon closes after its exit frame or keeps it open, either is the end.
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

  /** A replacement opened before the token expires, resuming at the bytes already held; the daemon's socket cannot re-authenticate (Q5.24). */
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
  // The daemon sends standard base64; fromBase64Url reads the URL-safe alphabet without padding.
  return fromBase64Url(text.replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"));
}
