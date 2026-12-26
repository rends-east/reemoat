/** Autopilots and wake-ups as the open pages hold them. No React. */
import { ApiError } from "../../http";
import type { FeedEvent } from "../types";
import type { AutoApi, Detail } from "./api";
import type { ListedAutopilot, Wakeup } from "./types";

export interface AutoState {
  list: ListedAutopilot[] | null;
  failed: boolean;
  details: ReadonlyMap<string, Detail | "missing" | "failed">;
  /** By task; only the ones a page has asked for. */
  wakeups: ReadonlyMap<string, Wakeup[] | "failed">;
  /** Bumped when an autopilot's history or a rule's runs may have moved. */
  ticks: ReadonlyMap<string, number>;
  ran: number;
}

export interface AutoDeps {
  api: AutoApi;
  /** Null where there is no automation for this person. */
  workspace(): string | null;
  signedOut(): void;
}

const EMPTY: AutoState = { list: null, failed: false, details: new Map(), wakeups: new Map(), ticks: new Map(), ran: 0 };
const AT_ONCE = 4;

export class AutoBox {
  private state: AutoState = EMPTY;
  private generation = 0;
  private readonly listeners = new Set<() => void>();
  private readonly reading = new Set<string>();
  private readonly again = new Set<string>();

  private constructor(private readonly deps: AutoDeps) {}

  static create(deps: AutoDeps): AutoBox {
    return new AutoBox(deps);
  }

  get = (): AutoState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<AutoState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** A read asked for while one is under way is made after it. */
  private async once(key: string, work: (w: string) => Promise<() => void>, failed: (cause: unknown) => void): Promise<void> {
    if (this.reading.has(key)) return void this.again.add(key);
    this.reading.add(key);
    const generation = this.generation;
    try {
      do {
        this.again.delete(key);
        const w = this.deps.workspace();
        if (w === null) return;
        try {
          const apply = await work(w);
          if (generation !== this.generation) return;
          apply();
        } catch (cause) {
          if (generation !== this.generation) return;
          if (ApiError.isApiError(cause) && cause.status === 401) return this.deps.signedOut();
          failed(cause);
        }
      } while (this.again.has(key));
    } finally {
      if (generation === this.generation) this.reading.delete(key);
    }
  }

  load(): Promise<void> {
    return this.once(
      "list",
      async (w) => {
        const list = await this.deps.api.list(w);
        return () => this.set({ list, failed: false });
      },
      () => this.set({ failed: true }),
    );
  }

  private put<K extends "details" | "wakeups">(map: K, id: string, value: AutoState[K] extends ReadonlyMap<string, infer V> ? V : never): void {
    this.set({ [map]: new Map<string, unknown>(this.state[map]).set(id, value) } as Partial<AutoState>);
  }

  open(id: string): Promise<void> {
    return this.once(
      `a:${id}`,
      async (w) => {
        const detail = await this.deps.api.get(w, id);
        return () => this.put("details", id, detail);
      },
      (cause) => {
        const gone = ApiError.isApiError(cause) && (cause.status === 404 || cause.status === 403);
        if (gone || !this.state.details.has(id)) this.put("details", id, gone ? "missing" : "failed");
      },
    );
  }

  /** The list names no schedule, so each scheduled one is read for its words. */
  async schedules(): Promise<void> {
    const wanted = (this.state.list ?? []).filter((one) => one.triggerKinds.includes("schedule") && !this.state.details.has(one.id)).map((one) => one.id);
    const next = async (): Promise<void> => {
      for (let id = wanted.shift(); id !== undefined; id = wanted.shift()) await this.open(id);
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
  }

  loadWakeups(taskId: string): Promise<void> {
    return this.once(
      `t:${taskId}`,
      async (w) => {
        const wakeups = await this.deps.api.wakeups(w, taskId);
        return () => this.put("wakeups", taskId, wakeups);
      },
      () => {
        if (!Array.isArray(this.state.wakeups.get(taskId))) this.put("wakeups", taskId, "failed");
      },
    );
  }

  private tick(id: string): void {
    this.set({ ticks: new Map(this.state.ticks).set(id, (this.state.ticks.get(id) ?? 0) + 1) });
  }

  heard(event: FeedEvent): void {
    if (event.kind === "autopilot.changed" || event.kind === "autopilot.deleted") {
      const { id } = event.data;
      if (this.state.list !== null) void this.load();
      if (this.state.details.has(id)) void this.open(id);
      this.tick(id);
    } else if (event.kind === "autopilot.firing") {
      if (this.state.list !== null) void this.load();
      this.tick(event.data.autopilotId);
    } else if (event.kind === "wakeups.changed") {
      if (this.state.wakeups.has(event.data.taskId)) void this.loadWakeups(event.data.taskId);
      this.tick(event.data.taskId);
    } else if (event.kind === "run.changed") {
      // A run with no task is shown only where an occasion is open.
      if (!event.data.taskId) this.set({ ran: this.state.ran + 1 });
    } else if ((event.kind === "project.gone" || event.kind === "project.people") && this.state.list !== null) void this.load();
  }

  reset(): void {
    this.generation += 1;
    this.reading.clear();
    this.again.clear();
    this.set(EMPTY);
  }
}
