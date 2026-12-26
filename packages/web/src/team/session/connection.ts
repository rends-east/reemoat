import { ApiError, answerAlreadyLanded } from "../../http";
import type { StreamSocket } from "../../socket";
import { runAttachPath } from "../../runs";
import { RunAttach, type RunDialer, type RunSink } from "../../runSocket";
import type { RunDaemon } from "../../ui/runAccessCore";
import { runRefusal } from "./runs";
import type { ContentValue } from "../../elicitation";
import { isTerminal, type ElicitationField, type EventsPage, type RunsAvailable, type RunView, type SessionSnapshot, type StoredEvent, type StreamFrame } from "../../wire";

export interface SessionResponse {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
  blob?(): Promise<Blob>;
}

export interface SessionSocket {
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  close(): void;
}

export interface SessionDeps {
  fetch(url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<SessionResponse>;
  /** Takes a path on the page's own origin. */
  socket(path: string): SessionSocket;
  auth(): Record<string, string>;
  later(run: () => void, ms: number): () => void;
  now(): number;
}

export interface SessionState {
  /** `gone` is "not here": no such session, or not this person's machine. */
  phase: "opening" | "live" | "waiting" | "gone";
  offline: boolean;
  trouble: string | null;
  session: SessionSnapshot | null;
  events: readonly StoredEvent[];
  /** Earlier events the machine still holds. */
  older: boolean;
  /** The machine no longer holds some of what came before. */
  lost: boolean;
  /** Whether the machine runs commands; null until it has been asked. */
  runs: RunsAvailable | null;
}

/** `unsure`: the answer was lost, so the machine may have taken it. */
export type SayResult = { kind: "sent"; note: string | null } | { kind: "refused" | "unsure"; message: string };

export const TAIL = 400;
const TOKEN_MARGIN_MS = 60_000;
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 8_000;
const NEVER_SENT = ["machine_offline", "machine_silent"];

export class SessionConnection {
  private state: SessionState = { phase: "opening", offline: false, trouble: null, session: null, events: [], older: false, lost: false, runs: null };
  private readonly listeners = new Set<() => void>();
  private readonly base: string;
  private token: { value: string; until: number } | null = null;
  private current: SessionSocket | null = null;
  private next: SessionSocket | null = null;
  private closed = false;
  private attempt = 0;
  private turn = 0;
  private cancelRetry: (() => void) | null = null;
  private cancelRenew: (() => void) | null = null;
  /** The highest seq accounted for; null before the first snapshot. */
  private cursor: number | null = null;
  /** Everything above this and up to the cursor is held, but for the holes. */
  private floor = 0;
  private firstSeq = 0;
  private holes: [number, number][] = [];
  private filling = false;
  private paging = false;
  private refreshing = false;

  private constructor(
    private readonly machineId: string,
    private readonly sessionId: string,
    private readonly deps: SessionDeps,
  ) {
    this.base = `/team/v1/machines/${encodeURIComponent(machineId)}`;
  }

  static start(machineId: string, sessionId: string, deps: SessionDeps): SessionConnection {
    const connection = new SessionConnection(machineId, sessionId, deps);
    void connection.connect();
    return connection;
  }

  get = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  close(): void {
    this.closed = true;
    this.cancelRetry?.();
    this.cancelRenew?.();
    this.drop(this.next);
    this.drop(this.current);
    this.next = this.current = null;
    this.token = null;
  }

  /** Dial again now: the page is shown again, the network is back, or the machine said so. */
  wake(): void {
    if (this.closed || this.state.phase === "gone") return;
    this.attempt = 0;
    void this.connect();
  }

  private set(patch: Partial<SessionState>): void {
    if (this.closed) return;
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private drop(socket: SessionSocket | null): void {
    if (socket === null) return;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
  }

  private async request<T>(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<T> {
    const sent = { ...this.deps.auth(), ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) };
    const response = await this.deps.fetch(path, { method, headers: sent, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string; detail?: unknown } } | null;
    if (!response.ok) {
      const error = parsed?.error;
      throw new ApiError(response.status, error?.code ?? `http_${response.status}`, error?.message ?? `HTTP ${response.status}`, error?.detail, parsed);
    }
    if (parsed === null) throw new ApiError(response.status, "bad_response", "The answer could not be read");
    return parsed as T;
  }

  private async machineToken(): Promise<string> {
    if (this.token !== null && this.deps.now() < this.token.until) return this.token.value;
    const issued = await this.request<{ token: string; expiresAt: number; serverTime?: number }>("POST", "/v1/tokens", {}, { machine: this.machineId });
    // The lifetime is read against the issuer's clock where it says one.
    const life = issued.expiresAt - (issued.serverTime ?? this.deps.now());
    const usable = Math.max(life - TOKEN_MARGIN_MS, life / 2);
    this.token = { value: issued.token, until: this.deps.now() + usable };
    this.cancelRenew?.();
    this.cancelRenew = this.deps.later(() => this.wake(), Math.max(usable, 1_000));
    return issued.token;
  }

  /** The machine's own API. A GET refused for its token is asked once more with a new one. */
  private async live<T>(method: string, path: string, body?: unknown, again = method === "GET"): Promise<T> {
    const token = await this.machineToken();
    try {
      return await this.request<T>(method, `${this.base}/live${path}`, { "x-reemoat-machine-token": token }, body);
    } catch (error) {
      if (!ApiError.isApiError(error) || error.status !== 401) throw error;
      this.token = null;
      if (!again) throw error;
      return this.live<T>(method, path, body, false);
    }
  }

  private get path(): string {
    return `/sessions/${encodeURIComponent(this.sessionId)}`;
  }

  private async connect(): Promise<void> {
    if (this.closed) return;
    const turn = ++this.turn;
    const stale = (): boolean => this.closed || turn !== this.turn;
    this.cancelRetry?.();
    this.cancelRetry = null;
    this.drop(this.next);
    this.next = null;
    try {
      // Asked on every dial: a refused upgrade says nothing, and this says whether the machine is there.
      const { session } = await this.live<{ session: SessionSnapshot }>("GET", this.path);
      if (stale()) return;
      const token = await this.machineToken();
      if (this.cursor === null) this.restart(Math.max(0, session.lastSeq - TAIL), session);
      const { ticket } = await this.request<{ ticket: string }>("POST", `${this.base}/tickets`, {}, { machineToken: token, path: `${this.path}/stream` });
      if (stale()) return;
      this.set({ session, offline: false });
      this.open(`${this.base}/live${this.path}/stream?since=${this.cursor}&ticket=${encodeURIComponent(ticket)}`);
    } catch (error) {
      if (stale()) return;
      this.failed(error);
    }
  }

  private restart(since: number, session: SessionSnapshot): void {
    this.cursor = this.floor = since;
    this.firstSeq = session.firstSeq;
    this.holes = [];
    this.set({ events: [], older: since >= session.firstSeq, lost: false });
  }

  private failed(error: unknown): void {
    const known = ApiError.isApiError(error) ? error : null;
    if (known !== null && (known.status === 404 || known.status === 403)) {
      this.gone();
      return;
    }
    const offline = known !== null && NEVER_SENT.includes(known.code);
    const trouble = offline ? "The machine is offline." : known !== null ? known.message : "The server cannot be reached.";
    this.set({ offline, trouble, phase: this.current === null ? "waiting" : "live" });
    this.retry();
  }

  private gone(): void {
    this.set({ phase: "gone", session: null, events: [] });
    this.close();
  }

  private retry(): void {
    if (this.closed) return;
    this.cancelRetry?.();
    const ms = Math.min(RETRY_MIN_MS * 2 ** this.attempt, RETRY_MAX_MS);
    this.attempt += 1;
    this.cancelRetry = this.deps.later(() => void this.connect(), ms);
  }

  /** The socket in use stays until its successor has said hello, so a renewed token leaves no break. */
  private open(path: string): void {
    const socket = this.deps.socket(path);
    this.next = socket;
    socket.onmessage = (message) => {
      if (typeof message.data !== "string") return;
      let frame: StreamFrame;
      try {
        frame = JSON.parse(message.data) as StreamFrame;
      } catch {
        // The cursor has not moved, so the next dial replays it.
        return;
      }
      this.frame(frame, socket);
    };
    socket.onclose = (event) => {
      if (socket === this.next) this.next = null;
      else if (socket === this.current) this.current = null;
      else return;
      if (event.code === 4404) return this.gone();
      if (event.code === 4401) this.token = null;
      if (this.next !== null) return;
      if (this.current === null) this.set({ phase: "waiting", trouble: "The connection was lost." });
      this.retry();
    };
  }

  private frame(frame: StreamFrame, socket: SessionSocket): void {
    if (frame.type === "hello") {
      if (socket !== this.next) return;
      this.drop(this.current);
      this.current = socket;
      this.next = null;
      this.attempt = 0;
      // A log that ends before what is held is a different log.
      if (frame.lastSeq < (this.cursor ?? 0)) this.restart(Math.max(0, frame.lastSeq - TAIL), frame.session);
      this.firstSeq = frame.firstSeq;
      this.set({ phase: "live", offline: false, trouble: null });
      this.snapshot(frame.session);
      void this.fill();
      return;
    }
    if (socket !== this.current) return;
    if (frame.type === "events") {
      const fresh: StoredEvent[] = [];
      let cursor = this.cursor ?? 0;
      for (const stored of frame.events) {
        if (stored.seq <= cursor) continue;
        if (stored.seq > cursor + 1) this.holes.push([cursor + 1, stored.seq - 1]);
        fresh.push(stored);
        cursor = stored.seq;
      }
      this.cursor = cursor;
      this.merge(fresh);
      if (this.holes.length > 0) void this.fill();
    } else if (frame.type === "snapshot") {
      this.snapshot(frame.session);
    } else if (frame.type === "lagged") {
      const cursor = this.cursor ?? 0;
      if (frame.to <= cursor) return;
      if (frame.reason === "evicted") this.set({ lost: true });
      else this.holes.push([Math.max(cursor + 1, frame.from), frame.to]);
      this.cursor = frame.to;
      void this.fill();
    }
  }

  private snapshot(session: SessionSnapshot): void {
    if (session.reduced === undefined) return this.set({ session });
    // A cut frame may leave out requests, so the whole row is asked for.
    this.set({ session: { ...session, pendingPermissions: this.state.session?.pendingPermissions ?? session.pendingPermissions } });
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const { session } = await this.live<{ session: SessionSnapshot }>("GET", this.path);
      this.set({ session });
    } catch {
      // The next snapshot or dial brings it.
    } finally {
      this.refreshing = false;
    }
  }

  private merge(more: readonly StoredEvent[]): void {
    if (more.length === 0) return;
    const held = this.state.events;
    if ((held.at(-1)?.seq ?? 0) < more[0]!.seq) return this.set({ events: [...held, ...more] });
    const bySeq = new Map<number, StoredEvent>();
    for (const stored of [...held, ...more]) bySeq.set(stored.seq, stored);
    this.set({ events: [...bySeq.values()].sort((a, b) => a.seq - b.seq) });
  }

  /** Every event of `from..to` the machine still holds, a page at a time. */
  private async read(from: number, to: number): Promise<void> {
    let since = from - 1;
    while (since < to && !this.closed) {
      const page = await this.live<EventsPage>("GET", `${this.path}/events?since=${since}&limit=${Math.min(to - since, 5_000)}`);
      this.firstSeq = page.firstSeq;
      if (page.gap) this.set({ lost: true });
      const wanted = page.events.filter((one) => one.seq > since && one.seq <= to);
      if (wanted.length === 0) return;
      this.merge(wanted);
      since = wanted.at(-1)!.seq;
    }
  }

  private async fill(): Promise<void> {
    if (this.filling) return;
    this.filling = true;
    try {
      for (let hole = this.holes[0]; hole !== undefined; hole = this.holes[0]) {
        await this.read(hole[0], hole[1]);
        this.holes.shift();
      }
    } catch {
      // Kept, and read again after the next hello.
    } finally {
      this.filling = false;
    }
  }

  async older(): Promise<void> {
    if (this.paging || !this.state.older) return;
    this.paging = true;
    try {
      const from = Math.max(0, this.floor - TAIL);
      await this.read(from + 1, this.floor);
      this.floor = from;
      this.set({ older: from >= this.firstSeq });
    } finally {
      this.paging = false;
    }
  }

  /** `key` is the message's own: a daemon that keys sends takes a repeat under it once. */
  async say(text: string, key: string): Promise<SayResult> {
    const session = this.state.session;
    try {
      await this.machineToken();
      if (session !== null && isTerminal(session.status)) {
        const resumed = await this.live<{ session: SessionSnapshot }>("POST", `${this.path}/resume`);
        this.set({ session: resumed.session });
      }
    } catch (error) {
      return { kind: "refused", message: ApiError.isApiError(error) ? error.message : "The machine could not be reached; nothing was sent." };
    }
    try {
      const answer = await this.live<{ queued?: boolean; taskComment?: { columnTitle?: string }; session?: SessionSnapshot }>("POST", `${this.path}/prompt`, { text, key });
      if (answer.session !== undefined) this.set({ session: answer.session });
      const note = answer.taskComment !== undefined ? "Added as a comment on its task." : answer.queued === true ? "Queued until this turn ends." : null;
      return { kind: "sent", note };
    } catch (error) {
      if (ApiError.isApiError(error) && (error.status < 500 || NEVER_SENT.includes(error.code) || error.code === "shutting_down")) return { kind: "refused", message: error.message };
      return { kind: "unsure", message: "The answer was lost, so it may or may not have arrived. Check the conversation before sending again." };
    }
  }

  async askRuns(): Promise<void> {
    try {
      this.set({ runs: await this.live<RunsAvailable>("GET", "/runs/available") });
    } catch (error) {
      // An older daemon has no such route; anything else is asked again with the next look.
      if (ApiError.isApiError(error) && error.status === 404) this.set({ runs: { available: false, reason: null } });
    }
  }

  /** The command runs of this session, reached the way the rest of the page reaches the machine. */
  runDaemon(): RunDaemon {
    return {
      listRuns: () => this.live<{ runs: RunView[] }>("GET", `${this.path}/runs`),
      startRun: async (_session, body) => {
        try {
          return await this.live<{ run: RunView }>("POST", `${this.path}/runs`, body);
        } catch (error) {
          void this.askRuns();
          throw runRefusal(error, body.command);
        }
      },
      stopRun: (runId) => this.live<{ run: RunView }>("DELETE", `/runs/${encodeURIComponent(runId)}`),
      attachRun: (runId: string, since: number, sink: RunSink) => new RunAttach(this.dialer(runId), runId, since, sink),
    };
  }

  /** A run's socket takes a ticket of its own for every dial, made out to that run alone. */
  private dialer(runId: string): RunDialer {
    const attach = `/runs/${encodeURIComponent(runId)}/attach`;
    return {
      ensureToken: (force) => {
        if (force === true) this.token = null;
        return this.machineToken();
      },
      resolveRoute: async () =>
        (await this.request<{ ticket: string }>("POST", `${this.base}/tickets`, {}, { machineToken: await this.machineToken(), path: attach })).ticket,
      currentRoute: () => null,
      openRunSocket: (_run, since, _token, ticket) =>
        this.deps.socket(`${this.base}/live${runAttachPath(runId, since)}&ticket=${encodeURIComponent(String(ticket))}`) as unknown as StreamSocket,
      tokenExpiresAt: () => (this.token === null ? null : this.token.until + TOKEN_MARGIN_MS),
    };
  }

  async stop(): Promise<void> {
    await this.live("POST", `${this.path}/cancel`);
  }

  private async answered(path: string, body: unknown, expired: string): Promise<void> {
    try {
      await this.live("POST", `${this.path}/${path}`, body);
    } catch (error) {
      if (!answerAlreadyLanded(error, expired)) throw error;
    }
    void this.refresh();
  }

  answerPermission(id: string, answer: { optionId: string } | { cancel: true }): Promise<void> {
    return this.answered(`permissions/${encodeURIComponent(id)}`, answer, "permission_expired");
  }

  async questionFields(id: string): Promise<ElicitationField[]> {
    return (await this.live<{ fields: ElicitationField[] }>("GET", `${this.path}/elicitations/${encodeURIComponent(id)}`)).fields;
  }

  answerQuestion(id: string, answer: { content: Record<string, ContentValue> } | { decline: true } | { cancel: true }): Promise<void> {
    return this.answered(`elicitations/${encodeURIComponent(id)}`, answer, "elicitation_expired");
  }
}

export const browserSessionDeps = (auth: () => Record<string, string>): SessionDeps => ({
  fetch: (url, init) => fetch(url, init),
  socket: (path) => new WebSocket(`${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}${path}`) as unknown as SessionSocket,
  auth,
  later: (run, ms) => {
    const timer = window.setTimeout(run, ms);
    return () => window.clearTimeout(timer);
  },
  now: () => Date.now(),
});
